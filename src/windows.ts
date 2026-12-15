import { evaluate, type Snapshot, type Task } from "./tasks.js";
export function blocked(t: Task, s: Snapshot, title: string) {
  if (t.status !== "completed" || !t.response) return "未完成";
  if (
    t.window !== s.window ||
    title !== s.title ||
    evaluate(t, s) !== "completed" ||
    s.messages.at(-1)?.text !== t.response
  )
    return "对话已变化";
  if (
    !s.editor ||
    s.hasDraft ||
    s.uploading ||
    s.attachments.length ||
    s.menu.length ||
    s.busy
  )
    return "窗口仍在使用";
  if (s.active) return "用户正在操作";
  return "";
}
