# chatgpt-desktop-mcp

让 Codex、Google Antigravity 或其他支持 **MCP stdio** 的客户端操作 Mac 上已登录的 ChatGPT 桌面版。你可以让客户端把问题发到独立窗口、读取回复、带着文件继续追问，或在已有的 Codex 项目里提交工作任务。

服务通过 macOS 辅助功能读取和操作真实窗口，复用桌面版账号，无需配置 OpenAI API Key。**执行期间请保持 Mac 解锁，并把目标窗口留给服务使用。**

[安装与配置](#安装与配置) · [Antigravity 接入](#antigravity-接入) · [委派任务](#使用-codex-exec-委派任务) · [首次验证](#首次验证) · [使用示例](#使用示例) · [工具速查](#工具速查) · [故障排查](#故障排查)

## 能做什么

| 场景 | 操作方式 |
| --- | --- |
| 快速问答 | `chatgpt_ask` 默认优先复用空闲专用窗口，新建聊天并等待回复 |
| 连续追问 | 按窗口 ID 和聊天标题定位对话，读取历史消息后继续发送 |
| 长任务 | `chatgpt_send` 返回任务 ID，客户端可以先做其他事，稍后查询结果 |
| 文件分析 | 上传本地文件或图片，确认附件就绪后连同问题一起发送 |
| 项目协作 | 在 Codex 模式列出已有项目，选定项目后显式允许工作模式 |
| 桌面控制 | 查看可选模型和工具、切换模式、请求停止生成或点击下载按钮 |

**兼容范围**：已在 Apple Silicon、中文界面、Node.js 24 的 macOS 环境验证。当前桥接程序识别的应用标识为 `com.openai.codex`。其他应用标识、界面语言或版本可能需要适配。菜单、模型和项目以桌面版实际显示为准。

## 安装与配置

### 1. 检查环境

先安装并登录 ChatGPT 桌面版，准备 Git、Node.js 24 或更高版本、npm 和带 Swift 编译器的 Xcode Command Line Tools。使用自动注册脚本还需要 Codex CLI。

```bash
node --version
npm --version
xcrun --find swiftc
codex --version  # 仅自动注册到 Codex 时需要
```

如果找不到 `swiftc`，运行 `xcode-select --install` 并完成安装。在 **系统设置 → 隐私与安全性 → 辅助功能** 中，为启动 MCP 的宿主应用授权。终端测试与图形客户端可能分别需要授权。

```bash
git clone https://github.com/lvyuanx/chatgpt-desktop-mcp.git
cd chatgpt-desktop-mcp
```

### 2. 选择一种注册方式

#### 方式 A · 自动注册到 Codex

```bash
bash scripts/install.sh
codex mcp get chatgpt-desktop
```

脚本依次安装锁定依赖、编译 Swift 和 TypeScript、运行单元测试，并注册名为 `chatgpt-desktop` 的 stdio 服务。若机器上有多个 Codex CLI，可在运行脚本前设置 `export CODEX_CLI="/实际路径/codex"`。

#### 方式 B · 手动配置 Codex 或其他客户端

先构建，再打印配置需要的两个绝对路径。

```bash
npm ci
npm run build
npm test
node -p 'process.execPath'
node -p 'require("node:path").resolve("dist/index.js")'
```

将下方的 `command` 和 `args` 分别替换为最后两条命令的输出。**已使用方式 A 的用户无需重复添加。**

Codex 用户可在 `~/.codex/config.toml` 中添加以下配置。

```toml
[mcp_servers.chatgpt-desktop]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/chatgpt-desktop-mcp/dist/index.js"]
```

### Antigravity 接入

只使用 Google Antigravity 时，无需安装 Codex CLI 或运行 `scripts/install.sh`。先按方式 B 完成构建。如果已经为 Codex 构建过，可以复用同一份 `dist/index.js`，但仍需在 Antigravity 中单独注册。

**选择配置范围**，同一服务只需配置一次。

| 使用范围 | 配置文件 |
| --- | --- |
| 所有项目 | `~/.gemini/config/mcp_config.json` |
| 仅当前工作区 | `<工作区根目录>/.agents/mcp_config.json`，注意避免将个人绝对路径提交到共享仓库 |

在 Antigravity IDE 的 Agent 侧栏顶部点击 **… → MCP Servers → Manage MCP Servers → View raw config**。使用 Antigravity App 时，可直接编辑上表中的文件，再到 **Settings → Installed MCP Servers** 查看连接状态。CLI 用户可输入 `/mcp` 检查服务。

**生成本机配置**。在本仓库根目录执行以下命令，终端会打印已填好绝对路径的 JSON，不会改写已有文件。

```bash
node -e 'console.log(JSON.stringify({mcpServers:{"chatgpt-desktop":{command:process.execPath,args:[require("node:path").resolve("dist/index.js")]}}},null,2))'
```

新文件可直接粘贴输出。已有 `mcpServers` 时，只合并其中的 `chatgpt-desktop` 条目，保留其他服务。以下为结构示例，其他支持 `mcpServers` 的 JSON 客户端也可以参考。

```json
{
  "mcpServers": {
    "chatgpt-desktop": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/chatgpt-desktop-mcp/dist/index.js"]
    }
  }
}
```

保存后重新加载客户端的 MCP 配置或重启客户端。服务由客户端按需启动，无需单独监听端口。移动仓库或更换 Node.js 安装位置后，请更新绝对路径。

**在 Antigravity 中验证**。先打开并登录 ChatGPT 桌面版，再在 Antigravity 新对话中输入以下指令。

> 调用 chatgpt-desktop 的 chatgpt_status，告诉我 running、trusted 和窗口数量。不要发送聊天消息。

确认 `running` 和 `trusted` 都为 `true` 后，可在普通聊天模式测试一次真实收发。

> 用 chatgpt_ask 新建聊天，要求 ChatGPT 只回复 AGY_READY，等待 60 秒，返回实际收到的 response。

若终端测试通过而 Antigravity 报权限错误，请检查 macOS 辅助功能中启动服务的 Antigravity 宿主是否也已获授权。若找不到服务，先核对当前工作区、JSON 格式和两个绝对路径，再重新加载配置。更多配置项见 [Google Antigravity MCP 官方文档](https://antigravity.google/docs/mcp/)。

### 使用 codex-exec 委派任务

完成上面的 MCP 接入并验证连接后，可以安装仓库中的 [全局 Skill](skills/codex-exec/SKILL.md)。MCP 提供桌面操作工具，`/codex-exec` 告诉 Antigravity 如何派发任务、跟踪结果和要求返工。只安装 MCP 不会自动添加这条命令。

**安装或更新**。在仓库根目录执行以下命令。若已有同名技能，`cp -i` 会在覆盖前询问，保留自定义内容时请手动合并。

```bash
mkdir -p ~/.gemini/config/skills/codex-exec
cp -i skills/codex-exec/SKILL.md ~/.gemini/config/skills/codex-exec/SKILL.md
```

重新加载 Antigravity 或打开新对话，输入 `/codex-exec` 查找技能。若没有提示，核对文件路径与 [Antigravity Skills 文档](https://antigravity.google/docs/skills/)，重启客户端后再试。

**直接描述任务**。无需先写计划。以下示例任选一条在 Antigravity 对话中发送。

```text
/codex-exec 修复登录接口返回 500 的问题，并补充回归测试
/codex-exec gpt6.3 astra high 优化订单列表查询，给出优化前后的耗时对比
/codex-exec 使用 GPT-6.3 Astra，推理强度设为高，检查当前改动，只报告问题，不修改文件
```

明确写出的任务优先，不会顺带执行无关旧计划。简单任务直接派发，复杂任务由 Antigravity 简要拆分后交给 Codex 实施。

**执行已有计划**。如果只输入命令或模型参数，技能会查找当前对话中最新已确认且尚未完成的计划。没有可执行计划时，会询问具体任务。下表中的命令都适用于这种方式。

| 输入 | 本次桌面 Codex 使用的模型和推理强度 |
| --- | --- |
| `/codex-exec` | 默认 GPT-6.3 Astra，low（轻度） |
| `/codex-exec gpt6.3 astra high` | GPT-6.3 Astra，high |
| `/codex-exec 这次用 GPT-6.3 Astra，推理强度设为高` | GPT-6.3 Astra，high |
| `/codex-exec high` | 默认模型，high |
| `/codex-exec 使用 GPT-6.2 Sol` | 指定模型，默认 low，需桌面版支持 |

覆盖仅适用于本次任务及其返工。下次单独使用 `/codex-exec` 仍以 GPT-6.3 Astra + low 为目标。它不会更改 Antigravity 自己的模型，也不影响直接调用 MCP 的默认行为。

Antigravity 负责关键决策、派发和验收，桌面 Codex 负责开发、测试和修复。Antigravity 会按技能指令核对项目、模型和推理强度，异步提交任务，检查修改与测试证据，未达标时继续委派返工。请保持目标窗口打开，审批由用户处理。

**模型选择依赖桌面界面**。Skill 通过自然语言解析要求，MCP 按可见菜单项操作。若当前版本没有暴露强度选项、模型不可用或无法确认选中状态，技能要求暂停派发。此时在目标 Codex 窗口手动选好模型和强度，再告诉 Antigravity「重新核对后继续原任务」。

### 窗口复用与关闭

更新服务后重启 MCP 客户端，并按上文重新复制全局 Skill。新版 `/codex-exec` 会在同一窗口返工，所有项目验收通过后调用关闭工具。直接调用 `ask` 或 `send` 的客户端需要自行确认验收。`completed` 只表示已读取回复，便于先追问再关闭。

```bash
node tests/client.mjs '["list_windows",{}]'
# 确认验收后，替换为实际窗口和最新任务 ID
node tests/client.mjs '["close_window",{"window":12345,"task_id":"12345678-1234-4123-8123-123456789abc"}]'
node tests/client.mjs '["cleanup_windows",{}]'
```

`closed:true` 表示已确认关闭。若返回 `reason`，窗口会保留。服务优先复用空白专用窗口或已验收且仍匹配原对话的空闲窗口。草稿、附件、生成中、对话变化或前台近期输入会阻止回收。没有后台定时清理，稍后可再次调用清理工具。用户自建窗口、升级前遗留窗口以及应用重启后无法核对归属的窗口不参与回收。关闭窗口不执行删除聊天操作。

## 首次验证

在仓库根目录运行自带的测试客户端。第一条命令只检查连接，不发送聊天消息。

```bash
node tests/client.mjs '["status",{}]'
```

正常情况下会看到 `tools 24`。`running` 表示应用是否运行，`trusted` 表示当前进程是否有辅助功能权限，`windows` 列出窗口 ID 和标题。若应用未运行，可以先执行 `node tests/client.mjs '["open",{}]'`。

确认桌面版处于普通聊天模式后，可运行一次真实问答。此命令会使用当前账号创建聊天并发送测试消息。

```bash
node tests/client.mjs '["ask",{"prompt":"请只回复 MCP_READY","timeout":60}]'
```

返回中出现 `"status":"completed"` 和 `"response":"MCP_READY"` 即表示收发成功。测试客户端只打印每次结果的前 800 个字符，单次调用超时为 90 秒。长任务建议使用 `send`。

## 使用示例

可以直接对已连接服务的客户端说：

> 用 chatgpt-desktop 新开一个普通聊天，请它比较两种缓存更新策略。拿到回复后，在同一对话追问各自的失败场景，最后整理成表格。

以下命令均在仓库根目录运行。测试客户端会自动补上 `chatgpt_` 前缀。直接调用 MCP 时，请使用完整工具名，并将数组第二项作为工具参数。**将示例中的窗口 ID、标题、任务 UUID、项目名和文件路径换成实际值。**

### 在同一对话追问

先查窗口，再读取目标窗口的标题和最近消息。桌面版可能自动改名，发送时使用 `inspect` 最新返回的 `title`。

```bash
node tests/client.mjs '["status",{}]'
node tests/client.mjs '["inspect",{"window":12345}]' '["get_messages",{"window":12345,"limit":4}]'
node tests/client.mjs '["ask",{"window":12345,"new_chat":false,"title":"缓存更新策略","prompt":"把刚才的失败场景整理成表格。","timeout":60}]'
```

`new_chat` 默认为 `true`。**只传 `window` 仍会新建聊天**。续聊必须同时传 `new_chat:false`、`window` 和 `title`。

### 异步提交和查询

```bash
node tests/client.mjs '["send",{"prompt":"比较轮询与事件通知，分别给出适用场景。"}]'
```

从返回值复制 `task_id`，替换下面的 UUID。可以在另一个终端或稍后的进程中查询。

```bash
node tests/client.mjs '["task_status",{"task_id":"12345678-1234-4123-8123-123456789abc"}]'
node tests/client.mjs '["get_response",{"task_id":"12345678-1234-4123-8123-123456789abc"}]'
```

两个查询工具都会刷新未完成的任务。**在首次读到 `completed` 之前，保留原窗口和对话，不要发送下一条消息。** 服务按查询读取界面，完成后才把回复存入本地缓存。

| 返回值 | 下一步 |
| --- | --- |
| `submitted`、`running`、`pending` | 已提交、正在生成或等待完整回复，稍后再次查询 |
| `needs_confirmation` | 到桌面版查看并处理审批，然后继续查询 |
| `unconfirmed` | 当前界面与任务不匹配或尚未刷新。核对原窗口和聊天，避免重复发送 |
| `completed` | 从 `response` 读取结果 |
| `stop_requested` | 已请求停止，请在桌面版确认实际状态 |
| `timed_out: true` | `ask` 结束等待，桌面任务可能仍在运行。使用原 `task_id` 继续查询 |

### 上传文件并提问

先用 `new_window` 创建空白窗口。**粘贴附件就可能触发上传**，只选择允许发送给 ChatGPT 的文件。

```bash
node tests/client.mjs '["new_window",{}]'
node tests/client.mjs '["upload_file",{"window":12345,"path":"/absolute/path/to/notes.txt"}]'
node tests/client.mjs '["inspect",{"window":12345}]'
```

等到 `uploading` 为 `false` 且 `attachments` 中出现 `notes.txt`，再用当前标题提交。`path` 需要绝对路径，`files` 只填当前窗口内的全部附件名。

```bash
node tests/client.mjs '["ask",{"window":12345,"new_chat":false,"title":"ChatGPT","files":["notes.txt"],"prompt":"提取文档中的行动项和负责人。","timeout":60}]'
```

图片可改用 `upload_image`。如果桌面版返回下载按钮，先从 `inspect.controls` 获取唯一的完整按钮名称，再调用 `download_file`。`clicked` 只表示点击成功，请在桌面版确认保存位置和文件是否落盘。

### 在指定 Codex 项目中工作

在空闲窗口中调用 `select_mode` 查看 `menu`，再用完整选项名切换到 Codex。若已在 Codex 模式，直接列出项目。

```bash
node tests/client.mjs '["select_mode",{"window":12345}]'
node tests/client.mjs '["select_mode",{"window":12345,"name":"Codex 构建、调试和发布"}]'
node tests/client.mjs '["select_project",{"window":12345}]'
node tests/client.mjs '["select_project",{"window":12345,"name":"example-project"}]'
```

`select_project` 在已有项目里新建聊天，不会自动发送任务。核对返回的 `title` 和 `controls` 中的 `切换项目：example-project`，再提交。示例只做连接测试。

```bash
node tests/client.mjs '["send",{"window":12345,"new_chat":false,"title":"ChatGPT","project":"example-project","allow_work":true,"prompt":"仅回复 READY，不读取文件，不执行命令，不调用工具。"}]'
```

`project` 用来核对已选项目，不能直接打开任意文件夹。`allow_work` 默认为 `false`。打开它后，任务可能使用桌面版已有权限读取或修改文件、执行命令和调用外部工具。只在授权范围内使用，并自行处理桌面审批。

## 工具速查

共 24 个工具。下表用 `?` 标记可选参数。`ask` 和 `send` 共享 `prompt`、`window?`、`new_chat?`、`title?`、`files?`、`project?` 和 `allow_work?`。`prompt` 最长 50,000 个字符。

| 工具 | 参数与用途 |
| --- | --- |
| `chatgpt_status` | 无参数，检查应用、权限及窗口 |
| `chatgpt_open` | `window?`，启动应用或唤起指定窗口 |
| `chatgpt_new_window` | 无参数，优先复用可用的专用窗口，否则新建 |
| `chatgpt_list_windows` | 无参数，列出窗口归属、最近任务和验收标记 |
| `chatgpt_close_window` | `window`、`task_id`，确认验收并尝试关闭该任务的专用窗口 |
| `chatgpt_cleanup_windows` | 无参数，重试关闭已验收的空闲窗口 |
| `chatgpt_inspect` | `window`，查看标题、草稿、附件、菜单及控件 |
| `chatgpt_new_chat` | `window`，在指定窗口新建聊天 |
| `chatgpt_list_chats` | `window`，读取侧栏可访问的聊天标题 |
| `chatgpt_switch_chat` | `window`、`title`，按唯一标题切换 |
| `chatgpt_get_messages` | `window`、`limit?`，读取最近 1–100 条消息，默认 10 条 |
| `chatgpt_ask` | 共享参数及 `timeout?`，等待 1–3600 秒，默认 300 秒 |
| `chatgpt_send` | 共享参数，提交后返回任务 ID |
| `chatgpt_task_status`、`chatgpt_get_response` | `task_id`，刷新状态并返回已完成的回复 |
| `chatgpt_list_tasks` | 无参数，列出最近 50 条任务记录，不含回复正文 |
| `chatgpt_stop` | `task_id`，仅对匹配且正在生成的任务请求停止 |
| `chatgpt_select_mode`、`chatgpt_select_model`、`chatgpt_select_tool` | `window`、`name?`，省略名称查看菜单，传完整名称选择 |
| `chatgpt_select_project` | `window`、`name?`，列出或选择已有项目 |
| `chatgpt_upload_file`、`chatgpt_upload_image` | `window`、`path`，粘贴本地文件或图片 |
| `chatgpt_download_file` | `window`、`name`，点击以“下载”或“Download”开头的唯一按钮 |

## 故障排查

| 现象 | 处理方法 |
| --- | --- |
| 客户端找不到服务 | 核对 Node.js 与 `dist/index.js` 的绝对路径，重新构建并重载客户端 |
| `trusted:false` 或辅助功能报错 | 检查实际启动服务的宿主是否获授权，重启该宿主后再试 |
| `windows` 为空、界面未就绪 | 唤起应用并解锁屏幕，等窗口加载后重新运行 `status` 和 `inspect` |
| 输入框已有草稿或附件不一致 | 先自行保存草稿，核对附件列表。新窗口也可能同步已有草稿 |
| 当前为工作模式 | 普通问答可在空白窗口用 `select_mode` 传 `name` 为 `聊天`，不要为绕过报错开启工作权限 |
| 控件匹配数为 0 或大于 1 | 展开侧栏、关闭无关菜单，核对语言和完整标题。重名时手动定位后再检查窗口 |
| 查询不到刚才的回复 | 切回原对话，等待界面刷新。可用 `list_tasks` 找回任务 ID，用 `get_messages` 核对消息 |

## 数据与限制

- 服务只通过本机 stdio 与客户端通信。发送的消息和附件仍由桌面版处理。只接入可信客户端。
- 任务记录保存在 `~/Library/Application Support/chatgpt-desktop-mcp/tasks.sqlite`，包含提问哈希、附件名和已缓存的明文回复。服务启动时清理创建时间超过七天的记录。
- 粘贴期间可能临时替换剪贴板。若没有其他程序改写剪贴板，服务会尝试恢复原内容。
- 读取范围取决于辅助功能树。长对话可能只加载部分消息，表格和代码可能拆行或重复。相同轮数和相同问题的不同对话可能无法区分。
- 窗口识别依赖 macOS 私有函数 `_AXUIElementGetWindow`。系统或桌面版更新后可能需要适配。图片上传、下载、停止生成以及多级菜单仍需按具体版本实测。

## 更新与卸载

在仓库根目录更新，完成后重启 MCP 客户端。

```bash
git pull --ff-only
npm ci
npm run build
npm test
```

自动注册的 Codex 用户可运行 `bash scripts/uninstall.sh` 取消注册。手动配置的客户端请移除 `chatgpt-desktop` 配置项。卸载脚本保留源码、本地任务数据库和桌面版聊天历史。
