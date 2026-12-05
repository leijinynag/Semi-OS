import assert from "node:assert/strict";
import test from "node:test";
import type { Envelope } from "@semi-os/protocol";
import { MemoryContextHost } from "./memory-context.ts";

function input() {
  return {
    sessionId: "session_a",
    taskId: "task_a",
    cwd: "/tmp",
    text: "继续项目里的配置经验",
  };
}

test("resolves the Host memory context by operation id", async () => {
  const emitted: Envelope[] = [];
  const host = new MemoryContextHost((envelope) => emitted.push(envelope));
  const pending = host.resolve(input(), new AbortController().signal);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0]!.kind, "memory.context.resolve");
  const operationId = (emitted[0]!.payload as { operationId: string }).operationId;
  host.receiveResult({ operationId, memoryContext: "[context]\n增强记忆", error: null });
  assert.equal(await pending, "[context]\n增强记忆");
  host.dispose();
});

test("falls back to undefined when the Host reports an error", async () => {
  const emitted: Envelope[] = [];
  const host = new MemoryContextHost((envelope) => emitted.push(envelope));
  const pending = host.resolve(input(), new AbortController().signal);
  const operationId = (emitted[0]!.payload as { operationId: string }).operationId;
  host.receiveResult({ operationId, memoryContext: null, error: "storage unavailable" });
  assert.equal(await pending, undefined);
  host.dispose();
});

test("times out without blocking the voice turn", async () => {
  const host = new MemoryContextHost(() => {}, 5);
  const result = await host.resolve(input(), new AbortController().signal);
  assert.equal(result, undefined);
  host.dispose();
});

test("rejects with AbortError when the turn is cancelled", async () => {
  const controller = new AbortController();
  const host = new MemoryContextHost(() => {});
  const pending = host.resolve(input(), controller.signal);
  controller.abort();
  await assert.rejects(pending, (error: Error) => error.name === "AbortError");
  host.dispose();
});
