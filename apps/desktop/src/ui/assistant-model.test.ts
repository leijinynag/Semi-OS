import assert from "node:assert/strict";
import test from "node:test";
import { extractConfirmationId, voiceStateToAssistantMode } from "./assistant-model.ts";

test("voiceStateToAssistantMode maps all six visual modes", () => {
  assert.equal(voiceStateToAssistantMode("idle"), "idle");
  assert.equal(voiceStateToAssistantMode("listening"), "listening");
  assert.equal(voiceStateToAssistantMode("transcribing"), "working");
  assert.equal(voiceStateToAssistantMode("thinking"), "working");
  assert.equal(voiceStateToAssistantMode("speaking"), "working");
  assert.equal(voiceStateToAssistantMode("interrupted"), "paused");
  assert.equal(voiceStateToAssistantMode("error"), "cancelled");
});

test("confirmation takes priority over working but never over a fresh recording", () => {
  assert.equal(voiceStateToAssistantMode("thinking", true), "waiting_confirmation");
  assert.equal(voiceStateToAssistantMode("speaking", true), "waiting_confirmation");
  assert.equal(voiceStateToAssistantMode("listening", true), "listening");
});

test("extractConfirmationId reads top-level and nested operationId", () => {
  assert.equal(extractConfirmationId({ operationId: "op_top" }), "op_top");
  assert.equal(extractConfirmationId({ value: { operationId: "op_nested" } }), "op_nested");
});

test("extractConfirmationId rejects malformed payloads", () => {
  assert.equal(extractConfirmationId(undefined), undefined);
  assert.equal(extractConfirmationId(null), undefined);
  assert.equal(extractConfirmationId("op_string"), undefined);
  assert.equal(extractConfirmationId({}), undefined);
  assert.equal(extractConfirmationId({ operationId: "" }), undefined);
  assert.equal(extractConfirmationId({ operationId: 7 }), undefined);
  assert.equal(extractConfirmationId({ value: {} }), undefined);
  assert.equal(extractConfirmationId({ value: { operationId: null } }), undefined);
});
