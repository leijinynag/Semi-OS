import type { VoiceClientState } from "../voice/voice-client.ts";

/**
 * 桌面助手的展示状态。
 *
 * 该类型只描述 Halo 的视觉状态，不承担任务语义；任务进度和确认状态
 * 仍由 Host 通过结构化事件提供给客户端。
 */
export type AssistantMode =
  "idle" | "listening" | "working" | "waiting_confirmation" | "paused" | "cancelled";

const baseMode: Record<VoiceClientState, AssistantMode> = {
  idle: "idle",
  listening: "listening",
  transcribing: "working",
  thinking: "working",
  speaking: "working",
  interrupted: "paused",
  error: "cancelled",
};

/**
 * 把语音客户端状态映射成 Halo 的纯视觉模式。
 *
 * 这里只做状态到视觉的确定性换算，不解析任何模型自然语言，也不推断任务语义。
 * 优先级刻意让 `listening` 高于 `waiting_confirmation`：用户主动开始新录音时，
 * 光环必须先反映“正在聆听”，不能被上一个尚未过期的确认请求冻结成确认态。
 */
export function voiceStateToAssistantMode(
  state: VoiceClientState,
  awaitingConfirmation = false,
): AssistantMode {
  if (state === "listening") return "listening";
  if (awaitingConfirmation) return "waiting_confirmation";
  return baseMode[state];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * 安全提取 `host://research-confirmation` 载荷中的 operationId。
 *
 * 支持顶层 `payload.operationId` 与兼容的 `payload.value.operationId`；
 * 输入不是对象或字段不是非空字符串时返回 undefined，避免非法事件污染确认集合。
 */
export function extractConfirmationId(payload: unknown): string | undefined {
  if (!isRecord(payload)) return undefined;
  const direct = payload.operationId;
  if (typeof direct === "string" && direct.length > 0) return direct;
  const value = payload.value;
  if (!isRecord(value)) return undefined;
  const nested = value.operationId;
  return typeof nested === "string" && nested.length > 0 ? nested : undefined;
}
