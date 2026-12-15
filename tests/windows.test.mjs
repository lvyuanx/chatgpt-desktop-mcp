import test from "node:test";
import assert from "node:assert/strict";
import { blocked } from "../dist/windows.js";
import { hash } from "../dist/tasks.js";
const t = {
  window: 5,
  before: 0,
  hash: hash("hello"),
  response: "ok",
  status: "completed",
};
const s = {
  window: 5,
  title: "chat",
  messages: [
    { role: "user", text: "hello" },
    { role: "assistant", text: "ok" },
  ],
  complete: true,
  controls: [],
  attachments: [],
  menu: [],
  editor: "editor",
};
test("idle matching conversation", () =>
  assert.equal(blocked(t, s, "chat"), ""));
for (const patch of [
  { active: true },
  { hasDraft: true },
  { busy: true },
  { editor: "" },
  { uploading: true },
  { menu: ["menu"] },
  { attachments: ["a"] },
  { title: "other" },
  { window: 6 },
  { messages: [] },
  { messages: [s.messages[0], { role: "assistant", text: "new" }] },
])
  test("keep " + JSON.stringify(patch), () =>
    assert.ok(blocked(t, { ...s, ...patch }, "chat")),
  );
test("pending result", () =>
  assert.ok(blocked({ ...t, status: "pending" }, s, "chat")));
