import type { SttEvent, SttProvider } from "./stt.ts";
import type { TtsEvent, TtsProvider } from "./tts.ts";

/**
 * 未配置云端语音识别时的显式降级 Provider。
 *
 * 不能在 Worker 构造 VoiceLoop 时抛错，否则连 `voice.text.submit` 纯文字通道
 * 也无法启动。这里只在实际录音转写阶段 yield 一条结构化 `stt.error`，给用户
 * 明确且不泄露环境变量值的提示，让文字对话继续可用。
 */
export class UnconfiguredSttProvider implements SttProvider {
  async *transcribe(_input: Parameters<SttProvider["transcribe"]>[0]): AsyncIterable<SttEvent> {
    yield {
      kind: "stt.error",
      code: "voice_provider_unconfigured",
      message: "未配置语音识别服务（DASHSCOPE_API_KEY），当前可使用文字对话。",
      retryable: false,
    };
  }
}

/**
 * 未配置 TTS 时的静默 Provider。
 *
 * 合成阶段直接结束，不产生音频分片、不发送 `tts.error`、也不抛异常。
 * VoiceLoop 会因此正常发出 `voice.sentence` / `voice.answer` /
 * `voice.turn.completed`，客户端再把摘要补齐为纯文字，不会误报播放失败。
 */
export class DisabledTtsProvider implements TtsProvider {
  async *synthesize(_input: Parameters<TtsProvider["synthesize"]>[0]): AsyncIterable<TtsEvent> {}
}
