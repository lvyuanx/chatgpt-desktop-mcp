import { blocked } from "./windows.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, statSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, isAbsolute, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { hash, evaluate, type Snapshot, type Task } from "./tasks.js";
process.umask(0o077);
const dir = join(
  homedir(),
  "Library",
  "Application Support",
  "chatgpt-desktop-mcp",
);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(dir, "tasks.sqlite"));
db.exec(
  `CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,data TEXT); DELETE FROM tasks WHERE json_extract(data,'$.started') < ${Date.now() - 7 * 86400000}`,
);
db.exec(
  `CREATE TABLE IF NOT EXISTS managed(session TEXT, id INTEGER, task TEXT, title TEXT, accepted INTEGER DEFAULT 0, PRIMARY KEY(session,id))`,
);
const bridge = fileURLToPath(new URL("../bin/bridge", import.meta.url));
function ax(
  op: string,
  window?: number,
  arg?: string,
  expected?: string,
  files?: string[],
  extra?: object,
) {
  const r = JSON.parse(
    execFileSync(bridge, [], {
      input: JSON.stringify({ op, window, arg, expected, files, ...extra }),
      encoding: "utf8",
      timeout: 20000,
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
  if (r.error || (op !== "status" && r.running === false))
    throw Error(r.error || "ChatGPT 未运行");
  return r;
}
const read = (w?: number, arg?: string): Snapshot => ax("read", w, arg);
const save = (t: Task) =>
  db
    .prepare("INSERT OR REPLACE INTO tasks VALUES(?,?)")
    .run(t.task_id, JSON.stringify(t));
function load(id: string): Task {
  const row = db.prepare("SELECT data FROM tasks WHERE id=?").get(id);
  if (!row) throw Error("任务不存在或已过期");
  return JSON.parse(String(row.data));
}
function report(t: Task) {
  const { hash, before, files, ...pub } = t;
  return pub;
}
function refresh(id: string, stop = false) {
  const t = load(id);
  if (["completed", "stopped", "stop_requested"].includes(t.status))
    return report(t);
  const s = read(t.window);
  t.status = evaluate(t, s);
  if (t.status === "completed") {
    t.response = s.messages.at(-1)!.text;
    db.prepare("UPDATE managed SET title=? WHERE task=?").run(s.title, id);
  }
  if (stop) {
    if (t.status !== "running") throw Error("无法确认目标正在生成，未停止");
    ax("stop", t.window, "", s.title);
    t.status = "stop_requested";
  }
  save(t);
  return report(t);
}
function locked<T>(fn: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function wait(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function fresh(w: number) {
  ax("raise", w);
  wait(350);
  ax("new", w);
  for (let i = 0; i < 12; i++) {
    wait(400);
    const s = read(w);
    if (s.title === "ChatGPT" && s.editor && !s.messages.length && !s.busy)
      return s;
  }
  throw Error("新聊天未就绪，未发送");
}
function dispatch(a: any) {
  // Window creation cannot be rolled back with SQLite. Keep its ownership on a rejected send.
  const result = locked(() => {
    try {
      return submit(a);
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    }
  });
  if (result instanceof Error) throw result;
  return result;
}
function submit(a: any) {
  if (!a.window && !a.new_chat) throw Error("续聊需指定窗口");
  const w = a.window ?? newWindow().window;
  if (!w) throw Error("没有窗口");
  const old = read(w);
  if (old.hasDraft || old.busy || (a.new_chat && old.attachments.length))
    throw Error("窗口已有草稿或正在工作，请选择空闲窗口");
  const s = a.new_chat ? fresh(w) : old;
  if (!s.editor || s.hasDraft || s.busy) throw Error("输入框未就绪或已有草稿");
  if (!a.new_chat && a.title !== s.title)
    throw Error("继续当前对话须提供匹配的 title");
  if (a.project && !s.controls.includes("切换项目：" + a.project))
    throw Error("项目不一致");
  if (
    !a.allow_work &&
    !["询问 ChatGPT", "Ask ChatGPT", "Ask anything"].includes(s.editor)
  )
    throw Error("当前为工作或 Codex 模式，需明确指定 allow_work=true");
  const t: Task = {
    task_id: randomUUID(),
    window: w,
    started: Date.now(),
    hash: hash(a.prompt),
    files: a.files,
    before: s.messages.filter((m) => m.role === "user").length,
    status: "submitted",
  };
  ax("fill", w, a.prompt, s.title, a.files);
  wait(450);
  let check = read(w, a.prompt);
  for (let i = 0; i < 6 && !check.matches && check.title === s.title; i++) {
    wait(350);
    check = read(w, a.prompt);
  }
  if (
    !check.matches ||
    check.title !== s.title ||
    check.editor !== s.editor ||
    (a.project && !check.controls.includes("切换项目：" + a.project)) ||
    JSON.stringify(check.messages) !== JSON.stringify(s.messages)
  )
    throw Error("界面或内容变化，未发送，请检查草稿");
  const session = ax("status").session;
  ax("send", w, a.prompt, s.title, a.files);
  db.prepare(
    "UPDATE managed SET task=?,title=NULL,accepted=0 WHERE session=? AND id=?",
  ).run(t.task_id, session, w);
  save(t);
  return report(t);
}
const server = new McpServer({ name: "chatgpt-desktop-mcp", version: "1.0.0" });
function tool(
  name: string,
  description: string,
  inputSchema: z.ZodRawShape,
  fn: (a: any) => any,
) {
  server.registerTool(
    "chatgpt_" + name,
    { description, inputSchema },
    async (a: any) => {
      try {
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(await fn(a)) },
          ],
        };
      } catch (e) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: String(e) }],
        };
      }
    },
  );
}
const win = { window: z.number().int().positive() },
  opt = { window: win.window.optional() },
  label = z.string().trim().min(1),
  task = { task_id: z.string().uuid() };
const ask = {
  ...opt,
  prompt: label.max(50000),
  files: z.array(label).default([]),
  new_chat: z.boolean().default(true),
  title: label.optional(),
  project: label.optional(),
  allow_work: z.boolean().default(false),
};
function inspect(w: number) {
  const { messages, matches, ...state } = read(w);
  return { ...state, message_count: messages.length };
}
tool("status", "检查应用与窗口 ID", {}, () => ax("status"));
tool("open", "启动或唤起 ChatGPT，可指定窗口", opt, (a) => {
  execFileSync("/usr/bin/open", ["-b", "com.openai.codex"]);
  wait(650);
  if (a.window) ax("raise", a.window);
  return ax("status");
});
type Managed = {
  id: number;
  session: string;
  task: string | null;
  title: string | null;
  accepted: number;
};
function owned(session: string) {
  return db
    .prepare("SELECT * FROM managed WHERE session=?")
    .all(session) as unknown as Managed[];
}
function release(row: Managed, reuse = false) {
  const window = row.id;
  try {
    if (!row.accepted || !row.task || !row.title)
      return { window, reason: "尚未验收" };
    const t = load(row.task),
      s = read(window),
      reason = blocked(t, s, row.title);
    if (reason) return { window, reason };
    if (reuse) {
      fresh(window);
      db.prepare(
        "UPDATE managed SET task=NULL,title=NULL,accepted=0 WHERE session=? AND id=?",
      ).run(row.session, window);
      return { window, reused: true };
    }
    ax("close", window, undefined, row.title, undefined, {
      session: row.session,
      messages: s.messages,
    });
    for (let i = 0; i < 8; i++) {
      wait(250);
      const status = ax("status");
      if (
        status.session === row.session &&
        !status.windows.some((v: any) => v.id === window)
      ) {
        db.prepare("DELETE FROM managed WHERE session=? AND id=?").run(
          row.session,
          window,
        );
        return { window, closed: true };
      }
    }
    return { window, reason: "关闭未确认" };
  } catch (e) {
    return { window, reason: String(e) };
  }
}
function inventory() {
  const status = ax("status");
  if (!status.session) return [];
  const rows = owned(status.session);
  return status.windows.map((v: any) => {
    const row = rows.find((r) => r.id === v.id);
    let state = "unmanaged";
    if (row) {
      state = "reserved";
      if (row.task) {
        try {
          state = load(row.task).status;
        } catch {
          state = "expired";
        }
      }
    }
    return {
      ...v,
      managed: !!row,
      task_id: row?.task,
      status: state,
      accepted: !!row?.accepted,
    };
  });
}
tool("list_windows", "查看窗口归属和最近一次任务状态", {}, inventory);
tool(
  "close_window",
  "仅验收通过后调用。标记最新任务通过并尝试关闭 MCP 窗口",
  { ...win, ...task },
  (a) =>
    locked(() => {
      const status = ax("status"),
        row = owned(status.session).find(
          (r) => r.id === a.window && r.task === a.task_id,
        );
      if (!row || load(a.task_id).status !== "completed")
        throw Error("非托管窗口或任务未完成、已变更");
      db.prepare("UPDATE managed SET accepted=1 WHERE task=?").run(a.task_id);
      return release({ ...row, accepted: 1 });
    }),
);
tool("cleanup_windows", "仅清理已验收且空闲的 MCP 窗口", {}, () =>
  locked(() => {
    const status = ax("status");
    return owned(status.session)
      .filter(
        (r) => r.accepted && status.windows.some((v: any) => v.id === r.id),
      )
      .map((r) => release(r));
  }),
);
function newWindow() {
  const status = ax("status");
  if (!status.session) throw Error("请先打开 ChatGPT");
  for (const r of owned(status.session)) {
    if (
      !r.task &&
      status.windows.some((v: any) => v.id === r.id && v.title === "ChatGPT")
    ) {
      const s = inspect(r.id);
      if (
        !s.active &&
        !s.hasDraft &&
        !s.busy &&
        !s.message_count &&
        !s.attachments.length &&
        !s.uploading &&
        !s.menu.length &&
        s.editor
      )
        return s;
    }
    if (
      r.accepted &&
      status.windows.some((v: any) => v.id === r.id) &&
      release(r, true).reused
    )
      return inspect(r.id);
  }
  const start = ax("newWindow");
  let candidate = 0;
  for (let i = 0; i < 24; i++) {
    wait(400);
    const now = ax("status");
    const created = now.windows.filter(
      (v: any) => v.id && !start.previous.includes(v.id),
    );
    if (now.session !== start.session || created.length > 1)
      throw Error("窗口归属不明确，未接管");
    if (created.length !== 1) continue;
    const w = created[0].id;
    if (candidate && candidate !== w) throw Error("窗口变化，未接管");
    candidate = w;
    if (i < 2) continue;
    let s;
    try {
      s = inspect(w);
    } catch {
      continue;
    }
    if (!s.editor) continue;
    if (s.busy || s.message_count || s.title !== "ChatGPT")
      throw Error("新窗口未处于空白聊天，未接管");
    db.prepare("INSERT INTO managed(session,id) VALUES(?,?)").run(
      now.session,
      w,
    );
    return s;
  }
  throw Error("新窗口未就绪，请查询状态，勿重复创建");
}
tool("new_window", "优先复用已验收的空闲窗口，否则创建专用窗口", {}, () =>
  locked(newWindow),
);
tool("inspect", "查看窗口、输入状态和可用控件", win, (a) => inspect(a.window));
tool("list_chats", "读取侧栏可访问的聊天标题", win, (a) =>
  ax("list", a.window),
);
tool("switch_chat", "按唯一标题切换聊天", { ...win, title: label }, (a) =>
  locked(() => {
    ax("raise", a.window);
    ax("switch", a.window, a.title);
    wait(800);
    return inspect(a.window);
  }),
);
tool("new_chat", "在指定窗口创建新聊天", win, (a) =>
  locked(() => {
    if (read(a.window).hasDraft || read(a.window).attachments.length)
      throw Error("已有草稿");
    fresh(a.window);
    return inspect(a.window);
  }),
);
tool(
  "get_messages",
  "获取界面可见的最近消息，富文本可能被拆行",
  { ...win, limit: z.number().int().min(1).max(100).default(10) },
  (a) => read(a.window).messages.slice(-a.limit),
);
tool(
  "send",
  "提交并返回任务 ID。默认新聊天，续聊传 new_chat=false 和 title。工作模式可能操作文件，仅在用户明确授权时开启",
  ask,
  (a) => dispatch(a),
);
tool(
  "ask",
  "提交并等待。超时仅结束等待，不自动重发。工作模式可能操作文件",
  { ...ask, timeout: z.number().int().min(1).max(3600).default(300) },
  async (a) => {
    let t = dispatch(a);
    const until = Date.now() + a.timeout * 1000;
    while (Date.now() < until) {
      await sleep(1250);
      try {
        t = locked(() => refresh(t.task_id));
      } catch (e) {
        return { ...t, error: String(e) };
      }
      if (
        ["completed", "needs_confirmation", "stop_requested"].includes(t.status)
      )
        return t;
    }
    return { ...t, timed_out: true };
  },
);
for (const name of ["task_status", "get_response", "stop"])
  tool(
    name,
    name === "stop" ? "停止已确认的任务" : "查询任务并读取已完成回复",
    task,
    (a) => locked(() => refresh(a.task_id, name === "stop")),
  );
tool("list_tasks", "列出最近任务，不含回复", {}, () =>
  db
    .prepare("SELECT data FROM tasks ORDER BY rowid DESC LIMIT 50")
    .all()
    .map((row) => {
      const { response, ...r } = report(JSON.parse(String(row.data)));
      return r;
    }),
);
tool(
  "select_project",
  "不传 name 列出侧栏项目，传完整项目名在其中新建聊天，不自动发送",
  { ...win, name: label.optional() },
  (a) =>
    locked(() => {
      if (!a.name) return ax("project", a.window);
      const s = read(a.window);
      if (s.hasDraft || s.busy || s.attachments.length)
        throw Error("当前窗口有任务或草稿");
      ax("raise", a.window);
      wait(450);
      ax("project", a.window, a.name, s.title);
      wait(1000);
      return inspect(a.window);
    }),
);
for (const kind of ["mode", "model", "tool"])
  tool(
    "select_" + kind,
    "不传 name 打开选项，传 name 选择菜单中的完整名称。模式可直接传聊天或工作",
    { ...win, name: label.optional() },
    (a) =>
      locked(() => {
        const w = a.window;
        ax("raise", w);
        wait(350);
        const s = read(w);
        if (s.busy) throw Error("正在生成");
        const press = (name: string) => ax("click", w, name, s.title);
        if (kind === "mode" && ["聊天", "工作"].includes(a.name)) press(a.name);
        else {
          if (!s.menu.length) {
            if (kind === "mode") ax("mode", w);
            else {
              const patterns = {
                model: /^(选择 ChatGPT 模型|GPT-|Select model)/,
                project: /^(选择项目|切换项目|更改项目|Select project)/,
                tool: /^(添加文件等内容|Add files)/,
              };
              const trigger = s.controls.find((c) =>
                patterns[kind as keyof typeof patterns].test(c),
              );
              if (!trigger) throw Error("当前页面没有该选择器");
              press(trigger);
            }
            wait(650);
          }
          if (a.name) {
            let menu = read(w).menu;
            for (let i = 0; i < 4 && !menu.length; i++) {
              wait(300);
              menu = read(w).menu;
            }
            if (!menu.includes(a.name)) return { selected: false, menu };
            ax("choose", w, a.name);
            wait(650);
          }
        }
        return inspect(w);
      }),
  );
for (const kind of ["file", "image"])
  tool(
    "upload_" + kind,
    "仅粘贴用户明确指定的本地文件，检查附件后再发送",
    { ...win, path: label },
    (a) =>
      locked(() => {
        if (!isAbsolute(a.path) || !statSync(a.path).isFile())
          throw Error("需要普通文件的绝对路径");
        const p = realpathSync(a.path);
        if (kind === "image" && !/\.(png|jpeg|jpg|webp|gif|heic)$/i.test(p))
          throw Error("图片类型不支持");
        ax("raise", a.window);
        wait(500);
        const r = ax("attach", a.window, p);
        const s = inspect(a.window);
        return {
          ...r,
          file: basename(p),
          attachments: s.attachments,
          uploading: s.uploading,
        };
      }),
  );
tool(
  "download_file",
  "点击唯一的下载控件，保存位置由桌面版决定，可能需手动确认",
  { ...win, name: label },
  (a) =>
    locked(() => {
      if (!/^(下载|Download\b)/i.test(a.name)) throw Error("仅限下载按钮");
      return ax("click", a.window, a.name);
    }),
);
await server.connect(new StdioServerTransport());
