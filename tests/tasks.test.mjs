import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, hash } from "../dist/tasks.js";
const task = { before: 0, hash: hash("你好") },
  s = {
    messages: [
      { role: "user", text: "你好" },
      { role: "assistant", text: "收到" },
    ],
    controls: [],
    complete: true,
    busy: false,
  };
for (const [name, patch, expected] of [
  ["final", {}, "completed"],
  ["busy", { busy: true }, "running"],
  ["partial", { complete: false }, "pending"],
  ["approval", { controls: ["允许一次"] }, "needs_confirmation"],
  [
    "other chat",
    { messages: [{ role: "user", text: "其他问题" }] },
    "unconfirmed",
  ],
  ["new turn", { messages: [...s.messages, ...s.messages] }, "unconfirmed"],
  ["blank", { messages: [] }, "unconfirmed"],
])
  test(name, () => assert.equal(evaluate(task, { ...s, ...patch }), expected));
test("attachment and prompt", () => {
  const snap = {
    ...s,
    messages: [{ role: "user", text: "test.txt\n文档\n你好" }, s.messages[1]],
  };
  assert.equal(evaluate({ ...task, files: ["test.txt"] }, snap), "completed");
  assert.equal(
    evaluate({ ...task, files: ["other.txt"] }, snap),
    "unconfirmed",
  );
});
