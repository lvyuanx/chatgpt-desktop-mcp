# chatgpt-desktop-mcp

本机 macOS 的 stdio MCP 服务。用 Swift 辅助功能控制已登录的 ChatGPT 桌面版 `com.openai.codex`。本机验证环境为 Apple Silicon、中文界面、Node.js 24。无需 API Key，任务使用当前账号和桌面端已有权限。服务没有 HTTP 监听端口。

## 直接使用

在重新加载 MCP 配置后的 Codex 新会话中说「调用 chatgpt-desktop 的 chatgpt_ask，新建普通聊天，问它 17 × 23，只返回答案」。不要在执行期间操作目标窗口。若没有发现工具，重启宿主。可先用 `chatgpt_status` 找窗口，再用 `chatgpt_inspect` 查看输入状态。窗口 ID 每次打开可能不同。

```json
{"prompt":"17 × 23 等于多少？仅回复数值。","timeout":60}
```

省略 window 默认开独立窗口。若默认模式是工作，先用 `chatgpt_new_window`，在空白窗口调用 `chatgpt_select_mode` 传 `name` 为 `聊天`。如果侧栏是 Codex，先无参数名打开模式菜单，按返回的完整名称切换到 ChatGPT。已有草稿、附件不匹配、界面变化时会停止。不要盲目重试已提交的指令。

## 项目与目录

1. `chatgpt_open` 唤起应用，`chatgpt_new_window` 获取独立窗口。以下工具均传实际 `window`。
2. `chatgpt_select_mode` 不传 name 查看选项，再传菜单中的 Codex 完整名称。如果已是 Codex，跳过此步。
3. `chatgpt_select_project` 不传 name 列出侧栏已有项目，再传 `name` 打开该项目的新聊天。检查 `controls` 中的 `切换项目：项目名`。仅支持已加入桌面版的工作目录，路径重名时请先在应用中区分。不会自动改变权限。
4. `chatgpt_send` 可按下例提交。title 用 `chatgpt_inspect` 返回的实际值。工作模式可能访问文件、运行命令、调用外部工具，只委托已获授权的任务。遇到审批由本人在桌面端处理。

```json
{"window":12345,"new_chat":false,"title":"ChatGPT","project":"example-project","allow_work":true,"prompt":"仅回复 READY，不读取文件，不调用工具。"}
```

5. 用 `chatgpt_task_status` 或 `chatgpt_get_response` 传 `task_id` 查询。异步任务按查询刷新，收到 completed 后可跨进程读取缓存。`chatgpt_list_tasks` 列出最近任务。`chatgpt_stop` 只对已匹配且正在生成的任务请求停止。`chatgpt_ask` 同步等待，超时不会取消桌面任务。遇到 unconfirmed 时先核对窗口和聊天，切回原聊天后再查询。确认前不要切走或发下一条消息。重复的同一问题和相同轮数可能无法区分。

## 对话、工具与文件

- `chatgpt_new_chat` 在指定窗口新建聊天。`chatgpt_list_chats`、`chatgpt_switch_chat` 按侧栏可访问的唯一标题切换。`chatgpt_get_messages` 返回界面可读取的最近消息。富文本、代码、表格可能拆行或重复，长对话可能只加载部分历史。
- `chatgpt_select_model`、`chatgpt_select_tool` 先不传 name 查看菜单，再传完整菜单名称。菜单项随账号和版本变化。点击后检查界面确认，子菜单不保证可用。
- `chatgpt_upload_file`、`chatgpt_upload_image` 接受绝对路径 `path`，粘贴会触发上传。使用前确认文件可发送给 ChatGPT。等待 inspect 中 uploading 为 false，并核对 attachments。再调用 ask 或 send，传 `new_chat:false`、`window`、`title` 和 `files:["mcp-sample.txt"]`，files 只填文件名。剪贴板会临时替换，未被其他应用改写时尝试恢复。
- `chatgpt_download_file` 传 `name` 点击唯一的下载按钮。保存位置和确认弹窗由桌面应用决定，返回 clicked 不代表文件落盘。

## 安装、验证与卸载

需要 macOS Command Line Tools、Node.js 24+ 和已登录的桌面版。为启动服务的宿主开启系统设置中的隐私与安全性 → 辅助功能。界面树未就绪时先唤起应用，等待几秒再试。应用隐藏、锁屏、切换桌面和版本更新可能影响读取。依赖 macOS 私有窗口编号函数 `_AXUIElementGetWindow`，系统升级后可能需要适配。

```sh
bash scripts/install.sh
node tests/client.mjs '["status",{}]'
npm test
bash scripts/uninstall.sh
```

可用 `CODEX_CLI` 指定 Codex 可执行文件。安装脚本注册当前目录，移动目录后需重新安装。其他客户端可配置 stdio，命令是 node 的绝对路径，参数是本目录 dist/index.js 的绝对路径。只连接可信客户端。任务记录包含提问摘要哈希、附件名及已完成回复明文，保存在 `~/Library/Application Support/chatgpt-desktop-mcp/tasks.sqlite`，启动时清理超过七天的记录。卸载仅取消注册，保留文件和聊天历史。
