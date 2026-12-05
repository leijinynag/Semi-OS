/**
 * 高频诊断日志的唯一出口。
 *
 * 只保留两类输出：
 * - 面向开发者的链路诊断（耗时、采集质量），Vite 开发模式下可见；
 * - 生产包与 Node 测试环境全部静默。
 *
 * 生产静默是刻意的，不是遗漏：耗时数据已经通过 `record_voice_timing` 写入
 * `diagnostics/voice-timing.jsonl`，控制台输出属于重复信息；打包后的
 * WKWebView 也没有人能打开控制台。
 *
 * 同时也是一个稳定性约束：Node 22 的测试运行器在子进程高频写入控制台时，
 * 会把 v8 序列化的结果帧读错位，报
 * `Unable to deserialize cloned data due to invalid or unsupported version`，
 * 让整份测试文件判为失败。Node 24 起不再复现。因此不要在测试可达的路径上
 * 直接调用 console。
 */

interface ViteEnv {
  DEV?: boolean;
  VITE_SEMI_OS_DEBUG?: string;
}

/**
 * Node 测试环境下 `import.meta.env` 不存在，必须先判空再解引用；
 * Vite 构建期会把它静态替换成字面量对象，因此这里是两条独立的取值路径。
 */
function debugEnabled(): boolean {
  const meta = import.meta as unknown as { env?: ViteEnv };
  const env = meta.env;
  if (!env) return false;
  return env.DEV === true || env.VITE_SEMI_OS_DEBUG === "1";
}

export function isDebugLoggingEnabled(): boolean {
  return debugEnabled();
}

export function debugInfo(label: string, value: unknown): void {
  if (debugEnabled()) console.info(label, value);
}
