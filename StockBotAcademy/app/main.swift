import Cocoa
import WebKit

let NAME = "Stock Bot + RAG + LLM"

// Serves the bundled page from the app itself: the window has no access to the network.
final class BundleServer: NSObject, WKURLSchemeHandler {
    let root: URL
    init(root: URL) { self.root = root.standardizedFileURL }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let file = root.appendingPathComponent(url.path.isEmpty || url.path == "/" ? "/index.html" : url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "woff2": "font/woff2"]
        let head = ["Content-Type": types[file.pathExtension] ?? "application/octet-stream", "Content-Length": String(data.count), "Access-Control-Allow-Origin": "*"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: head)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// The page draws its own bar where the title bar would be, and asks to be dragged from it.
final class Window: NSWindow {
    var testing = false // a test window stays behind the others but must answer the keyboard as if it were in front
    override var isKeyWindow: Bool { testing || super.isKeyWindow }
    override func layoutIfNeeded() { super.layoutIfNeeded(); centreButtons() }
    func centreButtons() {
        guard !styleMask.contains(.fullScreen) else { return }
        for (i, kind) in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].enumerated() {
            guard let b = standardWindowButton(kind), let bar = b.superview else { continue }
            let y = bar.convert(NSPoint(x: 0, y: frame.height - 26), from: nil).y - b.frame.height / 2
            let at = NSPoint(x: 20 + CGFloat(i) * 23, y: y)
            if b.frame.origin != at { b.setFrameOrigin(at) }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    static let repository = URL(string: "https://github.com/rocconazzarelli-arch/Algorithmic-Investment-System")!
    static let chapters = 12
    var window: Window!
    var web: WKWebView!
    // Tests use their own set of preferences, so they never touch the reader's notes.
    lazy var defaults: UserDefaults = value(of: "--defaults").flatMap { UserDefaults(suiteName: $0) } ?? .standard
    var testing: Bool { value(of: "--tour") != nil }

    func applicationDidFinishLaunching(_ note: Notification) {
        let conf = WKWebViewConfiguration()
        conf.setURLSchemeHandler(BundleServer(root: Bundle.main.resourceURL!.appendingPathComponent("web")), forURLScheme: "stockbot")
        conf.websiteDataStore = .nonPersistent()
        conf.userContentController.add(self, name: "academy")
        conf.preferences.tabFocusesLinks = true // so that Tab reaches buttons and switches, not only sliders
        let saved: [String: Any] = [
            "completed": defaults.string(forKey: "academy.completed") ?? "",
            "notes": (0..<Self.chapters).map { defaults.string(forKey: "academy.note.\($0)") ?? "" },
        ]
        let json = String(data: try! JSONSerialization.data(withJSONObject: saved), encoding: .utf8)!
        conf.userContentController.addUserScript(WKUserScript(source: "window.ACADEMY = \(json);", injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1440, height: 900)
        window = Window(contentRect: NSRect(origin: .zero, size: NSSize(width: min(1480, screen.width * 0.94), height: min(940, screen.height * 0.94))),
                        styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = NAME
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(red: 0.043, green: 0.047, blue: 0.055, alpha: 1)
        window.contentMinSize = NSSize(width: 1120, height: 700)
        window.isReleasedWhenClosed = false
        window.isMovable = false
        window.testing = testing
        window.delegate = self
        web = WKWebView(frame: window.contentView!.bounds, configuration: conf)
        web.autoresizingMask = [.width, .height]
        web.underPageBackgroundColor = window.backgroundColor
        web.navigationDelegate = self
        window.contentView!.addSubview(web)
        window.center()
        if let wh = value(of: "--size")?.split(separator: "x").compactMap({ Double($0) }), wh.count == 2 {
            window.setContentSize(NSSize(width: wh[0], height: wh[1]))
        } else if !testing {
            window.setFrameAutosaveName("main")
        }
        if testing { window.orderBack(nil) } else { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
        web.load(URLRequest(url: URL(string: "stockbot://app/index.html" + (value(of: "--at").map { "#" + $0 } ?? ""))!))
        if let folder = value(of: "--tour") { Task { await tour(into: folder) } }
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return }
        switch op {
        case "save":
            guard let key = body["key"] as? String, key.hasPrefix("academy."), let value = body["value"] as? String else { return }
            defaults.set(value, forKey: key)
        case "export": export(body["text"] as? String ?? "")
        case "open": NSWorkspace.shared.open(Self.repository)
        case "test" where testing: act(body)
        case "zoom": window.performZoom(nil)
        case "drag":
            if let e = NSApp.currentEvent, e.type == .leftMouseDown || e.type == .leftMouseDragged { window.performDrag(with: e) }
            else if NSEvent.pressedMouseButtons & 1 == 1, let e = NSEvent.mouseEvent(with: .leftMouseDown, location: window.mouseLocationOutsideOfEventStream, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1) { window.performDrag(with: e) }
        default: break
        }
    }

    private func export(_ text: String) {
        let save = NSSavePanel()
        save.nameFieldStringValue = "My Stock Bot notebook.txt"
        save.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = save.url else { return }
            do { try text.write(to: url, atomically: true, encoding: .utf8) } catch { NSAlert(error: error).runModal() }
        }
    }

    @objc func openChapter(_ item: NSMenuItem) { web.evaluateJavaScript("app.go(\(item.tag), 0)") }
    @objc func openNotebook(_ item: NSMenuItem) { web.evaluateJavaScript("app.book()") }
    @objc func exportNotes(_ item: NSMenuItem) { web.evaluateJavaScript("app.shell('export', { text: app.exportText() })") }

    func windowDidResize(_ n: Notification) { window.centreButtons() }
    func windowDidBecomeKey(_ n: Notification) { window.centreButtons() }
    func windowDidExitFullScreen(_ n: Notification) { window.centreButtons(); web.evaluateJavaScript("document.body.classList.add('mac')") }
    func windowDidEnterFullScreen(_ n: Notification) { web.evaluateJavaScript("document.body.classList.remove('mac')") }

    // Development aid: StockBotRAGLLM --tour <folder> --defaults <test name> [--size 1120x700] [--only 3] [--js file]
    // takes a picture of every step at the end of its animation and prints any error, in a window that stays behind.
    private func value(of flag: String) -> String? {
        let a = CommandLine.arguments
        guard let i = a.firstIndex(of: flag), i + 1 < a.count else { return nil }
        return a[i + 1]
    }

    // Test only: real mouse and key events, sent to this window alone. Points are in the coordinates of the page.
    private var acts = 0
    private func act(_ o: [String: Any]) {
        let n = { (k: String) in (o[k] as? NSNumber)?.doubleValue ?? 0 }, now = { ProcessInfo.processInfo.systemUptime }
        func mouse(_ type: NSEvent.EventType, _ x: Double, _ y: Double) {
            acts += 1
            let at = NSPoint(x: x, y: web.bounds.height - y)
            if let e = NSEvent.mouseEvent(with: type, location: at, modifierFlags: [], timestamp: now(), windowNumber: window.windowNumber, context: nil, eventNumber: acts, clickCount: 1, pressure: type == .leftMouseUp ? 0 : 1) {
                switch type { case .leftMouseDown: web.mouseDown(with: e); case .leftMouseUp: web.mouseUp(with: e); case .leftMouseDragged: web.mouseDragged(with: e); default: web.mouseMoved(with: e) }
            }
        }
        switch o["do"] as? String {
        case "move": mouse(.mouseMoved, n("x"), n("y"))
        case "click": mouse(.leftMouseDown, n("x"), n("y")); mouse(.leftMouseUp, n("x"), n("y"))
        case "drag":
            let (x, y, X, Y) = (n("x"), n("y"), n("X"), n("Y"))
            mouse(.leftMouseDown, x, y)
            Task { @MainActor in
                for k in 1...8 { try? await Task.sleep(nanoseconds: 25_000_000); let t = Double(k) / 8; mouse(.leftMouseDragged, x + (X - x) * t, y + (Y - y) * t) }
                try? await Task.sleep(nanoseconds: 40_000_000); mouse(.leftMouseUp, X, Y)
            }
        case "key":
            let c = o["c"] as? String ?? "", code = UInt16(n("code")), shift: NSEvent.ModifierFlags = n("shift") > 0 ? .shift : []
            window.makeFirstResponder(web)
            for type in [NSEvent.EventType.keyDown, .keyUp] {
                if let e = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: shift, timestamp: now(), windowNumber: window.windowNumber, context: nil, characters: c, charactersIgnoringModifiers: c, isARepeat: false, keyCode: code) { type == .keyDown ? web.keyDown(with: e) : web.keyUp(with: e) }
            }
        default: break
        }
    }

    @MainActor private func tour(into folder: String) async {
        func js(_ s: String) async -> String {
            do { return try await web.callAsyncJavaScript(s, contentWorld: .page).map { "\($0)" } ?? "-" } catch { return "JS: \((error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error)" }
        }
        func pause(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }
        func shoot(_ name: String) async {
            _ = await js("app.stage.clock.finish(); document.getAnimations().forEach((a) => a.finish()); app.stage.draw()")
            await pause(0.05)
            if let image = try? await web.takeSnapshot(configuration: nil), let t = image.tiffRepresentation, let data = NSBitmapImageRep(data: t)?.representation(using: .jpeg, properties: [.compressionFactor: 0.85]) {
                try? data.write(to: URL(fileURLWithPath: "\(folder)/\(name).jpg"))
            }
        }
        try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
        for _ in 0..<100 { if await js("return window.app && app.chapter && app.chapter.steps ? 'yes' : 'no'") == "yes" { break }; await pause(0.1) }
        if let file = value(of: "--js"), let script = try? String(contentsOfFile: file, encoding: .utf8) {
            // each block between lines of dashes is run, then photographed
            for (i, block) in script.components(separatedBy: "\n---\n").enumerated() { print(i, await js(block)); await pause(0.35); await shoot("js-\(i)") }
        } else {
            for c in 0..<Self.chapters where value(of: "--only").map({ $0 == String(c) }) ?? true {
                _ = await js("await app.go(\(c), 0)")
                for s in 0..<(Int(await js("return app.chapter.steps.length")) ?? 0) {
                    if s > 0 { _ = await js("await app.go(\(c), \(s))") }
                    await pause(0.3)
                    await shoot("\(c)-\(s)")
                    if await js("if (!app.asking) return 'no'; app.answer(app.asking.right); return 'yes'") == "yes" { await pause(0.3); await shoot("\(c)-\(s)b") }
                    let clipped = await js("const b = document.getElementById('body'), t = document.getElementById('text').getBoundingClientRect(), f = document.querySelector('#text footer').getBoundingClientRect(); return (b.scrollHeight - b.clientHeight > 6 ? 'text to scroll ' + b.clientHeight + '/' + b.scrollHeight + ' ' : '') + (f.bottom > t.bottom + 1 ? 'controls past the edge ' + Math.round(f.bottom - t.bottom) : '')")
                    if !clipped.isEmpty { print("\(c)-\(s):", clipped) }
                }
            }
        }
        print("errors:", await js("return JSON.stringify(window.problems)"))
        window.performClose(nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == "stockbot" ? .allow : .cancel)
    }

    // Closing the lesson quits. AppKit's own "last window closed" also fires for helper windows, so it is not used.
    func windowWillClose(_ n: Notification) { NSApp.terminate(nil) }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(CommandLine.arguments.contains("--tour") ? .accessory : .regular)

let menu = NSMenu()
func add(_ title: String, _ items: [NSMenuItem]) {
    let top = NSMenuItem(), sub = NSMenu(title: title)
    items.forEach(sub.addItem)
    top.submenu = sub
    menu.addItem(top)
}
func own(_ title: String, _ action: Selector, _ key: String = "", tag: Int = 0) -> NSMenuItem {
    let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
    i.target = delegate; i.tag = tag
    return i
}
add(NAME, [
    NSMenuItem(title: "About \(NAME)", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""),
    .separator(),
    NSMenuItem(title: "Hide \(NAME)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"),
    NSMenuItem(title: "Quit \(NAME)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"),
])
add("File", [own("Export My Notes…", #selector(AppDelegate.exportNotes(_:)), "e")])
add("Edit", [
    NSMenuItem(title: "Undo", action: Selector(("undo:")), keyEquivalent: "z"),
    NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "Z"),
    .separator(),
    NSMenuItem(title: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x"),
    NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c"),
    NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v"),
    NSMenuItem(title: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a"),
])
let titles = ["A decision machine", "A watchlist that renews itself", "Reading the trend", "The market regime", "The ranking", "The logistic prediction", "Validating without peeking", "How much to invest", "LLM + RAG: the reviewer", "An order is not a fill", "Time, limits and maintenance", "Follow one stock"]
add("Chapters", titles.enumerated().map { own("\($0 + 1). \($1)", #selector(AppDelegate.openChapter(_:)), $0 < 9 ? "\($0 + 1)" : "", tag: $0) } + [.separator(), own("Notebook", #selector(AppDelegate.openNotebook(_:)), "j")])
let full = NSMenuItem(title: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
full.keyEquivalentModifierMask = [.command, .control]
add("Window", [
    NSMenuItem(title: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"),
    NSMenuItem(title: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"),
    full,
])
app.mainMenu = menu
app.run()
