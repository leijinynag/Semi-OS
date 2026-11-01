import assert from "node:assert/strict";
import test from "node:test";
import { activeTurnId, isScrolledToBottom } from "./conversation-navigation.ts";

const turns = [
  { id: "a", top: -900 },
  { id: "b", top: -400 },
  { id: "c", top: 120 },
  { id: "d", top: 640 },
];

test("轮次按阅读线取最后一条越过的", () => {
  assert.equal(activeTurnId(turns, { readingLine: 100, scrolledToBottom: false }), "b");
  assert.equal(activeTurnId(turns, { readingLine: 300, scrolledToBottom: false }), "c");
  assert.equal(activeTurnId(turns, { readingLine: -2000, scrolledToBottom: false }), "a");
});

test("滚到底部时高亮必须落在最后一条，不能被末尾短消息卡住", () => {
  // 回归用例：滚到底后最后两条的顶边仍在阅读线之下，
  // 仅按阅读线判断会停在 "b"（倒数第三格）。
  assert.equal(activeTurnId(turns, { readingLine: 100, scrolledToBottom: true }), "d");
  assert.equal(
    activeTurnId([{ id: "only", top: 900 }], { readingLine: 100, scrolledToBottom: true }),
    "only",
  );
});

test("空列表不产生高亮", () => {
  assert.equal(activeTurnId([], { readingLine: 100, scrolledToBottom: true }), "");
});

test("底部判定要求内容真实溢出", () => {
  // 内容不足一屏：scrollTop 恒为 0，不能当成“已在底部”。
  assert.equal(isScrolledToBottom({ scrollTop: 0, clientHeight: 600, scrollHeight: 400 }), false);
  assert.equal(isScrolledToBottom({ scrollTop: 0, clientHeight: 600, scrollHeight: 601 }), false);
  assert.equal(
    isScrolledToBottom({ scrollTop: 1000, clientHeight: 600, scrollHeight: 1600 }),
    true,
  );
  // 亚像素误差
  assert.equal(
    isScrolledToBottom({ scrollTop: 999.6, clientHeight: 600, scrollHeight: 1600 }),
    true,
  );
  assert.equal(
    isScrolledToBottom({ scrollTop: 900, clientHeight: 600, scrollHeight: 1600 }),
    false,
  );
});
