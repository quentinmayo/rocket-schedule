// Read one bot's visible Activity panel. Only navigation buttons are pressed.
import AppKit
import ApplicationServices
import ImageIO
import ScreenCaptureKit
import UniformTypeIdentifiers

enum ReadError: Error { case inaccessible, missingBot, panelUnavailable, invalidRoutine }
func attr(_ el: AXUIElement, _ key: String) -> CFTypeRef? {
  var v: CFTypeRef?
  AXUIElementCopyAttributeValue(el, key as CFString, &v)
  return v
}
func str(_ el: AXUIElement, _ key: String) -> String { attr(el, key) as? String ?? "" }
func label(_ el: AXUIElement) -> String {
  for k in ["AXTitle", "AXDescription", "AXValue"] {
    let v = str(el, k)
    if !v.isEmpty { return v }
  }
  return ""
}
func children(_ el: AXUIElement) -> [AXUIElement] { attr(el, "AXChildren") as? [AXUIElement] ?? [] }
func find(_ el: AXUIElement, _ role: String, _ name: String, depth: Int = 0) -> AXUIElement? {
  if str(el, "AXRole") == role && label(el) == name { return el }
  if depth > 25 || str(el, "AXRole") == "AXMenuBar" { return nil }
  for c in children(el) { if let match = find(c, role, name, depth: depth + 1) { return match } }
  return nil
}
func controls(_ el: AXUIElement, role: String) -> [AXUIElement] {
  if str(el, "AXRole") == role { return [el] }
  return children(el).flatMap { controls($0, role: role) }
}
func frame(_ el: AXUIElement) -> CGRect? {
  guard let p = attr(el, "AXPosition"), let s = attr(el, "AXSize") else { return nil }
  var origin = CGPoint.zero
  var size = CGSize.zero
  guard AXValueGetValue(p as! AXValue, .cgPoint, &origin),
    AXValueGetValue(s as! AXValue, .cgSize, &size)
  else { return nil }
  return CGRect(origin: origin, size: size)
}
@available(macOS 14.0, *)
func avatar(_ el: AXUIElement, app: NSRunningApplication) async throws -> String? {
  guard CGPreflightScreenCaptureAccess(), let rect = frame(el), rect.width >= 16, rect.width <= 180,
    abs(rect.height - rect.width) < 5
  else { return nil }
  let content = try await SCShareableContent.excludingDesktopWindows(
    true, onScreenWindowsOnly: true)
  guard
    let win = content.windows.first(where: {
      $0.owningApplication?.processID == app.processIdentifier && $0.windowLayer == 0
        && $0.frame.contains(rect)
    })
  else { return nil }
  let conf = SCStreamConfiguration()
  conf.ignoreShadowsSingleWindow = true
  conf.sourceRect = rect.offsetBy(dx: -win.frame.minX, dy: -win.frame.minY)
  conf.width = 96
  conf.height = 96
  conf.showsCursor = false
  let image = try await SCScreenshotManager.captureImage(
    contentFilter: SCContentFilter(desktopIndependentWindow: win), configuration: conf)
  let output = NSMutableData()
  guard
    let dest = CGImageDestinationCreateWithData(output, UTType.png.identifier as CFString, 1, nil)
  else { return nil }
  CGImageDestinationAddImage(dest, image, nil)
  guard CGImageDestinationFinalize(dest) else { return nil }
  return (output as Data).base64EncodedString()
}
struct Routine: Encodable {
  let name: String
  let cadence: String
  let status: String
}
struct Snapshot: Encodable {
  let name: String
  let routines: [Routine]
  let icon: String?
}
@main struct Reader {
  static func main() async {
    do { try await readPanel() } catch {
      FileHandle.standardError.write(Data("Could not read Grok panel: \(error)\n".utf8))
      exit(1)
    }
  }
  @MainActor static func readPanel() async throws {
    _ = NSApplication.shared
    guard CommandLine.arguments.count == 2, AXIsProcessTrusted(),
      let app = NSWorkspace.shared.runningApplications.first(where: {
        $0.localizedName == "Grok Bot"
      })
    else { throw ReadError.inaccessible }
    let name = CommandLine.arguments[1]
    let root = AXUIElementCreateApplication(app.processIdentifier)
    guard let sidebar = find(root, "AXGroup", "Bots"),
      let button = controls(sidebar, role: "AXButton").first(where: {
        label($0) == name || label($0).hasPrefix(name + ", ")
      })
    else { throw ReadError.missingBot }
    AXUIElementPerformAction(button, kAXPressAction as CFString)
    var opened = false
    for _ in 0..<28 {
      try await Task.sleep(nanoseconds: 250_000_000)
      guard let panel = find(root, "AXGroup", "Conversation details") else {
        if !opened, let details = find(root, "AXButton", "View conversation details") {
          AXUIElementPerformAction(details, kAXPressAction as CFString)
          opened = true
        }
        continue
      }
      guard let field = find(panel, "AXTextField", "Bot name"), str(field, "AXValue") == name else {
        continue
      }
      let list = find(panel, "AXList", "Routines")
      guard list != nil || find(panel, "AXButton", "Create a routine") != nil else { continue }
      var routines: [Routine] = []
      if let list {
        let checks = controls(list, role: "AXCheckBox")
        let buttons = controls(list, role: "AXButton")
        let titles = buttons.compactMap { controls($0, role: "AXStaticText").first.map(label) }
        for check in checks {
          let info = label(check)
          guard let prefix = ["Pause ", "Resume "].first(where: { info.hasPrefix($0) }) else {
            throw ReadError.invalidRoutine
          }
          let rest = String(info.dropFirst(prefix.count))
          let title = titles.filter { rest.hasPrefix($0 + ", ") }.max(by: { $0.count < $1.count })
          // Some Electron versions flatten the row button's text children.
          let split = rest.range(of: ", ")
          guard let n = title ?? split.map({ String(rest[..<$0.lowerBound]) }) else {
            throw ReadError.invalidRoutine
          }
          routines.append(
            Routine(
              name: n, cadence: String(rest.dropFirst(n.count + 2)),
              status: prefix == "Pause " ? "Active" : "Paused"))
        }
        guard !checks.isEmpty else { throw ReadError.invalidRoutine }
      }
      var icon: String?
      if #available(macOS 14.0, *), let edit = find(panel, "AXButton", "Edit Bot avatar") {
        icon = try? await avatar(edit, app: app)
      }
      print(
        String(
          decoding: try JSONEncoder().encode(Snapshot(name: name, routines: routines, icon: icon)),
          as: UTF8.self))
      return
    }
    throw ReadError.panelUnavailable
  }
}
