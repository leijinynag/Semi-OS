import { useEffect, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { HaloScene } from "./HaloScene";
import { assistantVoice } from "../voice/controller";
import { extractConfirmationId, voiceStateToAssistantMode } from "./assistant-model";
import type { VoiceClientState } from "../voice/voice-client";

/** 动画只是透明呈现层；录音和播放的生命周期不依赖 React 挂载。 */
export function AssistantSurface() {
  const [voiceState, setVoiceState] = useState<VoiceClientState>("idle");
  // 待确认 operationId 只用于 Halo 视觉状态，不替代 Host 的授权语义。
  const [pendingConfirmations, setPendingConfirmations] = useState<Set<string>>(new Set());

  useEffect(() => {
    // subscribe 会同步触发一次初始回调，保证首次渲染后立即拿到真实语音状态。
    const unsubscribe = assistantVoice.subscribe((snapshot) => {
      setVoiceState(snapshot.state);
      // 回到终态时清空残留确认集合，防止遗漏过期事件让光环卡在确认态。
      if (
        snapshot.state === "idle" ||
        snapshot.state === "interrupted" ||
        snapshot.state === "error"
      ) {
        setPendingConfirmations((current) => (current.size > 0 ? new Set() : current));
      }
    });

    let disposed = false;
    const unlisten: UnlistenFn[] = [];
    const stopAll = () => {
      for (const stop of unlisten) stop();
      unlisten.length = 0;
    };

    // 非 Tauri 浏览器预览环境没有事件系统；订阅失败只降级为纯语音状态渲染。
    const subscriptions = [
      listen<unknown>("host://research-confirmation", ({ payload }) => {
        const operationId = extractConfirmationId(payload);
        if (!operationId) return;
        setPendingConfirmations((current) => {
          const next = new Set(current);
          next.add(operationId);
          return next;
        });
      }),
      listen<unknown>("host://research-confirmation-expired", ({ payload }) => {
        // 过期事件载荷就是 operationId 字符串；空串或非法类型直接忽略。
        if (typeof payload !== "string" || payload.length === 0) return;
        setPendingConfirmations((current) => {
          if (!current.has(payload)) return current;
          const next = new Set(current);
          next.delete(payload);
          return next;
        });
      }),
    ];
    void Promise.all(subscriptions)
      .then((stops) => {
        if (disposed) stops.forEach((stop) => stop());
        else unlisten.push(...stops);
      })
      .catch(() => []);

    return () => {
      disposed = true;
      unsubscribe();
      stopAll();
    };
  }, []);

  // 光环只消费结构化状态：listening 优先于确认态，保证新录音立即可见。
  const mode = voiceStateToAssistantMode(voiceState, pendingConfirmations.size > 0);

  return (
    <main className="assistant-shell" aria-label="Semi-OS 桌面助手">
      <div className="assistant-halo" aria-hidden="true">
        <HaloScene mode={mode} audioLevel={assistantVoice.audioLevel} />
      </div>
    </main>
  );
}
