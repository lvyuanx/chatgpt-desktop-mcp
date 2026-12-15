import ApplicationServices
import Cocoa

@_silgen_name("_AXUIElementGetWindow") func windowID(
  _ element: AXUIElement, _ id: UnsafeMutablePointer<CGWindowID>
) -> AXError
typealias E = AXUIElement
func out(_ obj: Any) -> Never {
  FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: obj))
  exit(0)
}
func fail(_ msg: String) -> Never { out(["error": msg]) }
func get(_ e: E, _ k: String) -> AnyObject? {
  var v: CFTypeRef?
  AXUIElementCopyAttributeValue(e, ("AX" + k) as CFString, &v)
  return v
}
func str(_ e: E, _ k: String) -> String { get(e, k) as? String ?? "" }
func children(_ e: E) -> [E] { get(e, "Children") as? [E] ?? [] }
func wid(_ e: E) -> Int {
  var n: CGWindowID = 0
  _ = windowID(e, &n)
  return Int(n)
}
func press(_ e: E) {
  guard AXUIElementPerformAction(e, "AXPress" as CFString) == .success else {
    fail("AXPress failed")
  }
}
let req =
  (try! JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile()))
  as! [String: Any]
let op = req["op"] as! String
let arg = req["arg"] as? String ?? ""
let id = "com.openai.codex"
guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: id).first else {
  out(["running": false, "trusted": AXIsProcessTrusted()])
}
guard AXIsProcessTrusted() else { fail("请为启动 MCP 的宿主应用授权 macOS 辅助功能") }
let root = AXUIElementCreateApplication(app.processIdentifier)
if op != "status" {
  _ = AXUIElementSetAttributeValue(root, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
  _ = AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  usleep(150000)
}
let session = "\(app.processIdentifier)-\(app.launchDate?.timeIntervalSince1970 ?? 0)"
func active(_ e: E) -> Bool {
  app.isActive && (get(e, "Main") as? Bool ?? true)
    && [CGEventType.keyDown, .leftMouseDown, .rightMouseDown, .scrollWheel, .leftMouseDragged]
      .contains {
        CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: $0) < 12
      }
}
let windows = get(root, "Windows") as? [E] ?? []
if op == "status" {
  out(
    [
      "running": true, "trusted": true, "session": session,
      "windows": windows.map { ["id": wid($0), "title": str($0, "Title")] as [String: Any] },
    ] as [String: Any])
}
if op == "newWindow" {
  guard let bar = get(root, "MenuBar") else { fail("无菜单栏") }
  let menus = children(bar as! E).flatMap(children).flatMap(children)
  let found = menus.filter { ["新建窗口", "New Window"].contains(str($0, "Title")) }
  guard found.count == 1 else { fail("未找到新建窗口菜单") }
  press(found[0])
  out(["requested": true, "session": session, "previous": windows.map(wid)])
}
let target = req["window"] as? Int ?? 0
guard let win = windows.first(where: { target == 0 || wid($0) == target }), wid(win) > 0 else {
  fail("找不到目标窗口")
}
if op == "raise" {
  app.activate(options: [])
  _ = AXUIElementPerformAction(win, "AXRaise" as CFString)
  out(["raised": true])
}
if let expected = req["expected"] as? String, expected != str(win, "Title") { fail("对话标题发生变化") }
struct Item { let e: E, r: String, t: String, d: Int, side: Bool, control: Bool }
var items = [Item]()
func walk(_ e: E, _ d: Int, _ side: Bool, _ control: Bool) {
  if d > 100 || items.count > 24000 { fail("窗口内容过长") }
  let r = str(e, "Role")
  let t = str(e, "Title")
  let s = side || ["聊天历史记录", "Chat history"].contains(t) && r == "AXGroup"
  if s && op != "list" && op != "switch" && op != "mode" && op != "new" && op != "project" {
    return
  }
  items.append(Item(e: e, r: r, t: t, d: d, side: s, control: control))
  if ["AXStaticText", "AXTextArea", "AXImage"].contains(r) { return }
  for c in children(e) {
    walk(c, d + 1, s, control || ["AXButton", "AXPopUpButton", "AXCheckBox"].contains(r))
  }
}
walk(win, 0, false, false)
if !items.contains(where: { $0.r == "AXWebArea" }) {
  _ = AXUIElementSetAttributeValue(root, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
  _ = AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  fail("界面未就绪，请稍后重试")
}
let buttons = items.filter {
  [
    "AXButton", "AXPopUpButton", "AXCheckBox", "AXMenuItem", "AXMenuItemRadio",
    "AXMenuItemCheckbox", "AXRadioButton", "AXTab", "AXRow", "AXOption", "AXLink",
  ].contains($0.r) && !$0.t.isEmpty
}
func unique(_ a: [Item]) -> E {
  guard a.count == 1 else { fail("控件匹配数为 \(a.count)，请重新查看窗口") }
  return a[0].e
}
let chats = buttons.filter {
  $0.side && $0.r == "AXButton" && $0.d >= 24 && !$0.t.hasSuffix("中开始新聊天")
    && !["置顶聊天", "取消置顶聊天", "Archive chat", "Pin chat", "Unpin chat"].contains($0.t)
}
if op == "list" { out(chats.map { $0.t }) }
if op == "switch" {
  press(unique(chats.filter { $0.t == arg }))
  out(["clicked": arg])
}
if op == "mode" {
  press(unique(buttons.filter { $0.side && $0.t.hasPrefix("切换模式，当前模式") }))
  out(["opened": true])
}
if op == "new" {
  press(unique(buttons.filter { $0.side && $0.d <= 20 && ["新聊天", "New chat"].contains($0.t) }))
  out(["clicked": true])
}
let main = buttons.filter { !$0.side }
let edits = items.filter {
  $0.r == "AXTextArea"
    && [
      "询问 ChatGPT", "使用 ChatGPT 工作", "随心输入", "Ask ChatGPT", "Ask anything", "Work with ChatGPT",
      "Message Codex", "和 Codex 一起工作",
    ].contains($0.t)
}
let draft = edits.count == 1 ? (get(edits[0].e, "Value") as? String) : nil
let stops = main.filter {
  ["停止", "停止生成", "停止流式传输", "Stop", "Stop generating", "Stop streaming", "中断"].contains($0.t)
}
let attachments = main.filter { $0.t.hasPrefix("移除 ") || $0.t.hasPrefix("Remove ") }.map {
  String($0.t.drop(while: { $0 != " " }).dropFirst())
}
let uploading = items.contains {
  $0.r == "AXProgressIndicator" && ($0.t.contains("上传") || $0.t.contains("Uploading"))
}
let trim = CharacterSet.whitespacesAndNewlines
let empty = draft?.trimmingCharacters(in: trim) == ""
if op == "stop" {
  press(unique(stops))
  out(["clicked": true])
}
if op == "project" {
  let options = buttons.filter {
    $0.side && $0.r == "AXButton" && $0.t.hasPrefix("在 ") && $0.t.hasSuffix(" 中开始新聊天")
  }
  if arg.isEmpty { out(options.map { String($0.t.dropFirst(2).dropLast(" 中开始新聊天".count)) }) }
  press(unique(options.filter { $0.t == "在 \(arg) 中开始新聊天" }))
  out(["requested": arg])
}
if op == "choose" {
  press(
    unique(
      main.filter {
        ($0.r.hasPrefix("AXMenuItem") || $0.r == "AXRadioButton" || $0.r == "AXTab") && $0.t == arg
      }))
  out(["clicked": arg])
}
if op == "click" {
  guard !["发送", "Send", "提交", "Submit"].contains(arg) else { fail("请使用发送工具") }
  press(unique(main.filter { $0.t == arg }))
  out(["clicked": arg])
}
if op == "fill" || op == "send" || op == "attach" {
  if op != "attach"
    && (uploading || attachments.sorted() != ((req["files"] as? [String]) ?? []).sorted())
  {
    fail("附件上传中或附件清单不一致")
  }
  let edit = unique(edits)
  guard stops.isEmpty, let value = draft else { fail("输入框不可用或任务进行中") }
  if op == "send" {
    guard !arg.isEmpty, value.trimmingCharacters(in: trim) == arg else { fail("输入框内容与任务不一致") }
    press(unique(main.filter { ["发送", "Send", "提交", "Submit"].contains($0.t) }))
    out(["submitted": true])
  }
  guard empty else { fail("已有草稿，已保留") }
  if op == "fill"
    && AXUIElementSetAttributeValue(edit, "AXValue" as CFString, arg as CFString) == .success
  {
    out(["filled": true])
  }
  guard windows.first.map(wid) == wid(win), app.isActive else { fail("请将目标窗口置前后再粘贴") }
  guard AXUIElementSetAttributeValue(edit, "AXFocused" as CFString, kCFBooleanTrue) == .success
  else { fail("无法聚焦") }
  for _ in 0..<10 {
    usleep(100000)
    if (get(edit, "Focused") as? Bool) == true { break }
  }
  guard app.isActive, (get(edit, "Focused") as? Bool) == true,
    str(edit, "Value").trimmingCharacters(in: trim).isEmpty
  else { fail("焦点或草稿已变化") }
  let pb = NSPasteboard.general
  let old = (pb.pasteboardItems ?? []).map { i -> NSPasteboardItem in
    let c = NSPasteboardItem()
    for t in i.types { if let data = i.data(forType: t) { c.setData(data, forType: t) } }
    return c
  }
  pb.clearContents()
  let ok =
    op == "fill"
    ? pb.setString(arg, forType: .string) : pb.writeObjects([NSURL(fileURLWithPath: arg)])
  let change = pb.changeCount
  if ok {
    for down in [true, false] {
      let key = CGEvent(keyboardEventSource: nil, virtualKey: 9, keyDown: down)
      key?.flags = .maskCommand
      key?.postToPid(app.processIdentifier)
    }
    usleep(650000)
  }
  if pb.changeCount == change {
    pb.clearContents()
    pb.writeObjects(old)
  }
  out(["pasteRequested": ok])
}
var messages = [[String: String]]()
var role = ""
var parts = [String]()
var depth = 0
var done = false
func flush() {
  if !role.isEmpty { messages.append(["role": role, "text": parts.joined(separator: "\n")]) }
  parts = []
  role = ""
}
for i in items {
  if i.r == "AXHeading"
    && ["你说：", "You said:", "ChatGPT 说：", "ChatGPT said:", "最新一条回复", "Latest response"].contains(
      i.t)
  {
    flush()
    depth = i.d
    if i.t.hasPrefix("ChatGPT") {
      role = "assistant"
      done = false
    } else if i.t.hasPrefix("你") || i.t.hasPrefix("You") {
      role = "user"
      done = false
    }
    continue
  }
  if role.isEmpty { continue }
  if i.r == "AXButton" && i.d <= depth && ["复制", "复制消息", "Copy", "Copy message"].contains(i.t) {
    done = role == "assistant"
    flush()
    continue
  }
  if i.r == "AXTextArea" || i.r == "AXSplitter" {
    flush()
    continue
  }
  if i.r == "AXStaticText" && !i.control {
    let v = str(i.e, "Value")
    if !["你说：", "You said:", "ChatGPT 说：", "ChatGPT said:"].contains(v)
      && !(role == "user" && i.d == depth + 1
        && v.range(of: "[0-9]{1,2}:[0-9]{2}$", options: .regularExpression) != nil
        && !parts.isEmpty)
    {
      parts.append(v)
    }
  }
}
flush()
if op == "close" {
  guard req["session"] as? String == session, app.launchDate != nil, !active(win),
    edits.count == 1, empty, stops.isEmpty, attachments.isEmpty, !uploading, done,
    !items.contains(where: {
      $0.r == "AXSheet" || $0.r == "AXMenu"
        || ($0.r == "AXGroup" && str($0.e, "Subrole") == "AXApplicationDialog")
    }),
    messages == req["messages"] as? [[String: String]],
    str(win, "Title") == req["expected"] as? String,
    let close = get(win, "CloseButton"), !active(win)
  else { fail("窗口状态变化，已保留") }
  press(close as! E)
  out(["requested": true])
}
out(
  [
    "active": active(win), "window": wid(win), "title": str(win, "Title"),
    "editor": edits.first?.t ?? "",
    "hasDraft": !empty, "busy": !stops.isEmpty, "complete": done, "messages": messages,
    "attachments": attachments, "uploading": uploading,
    "menu": main.filter { $0.r.hasPrefix("AXMenuItem") }.map { $0.t },
    "controls": main.map { $0.t },
    "matches": !arg.isEmpty && draft?.trimmingCharacters(in: trim) == arg,
  ] as [String: Any])
