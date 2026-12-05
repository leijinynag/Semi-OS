import { randomUUID } from "node:crypto";
import type { Envelope, EventPayloads, RequestId } from "@semi-os/protocol";

type ResolvePayload = EventPayloads["memory.context.resolve"];

export type MemoryContextResolvedPayload = {
  operationId: string;
  memoryContext?: string | null;
  error?: string | null;
};

export type MemoryContextResolveInput = {
  sessionId: string;
  taskId: string;
  cwd: string;
  text: string;
  workspaceId?: string;
  applicationId?: string;
  skillId?: string;
};

function redactError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text
    .replace(/[\u0000-\u001f]/g, " ")
    .trim()
    .slice(0, 180);
}

/**
 * 语音转写后的只读记忆召回客户端。
 *
 * Worker 不持有 SQLite，只能把真实转写文本发回 Host 重算记忆包。Host 用
 * 与 `voice.text.submit` 相同的确定性规则计算，避免语音首句永久只拿 Base。
 * 这条通道有界且低延迟：超时或 Host 返回错误时降级为基础包，不能阻断语音。
 */
export class MemoryContextHost {
  readonly #emit: (envelope: Envelope) => void;
  readonly #timeoutMs: number;
  readonly #pending = new Map<
    string,
    {
      resolve: (context: string | undefined) => void;
      reject: (error: Error) => void;
    }
  >();

  constructor(emit: (envelope: Envelope) => void, timeoutMs = 1_500) {
    this.#emit = emit;
    this.#timeoutMs = timeoutMs;
  }

  resolve(input: MemoryContextResolveInput, signal: AbortSignal): Promise<string | undefined> {
    signal.throwIfAborted();
    const operationId = `req_memctx_${randomUUID().replaceAll("-", "")}`;
    const payload: ResolvePayload = {
      operationId,
      sessionId: input.sessionId,
      taskId: input.taskId,
      cwd: input.cwd,
      text: input.text,
      ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
      ...(input.applicationId ? { applicationId: input.applicationId } : {}),
      ...(input.skillId ? { skillId: input.skillId } : {}),
    };
    return new Promise<string | undefined>((resolve, reject) => {
      const timer = setTimeout(() => {
        // 超时是正常降级路径：语音首句不能等记忆召回。
        const pending = this.#pending.get(operationId);
        if (!pending) return;
        pending.resolve(undefined);
      }, this.#timeoutMs);
      const onAbort = () => {
        const pending = this.#pending.get(operationId);
        if (!pending) return;
        const error = new Error("Memory context resolve cancelled");
        error.name = "AbortError";
        pending.reject(error);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        this.#pending.delete(operationId);
      };
      this.#pending.set(operationId, {
        resolve: (context) => {
          cleanup();
          resolve(context);
        },
        reject: (error) => {
          cleanup();
          reject(error);
        },
      });
      this.#emit({
        direction: "event",
        protocolVersion: 1,
        requestId: operationId as RequestId,
        kind: "memory.context.resolve",
        payload,
      });
    }).finally(() => this.#pending.delete(operationId));
  }

  receiveResult(payload: MemoryContextResolvedPayload): void {
    if (!payload || typeof payload !== "object" || typeof payload.operationId !== "string") {
      throw new Error("invalid memory context result");
    }
    const pending = this.#pending.get(payload.operationId);
    if (!pending) return;
    if (typeof payload.error === "string" && payload.error) {
      // Host 明确失败时只降级不抛错，避免语音链路把一次只读召回误判成用户失败。
      process.stderr.write(
        `[agent-worker] memory context resolve failed: ${redactError(payload.error)}\n`,
      );
      pending.resolve(undefined);
      return;
    }
    if (typeof payload.memoryContext === "string") {
      pending.resolve(payload.memoryContext);
      return;
    }
    pending.resolve(undefined);
  }

  dispose(): void {
    for (const pending of this.#pending.values()) pending.reject(new Error("Worker disposed"));
    this.#pending.clear();
  }
}
