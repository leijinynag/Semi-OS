import assert from "node:assert/strict";
import test from "node:test";
import { debugInfo, isDebugLoggingEnabled } from "./debug-log.ts";

test("测试环境下不向控制台写诊断", () => {
  const calls: unknown[][] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => {
    calls.push(args);
  };
  try {
    debugInfo("语音阶段耗时", { stage: "client.device_ready", durationMs: 0 });
    assert.deepEqual(calls, []);
    // Node 运行测试时没有 import.meta.env，必须走静默分支。
    assert.equal(isDebugLoggingEnabled(), false);
  } finally {
    console.info = original;
  }
});
