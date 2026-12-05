use crate::conversation::Conversation;
use semi_os_protocol::Envelope;
use semi_os_storage::{AgentSessionCheckpoint, Storage, StorageResult};
use serde_json::Value;

/// 语音事件应用后的副作用提示。
///
/// Conversation 的字段更新必须在 Host 核心完成，Tauri 入口只负责把已经
/// 校验过的快照持久化并广播。这样迟到事件、跨轮次事件和畸形 payload
/// 不会直接修改桌面状态。
#[derive(Debug, Clone)]
pub struct VoiceEventUpdate {
    pub conversation: Conversation,
    pub persist: bool,
    pub refresh_sessions: bool,
}

/// 将一个 Worker 语音事件应用到当前轮次。
///
/// `None` 表示事件与当前轮次无关，例如旧 requestId 或非语音事件；这不是
/// 错误，调用方应安静忽略。返回 `Err` 才表示事件声明了当前轮次身份但
/// payload 不符合语音契约，不能让它污染可恢复快照。
pub fn apply_voice_event(
    previous: &Conversation,
    request_id: &str,
    kind: &str,
    payload: &Value,
) -> Result<Option<VoiceEventUpdate>, String> {
    if ![
        "voice.transcript.partial",
        "voice.transcript.final",
        "voice.answer",
        "voice.error",
        "voice.turn.completed",
        "voice.state",
    ]
    .contains(&kind)
    {
        return Ok(None);
    }
    if previous.request_id != request_id {
        return Ok(None);
    }
    if payload
        .get("sessionId")
        .is_some_and(|id| id != &Value::String(previous.session_id.clone()))
        || payload
            .get("taskId")
            .is_some_and(|id| id != &Value::String(previous.task_id.clone()))
    {
        return Err("voice identity mismatch".into());
    }

    let mut current = previous.clone();
    match kind {
        "voice.transcript.partial" | "voice.transcript.final" => {
            current.transcript = payload["text"].as_str().ok_or("invalid transcript")?.into();
        }
        "voice.answer" => {
            current.summary = payload["summary"].as_str().ok_or("invalid summary")?.into();
            current.report = payload["report"].as_str().ok_or("invalid report")?.into();
        }
        "voice.error" => {
            current.state = "error".into();
            current.error = Some(
                payload["message"]
                    .as_str()
                    .ok_or("invalid voice error")?
                    .into(),
            );
        }
        "voice.state" if payload["state"] != "idle" && current.error.is_none() => {
            // 合成结束不能把仍在播放的快照置为 idle；idle 由播放器本地状态控制。
            current.state = payload["state"].as_str().ok_or("invalid state")?.into();
        }
        _ => {}
    }
    current.validate()?;
    Ok(Some(VoiceEventUpdate {
        conversation: current,
        persist: matches!(
            kind,
            "voice.transcript.final" | "voice.answer" | "voice.error" | "voice.turn.completed"
        ),
        refresh_sessions: kind == "voice.transcript.final",
    }))
}

/// 启动前台轮次前，由 Host 注入已持久化的 Pi checkpoint。
///
/// WebView 提交的 `sessionCheckpoint` 会被无条件剔除：本地文件路径和恢复
/// 元数据属于可信 Host 状态，React 只能提供 sessionId。只有 SQLite 中确实
/// 存在、且 checkpoint JSON 包含非空 `runtimeSessionFile` 的记录才会进入载荷，
/// 避免旧坏文件或伪造路径流入 Worker。
pub fn attach_session_checkpoint(
    storage: &Storage,
    envelope: &mut Envelope,
) -> StorageResult<bool> {
    let Envelope::Request { kind, payload, .. } = envelope else {
        return Ok(false);
    };
    if !matches!(kind.as_str(), "voice.turn.start" | "voice.text.submit") {
        return Ok(false);
    }
    if let Some(object) = payload.as_object_mut() {
        object.remove("sessionCheckpoint");
    }
    let Some(session_id) = payload.get("sessionId").and_then(Value::as_str) else {
        return Ok(false);
    };
    let Some(record) = storage.load_agent_checkpoint(session_id)? else {
        return Ok(false);
    };
    let Some(data) = record.checkpoint.as_ref().and_then(Value::as_object) else {
        return Ok(false);
    };
    if data
        .get("runtimeSessionFile")
        .and_then(Value::as_str)
        .is_none_or(str::is_empty)
    {
        return Ok(false);
    }
    if let Some(object) = payload.as_object_mut() {
        object.insert(
            "sessionCheckpoint".into(),
            serde_json::json!({
                "sessionId": record.session_id,
                "sequence": record.checkpoint_sequence,
                "data": data,
            }),
        );
    }
    Ok(true)
}

/// 每轮结束后把 Worker 回传的 `voice.session.checkpoint` 落盘。
///
/// 前台 Pi 会话不挂在 `tasks` 上，因此 `task_id` 必须为 `None`，否则会触发
/// `agent_sessions.task_id REFERENCES tasks(task_id)` 外键错误。已删除或未知
/// 会话的迟到 checkpoint 直接忽略并返回 `Ok(true)`，避免重启对账时复活已删
/// 会话；缺少 `runtimeSessionFile` 的损坏 checkpoint 明确返回错误。
pub fn persist_session_checkpoint(
    storage: &mut Storage,
    message: &Envelope,
    now: i64,
) -> Result<bool, String> {
    let Envelope::Event { kind, payload, .. } = message else {
        return Ok(false);
    };
    if kind != "voice.session.checkpoint" {
        return Ok(false);
    }
    let session_id = payload
        .get("sessionId")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "checkpoint sessionId is required".to_owned())?;
    let sessions = storage
        .load_client_sessions()
        .map_err(|error| error.to_string())?;
    if !sessions
        .iter()
        .any(|session| session.session_id == session_id)
    {
        return Ok(true);
    }
    let sequence = payload
        .get("sequence")
        .and_then(Value::as_i64)
        .ok_or_else(|| "checkpoint sequence is invalid".to_owned())?;
    if sequence < 0 {
        return Err("checkpoint sequence is invalid".into());
    }
    let data = payload
        .get("data")
        .and_then(Value::as_object)
        .ok_or_else(|| "checkpoint data is invalid".to_owned())?;
    if data
        .get("runtimeSessionFile")
        .and_then(Value::as_str)
        .is_none_or(str::is_empty)
    {
        return Err("checkpoint runtimeSessionFile is required".into());
    }
    let checkpoint = AgentSessionCheckpoint {
        session_id: session_id.to_owned(),
        task_id: None,
        runtime_kind: "pi".into(),
        runtime_session_ref: data
            .get("runtimeSessionId")
            .and_then(Value::as_str)
            .map(str::to_owned),
        checkpoint: Some(payload["data"].clone()),
        checkpoint_sequence: sequence,
        created_at_ms: now,
        updated_at_ms: now,
    };
    storage
        .save_agent_checkpoint(&checkpoint)
        .map_err(|error| error.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conversation() -> Conversation {
        Conversation::start_turn(
            None,
            "req_voice".into(),
            "session_voice".into(),
            "task_voice".into(),
        )
        .expect("fixture conversation")
    }

    #[test]
    fn ignores_old_or_non_voice_events_without_mutating_state() {
        let value = conversation();
        assert!(apply_voice_event(
            &value,
            "req_old",
            "voice.answer",
            &serde_json::json!({"summary": "old", "report": ""}),
        )
        .expect("stale events are ignored")
        .is_none());
        assert!(apply_voice_event(
            &value,
            "req_voice",
            "research.progress",
            &serde_json::json!({}),
        )
        .expect("other domains are ignored")
        .is_none());
    }

    #[test]
    fn rejects_cross_session_events_before_replacing_snapshot() {
        let value = conversation();
        let error = apply_voice_event(
            &value,
            "req_voice",
            "voice.transcript.final",
            &serde_json::json!({
                "sessionId": "session_other",
                "taskId": "task_voice",
                "text": "越界",
            }),
        )
        .expect_err("identity must be bound to the active turn");
        assert_eq!(error, "voice identity mismatch");
    }

    #[test]
    fn validates_payload_and_marks_persistent_boundaries() {
        let value = conversation();
        let partial = apply_voice_event(
            &value,
            "req_voice",
            "voice.transcript.partial",
            &serde_json::json!({"text": "临时"}),
        )
        .expect("partial transcript")
        .expect("active event");
        assert_eq!(partial.conversation.transcript, "临时");
        assert!(!partial.persist);
        assert!(!partial.refresh_sessions);

        let final_text = apply_voice_event(
            &partial.conversation,
            "req_voice",
            "voice.transcript.final",
            &serde_json::json!({"text": "最终"}),
        )
        .expect("final transcript")
        .expect("active event");
        assert!(final_text.persist);
        assert!(final_text.refresh_sessions);

        assert!(apply_voice_event(
            &value,
            "req_voice",
            "voice.answer",
            &serde_json::json!({"summary": "缺少报告"}),
        )
        .is_err());
    }

    #[test]
    fn keeps_error_state_when_late_idle_arrives() {
        let value = conversation();
        let failed = apply_voice_event(
            &value,
            "req_voice",
            "voice.error",
            &serde_json::json!({"message": "播放失败"}),
        )
        .expect("error event")
        .expect("active event");
        let idle = apply_voice_event(
            &failed.conversation,
            "req_voice",
            "voice.state",
            &serde_json::json!({"state": "idle"}),
        )
        .expect("late idle is valid")
        .expect("active event");
        assert_eq!(idle.conversation.state, "error");
        assert_eq!(idle.conversation.error.as_deref(), Some("播放失败"));
    }

    fn checkpoint_record(session_id: &str, file: &str) -> AgentSessionCheckpoint {
        AgentSessionCheckpoint {
            session_id: session_id.into(),
            task_id: None,
            runtime_kind: "pi".into(),
            runtime_session_ref: Some("pi_ref".into()),
            checkpoint: Some(serde_json::json!({"runtimeSessionFile": file})),
            checkpoint_sequence: 3,
            created_at_ms: 1,
            updated_at_ms: 1,
        }
    }

    fn user_turn_envelope() -> Envelope {
        Envelope::Request {
            protocol_version: 1,
            request_id: semi_os_protocol::RequestId("req_turn".into()),
            kind: "voice.text.submit".into(),
            payload: serde_json::json!({
                "sessionId": "session_a",
                "taskId": "task_a",
                "cwd": "/tmp",
                "text": "你好",
                "sessionCheckpoint": {
                    "sessionId": "forged",
                    "sequence": 99,
                    "data": {"runtimeSessionFile": "/forged"}
                }
            }),
            context: semi_os_protocol::EnvelopeContext {
                task_id: None,
                task_run_id: None,
                trace_id: None,
            },
        }
    }

    #[test]
    fn attach_session_checkpoint_injects_trusted_record_and_strips_webview_forgery() {
        let mut storage = Storage::open_in_memory().unwrap();
        storage
            .save_agent_checkpoint(&checkpoint_record("session_a", "/tmp/pi/session_a.jsonl"))
            .unwrap();
        let mut envelope = user_turn_envelope();
        assert!(attach_session_checkpoint(&storage, &mut envelope).unwrap());
        let Envelope::Request { payload, .. } = &envelope else {
            panic!("request should stay a request");
        };
        let checkpoint = payload["sessionCheckpoint"].as_object().unwrap();
        assert_eq!(checkpoint["sessionId"], "session_a");
        assert_eq!(checkpoint["sequence"], 3);
        assert_eq!(
            checkpoint["data"]["runtimeSessionFile"],
            "/tmp/pi/session_a.jsonl"
        );
        assert_ne!(checkpoint["data"]["runtimeSessionFile"], "/forged");
    }

    #[test]
    fn attach_session_checkpoint_ignores_turns_without_checkpoint() {
        let storage = Storage::open_in_memory().unwrap();
        let mut envelope = Envelope::Request {
            protocol_version: 1,
            request_id: semi_os_protocol::RequestId("req_turn".into()),
            kind: "voice.text.submit".into(),
            payload: serde_json::json!({
                "sessionId": "session_missing",
                "taskId": "task_a",
                "cwd": "/tmp",
                "text": "你好"
            }),
            context: semi_os_protocol::EnvelopeContext {
                task_id: None,
                task_run_id: None,
                trace_id: None,
            },
        };
        assert!(!attach_session_checkpoint(&storage, &mut envelope).unwrap());
        let Envelope::Request { payload, .. } = &envelope else {
            panic!("request should stay a request");
        };
        assert!(payload.get("sessionCheckpoint").is_none());
    }

    #[test]
    fn persist_session_checkpoint_saves_foreground_task_id_none() {
        let mut storage = Storage::open_in_memory().unwrap();
        storage
            .create_client_session("session_a", "会话", 1)
            .unwrap();
        let message = Envelope::Event {
            protocol_version: 1,
            request_id: semi_os_protocol::RequestId("req_cp".into()),
            kind: "voice.session.checkpoint".into(),
            payload: serde_json::json!({
                "sessionId": "session_a",
                "sequence": 4,
                "data": {
                    "runtime": "pi",
                    "runtimeSessionId": "pi_ref",
                    "runtimeSessionFile": "/tmp/pi/session_a.jsonl"
                }
            }),
            context: semi_os_protocol::EnvelopeContext {
                task_id: None,
                task_run_id: None,
                trace_id: None,
            },
        };
        assert!(persist_session_checkpoint(&mut storage, &message, 2).unwrap());
        let saved = storage.load_agent_checkpoint("session_a").unwrap().unwrap();
        assert_eq!(saved.task_id, None);
        assert_eq!(saved.runtime_kind, "pi");
        assert_eq!(saved.checkpoint_sequence, 4);
        assert_eq!(saved.runtime_session_ref.as_deref(), Some("pi_ref"));
    }

    #[test]
    fn persist_session_checkpoint_ignores_deleted_or_unknown_sessions() {
        let mut storage = Storage::open_in_memory().unwrap();
        let message = Envelope::Event {
            protocol_version: 1,
            request_id: semi_os_protocol::RequestId("req_cp".into()),
            kind: "voice.session.checkpoint".into(),
            payload: serde_json::json!({
                "sessionId": "session_gone",
                "sequence": 1,
                "data": {"runtimeSessionFile": "/tmp/pi/gone.jsonl"}
            }),
            context: semi_os_protocol::EnvelopeContext {
                task_id: None,
                task_run_id: None,
                trace_id: None,
            },
        };
        assert!(persist_session_checkpoint(&mut storage, &message, 2).unwrap());
        assert!(storage
            .load_agent_checkpoint("session_gone")
            .unwrap()
            .is_none());
    }

    #[test]
    fn persist_session_checkpoint_rejects_missing_runtime_session_file() {
        let mut storage = Storage::open_in_memory().unwrap();
        storage
            .create_client_session("session_a", "会话", 1)
            .unwrap();
        let message = Envelope::Event {
            protocol_version: 1,
            request_id: semi_os_protocol::RequestId("req_cp".into()),
            kind: "voice.session.checkpoint".into(),
            payload: serde_json::json!({
                "sessionId": "session_a",
                "sequence": 1,
                "data": {"runtimeSessionId": "pi_ref"}
            }),
            context: semi_os_protocol::EnvelopeContext {
                task_id: None,
                task_run_id: None,
                trace_id: None,
            },
        };
        let error = persist_session_checkpoint(&mut storage, &message, 2).unwrap_err();
        assert!(error.contains("runtimeSessionFile"));
    }
}
