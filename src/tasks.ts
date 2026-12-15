import { createHash } from "node:crypto";
export type Message = { role: string; text: string };
export type Snapshot = {
  active?: boolean;
  attachments: string[];
  uploading: boolean;
  window: number;
  title: string;
  busy: boolean;
  hasDraft: boolean;
  editor: string;
  complete: boolean;
  messages: Message[];
  controls: string[];
  menu: string[];
  matches: boolean;
};
export type Task = {
  task_id: string;
  window: number;
  started: number;
  hash: string;
  files?: string[];
  before: number;
  status: string;
  response?: string;
};
export const hash = (s: string) =>
  createHash("sha256").update(s.replace(/\s/g, "")).digest("hex");
export function evaluate(task: Task, s: Snapshot) {
  const users = s.messages.filter((m) => m.role === "user"),
    last = s.messages.at(-1);
  let text = users.at(-1)?.text ?? "";
  if (task.files?.length && hash(text) !== task.hash) {
    const lines = text.split("\n");
    for (const file of task.files) {
      if (lines.shift() !== file) return "unconfirmed";
      if (
        ["文档", "Document", "图片", "Image", "文件", "File", "PDF"].includes(
          lines[0],
        )
      )
        lines.shift();
    }
    text = lines.join("\n");
  }
  if (users.length !== task.before + 1 || hash(text) !== task.hash)
    return "unconfirmed";
  if (
    s.controls.some((c) =>
      ["允许一次", "批准", "Approve", "Allow once"].includes(c),
    )
  )
    return "needs_confirmation";
  if (s.busy) return "running";
  if (s.complete && last?.role === "assistant" && last.text.trim())
    return "completed";
  return "pending";
}
