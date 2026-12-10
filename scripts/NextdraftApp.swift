import Cocoa
import CryptoKit
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    private let appRoot: String = {
        for key in ["NEXTDRAFT_ROOT", "ASKLIBZ_ROOT"] {
            if let envRoot = ProcessInfo.processInfo.environment[key], !envRoot.isEmpty {
                return envRoot
            }
        }
        if let plistRoot = Bundle.main.infoDictionary?["StudioRepoPath"] as? String, !plistRoot.isEmpty {
            return plistRoot
        }
        return "\(NSHomeDirectory())/nextdraft"
    }()
    private let studioURL: URL = {
        let configured = ProcessInfo.processInfo.environment["NEXTDRAFT_PORT"].flatMap { UInt16($0) }
        let port = configured.flatMap { $0 > 0 ? $0 : nil } ?? 3000
        return URL(string: "http://localhost:\(port)")!
    }()
    private var serverProcess: Process?
    // Bumped on every startup attempt so stale polls/termination handlers from an
    // earlier attempt can't overwrite the current screen.
    private var startupAttempt = 0
    private var serverReady = false
    private var logPath: String { "\(appRoot)/nextdraft-server.log" }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        setupMainMenu()
        setupWindow()
        ensureServerAndLoad()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
        } else {
            window.deminiaturize(nil)
            window.makeKeyAndOrderFront(nil)
        }
        NSApp.activate(ignoringOtherApps: true)
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let proc = serverProcess, proc.isRunning {
            proc.terminate()
        }
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // App menu
        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu(title: "Nextdraft")
        appMenu.addItem(withTitle: "About Nextdraft", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Hide Nextdraft", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit Nextdraft", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        // Edit menu (enables Cmd+C/V/X/A/Z inside WKWebView)
        let editMenuItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu
        mainMenu.addItem(editMenuItem)

        // View menu (Cmd+R to reload)
        let viewMenuItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload", action: #selector(reloadPage), keyEquivalent: "r")
        viewMenu.addItem(withTitle: "Home Dashboard", action: #selector(goHome), keyEquivalent: "1")
        viewMenuItem.submenu = viewMenu
        mainMenu.addItem(viewMenuItem)

        // Window menu
        let windowMenuItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenuItem.submenu = windowMenu
        mainMenu.addItem(windowMenuItem)

        NSApp.mainMenu = mainMenu
    }

    private func setupWindow() {
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width = min(1460, screenFrame.width * 0.94)
        let height = min(920, screenFrame.height * 0.92)
        let rect = NSRect(
            x: screenFrame.midX - width / 2,
            y: screenFrame.midY - height / 2,
            width: width,
            height: height
        )

        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Nextdraft"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(calibratedRed: 0.016, green: 0.043, blue: 0.067, alpha: 1.0)
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 980, height: 640)
        window.delegate = self
        window.isReleasedWhenClosed = false

        let config = WKWebViewConfiguration()
        config.websiteDataStore = WKWebsiteDataStore.default()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        config.mediaTypesRequiringUserActionForPlayback = []

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        let bootHTML = """
        <!doctype html>
        <html>
        <head><meta charset="utf-8"><style>
          body { margin:0; height:100vh; display:flex; align-items:center; justify-content:center;
                 background:#0B1728; color:#EAF4F6; font-family:-apple-system,sans-serif; }
          .box { text-align:center; }
          .badge { width:64px; height:64px; margin:0 auto 18px; display:block; }
          .sub { color:#50D6D6; font-size:13px; opacity:0.85; margin-top:6px; }
        </style></head>
        <body><div class="box"><svg class="badge" viewBox="10.986 15.507 60.171 60.171"><path fill="#1BA1A8" d="M41.072 45.593 L19.741 66.923 L28.499 75.678 L53.648 75.678 L71.157 58.169 L71.157 33.020 L49.826 54.351 Z"/><path fill="#50D6D6" d="M28.499 15.507 L10.986 33.020 L10.986 58.169 L32.317 36.838 L41.072 45.593 L62.402 24.267 L53.648 15.507 Z"/></svg><div>Starting Nextdraft...</div><div class="sub">Connecting local agents &amp; live socials</div></div></body>
        </html>
        """
        webView.loadHTMLString(bootHTML, baseURL: nil)

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
    }

    @objc private func reloadPage() {
        // On the boot/error screen there is nothing to reload: retry startup instead.
        if webView.url?.host == studioURL.host && webView.url?.port == studioURL.port {
            webView.reload()
        } else {
            ensureServerAndLoad()
        }
    }

    @objc private func goHome() {
        ensureServerAndLoad()
    }

    /// The studio requires a local session. The server keeps its secret in
    /// data/.session-token (0600); hand it over once so the server can set an
    /// HttpOnly cookie, then the token is stripped from the URL.
    private func sessionToken() -> String? {
        let tokenPath = "\(appRoot)/data/.session-token"
        guard let raw = try? String(contentsOfFile: tokenPath, encoding: .utf8) else { return nil }
        let token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard token.count == 64, token.allSatisfy({ $0.isHexDigit }) else { return nil }
        return token
    }

    private func signedInURL() -> URL {
        guard let token = sessionToken() else { return studioURL }
        var comps = URLComponents(url: studioURL, resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "nd_token", value: token)]
        return comps.url ?? studioURL
    }

    private func ensureServerAndLoad() {
        startupAttempt += 1
        let attempt = startupAttempt
        serverReady = false

        checkServerReady { [weak self] ready in
            DispatchQueue.main.async {
                guard let self = self, attempt == self.startupAttempt else { return }
                if ready {
                    self.serverReady = true
                    self.webView.load(URLRequest(url: self.signedInURL()))
                    return
                }
                self.startServer(attempt: attempt)
            }
        }
    }

    private func startServer(attempt: Int) {
        guard FileManager.default.fileExists(atPath: "\(appRoot)/package.json") else {
            showStartupError(
                title: "Nextdraft source folder is missing",
                detail: "No package.json found in:\n\(appRoot)\n\nThe project folder was moved or deleted. Restore it there, or launch with NEXTDRAFT_ROOT set to its new location."
            )
            return
        }

        if let old = serverProcess, old.isRunning { old.terminate() }

        // Track Next directly so it can shut down its server child on SIGTERM.
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/bin/zsh")
        proc.arguments = [
            "-lc",
            """
            export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
            umask 077
            cd -- "$1" && [ ! -L "$2" ] && touch "$2" && chmod 600 "$2" &&
                { node scripts/print-signin.mjs && exec node node_modules/next/dist/bin/next dev -H 127.0.0.1 -p "$3"; } > "$2" 2>&1
            """,
            "Nextdraft", appRoot, logPath, String(studioURL.port!)
        ]
        proc.terminationHandler = { [weak self] p in
            DispatchQueue.main.async {
                guard let self = self, attempt == self.startupAttempt, !self.serverReady else { return }
                self.showStartupError(
                    title: "Nextdraft server stopped (exit code \(p.terminationStatus))",
                    detail: self.logTail()
                )
            }
        }
        do {
            try proc.run()
        } catch {
            showStartupError(title: "Couldn't start the Nextdraft server", detail: error.localizedDescription)
            return
        }
        serverProcess = proc

        // ~60s: connection-refused returns immediately, so each try is ~0.5s.
        pollUntilReady(attemptsLeft: 120, attempt: attempt)
    }

    private func pollUntilReady(attemptsLeft: Int, attempt: Int) {
        guard attempt == startupAttempt, !serverReady else { return }
        if attemptsLeft <= 0 {
            showStartupError(
                title: "Nextdraft didn't start within a minute",
                detail: logTail()
            )
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            guard let self = self, attempt == self.startupAttempt, !self.serverReady else { return }
            self.checkServerReady { ready in
                DispatchQueue.main.async {
                    guard attempt == self.startupAttempt, !self.serverReady else { return }
                    if ready {
                        self.serverReady = true
                        self.webView.load(URLRequest(url: self.signedInURL()))
                    } else {
                        self.pollUntilReady(attemptsLeft: attemptsLeft - 1, attempt: attempt)
                    }
                }
            }
        }
    }

    private func logTail(lines: Int = 30) -> String {
        guard let text = try? String(contentsOfFile: logPath, encoding: .utf8), !text.isEmpty else {
            return "No server log at \(logPath)"
        }
        return text.split(separator: "\n", omittingEmptySubsequences: false).suffix(lines).joined(separator: "\n")
    }

    private func showStartupError(title: String, detail: String) {
        func esc(_ s: String) -> String {
            s.replacingOccurrences(of: "&", with: "&amp;")
             .replacingOccurrences(of: "<", with: "&lt;")
             .replacingOccurrences(of: ">", with: "&gt;")
        }
        let html = """
        <!doctype html>
        <html>
        <head><meta charset="utf-8"><style>
          body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
                 background:#0B1728; color:#EAF4F6; font-family:-apple-system,sans-serif; }
          .box { max-width:760px; width:90%; }
          h1 { font-size:18px; color:#fca5a5; margin:0 0 12px; }
          pre { background:#0F1F33; border:1px solid #1E3550; border-radius:8px; padding:12px;
                font-size:12px; white-space:pre-wrap; word-break:break-word; max-height:50vh; overflow:auto; }
          a.btn { display:inline-block; margin-top:14px; padding:8px 16px; border-radius:8px;
                  background:#50D6D6; color:#0B1728; text-decoration:none; font-weight:600; }
          .hint { color:#50D6D6; font-size:12px; opacity:0.85; margin-top:10px; }
        </style></head>
        <body><div class="box">
          <h1>\(esc(title))</h1>
          <pre>\(esc(detail))</pre>
          <a class="btn" href="nextdraft://retry">Retry</a>
          <div class="hint">Full log: \(esc(logPath)) &middot; Cmd+R also retries</div>
        </div></body>
        </html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // Retry button on the error page
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.request.url?.scheme == "nextdraft" {
            decisionHandler(.cancel)
            ensureServerAndLoad()
            return
        }
        decisionHandler(.allow)
    }

    // Studio URL failed to load (server died after startup, etc.): show why instead of a blank/stuck window
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let nsError = error as NSError
        if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return }
        // Policy-cancelled navigations (our nextdraft:// retry, downloads) are not failures.
        if nsError.domain == "WebKitErrorDomain" && (nsError.code == 102 || nsError.code == 101) { return }
        serverReady = false
        showStartupError(
            title: "Couldn't load Nextdraft",
            detail: "\(error.localizedDescription)\n\n--- server log ---\n\(logTail())"
        )
    }

    private func checkServerReady(completion: @escaping (Bool) -> Void) {
        guard let token = sessionToken() else {
            completion(false)
            return
        }
        let challenge = UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
        let key = SymmetricKey(data: Data(token.utf8))
        let proof = HMAC<SHA256>.authenticationCode(for: Data("nextdraft-wrapper-probe:\(challenge)".utf8), using: key)
        let expected = proof.map { String(format: "%02x", $0) }.joined()
        var components = URLComponents(url: studioURL, resolvingAgainstBaseURL: false)!
        components.path = "/api/session/probe"
        components.queryItems = [URLQueryItem(name: "challenge", value: challenge)]
        let probeURL = components.url!
        var req = URLRequest(url: probeURL, cachePolicy: .reloadIgnoringLocalCacheData)
        req.httpShouldHandleCookies = false
        req.timeoutInterval = 1.5
        URLSession.shared.dataTask(with: req) { _, resp, _ in
            guard let response = resp as? HTTPURLResponse, response.statusCode == 200, response.url == probeURL else {
                completion(false)
                return
            }
            completion(response.value(forHTTPHeaderField: "x-nextdraft-wrapper-proof") == expected)
        }.resume()
    }

    // Handle target="_blank" external links -> open in default browser
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    // Handle downloads (e.g. "Download rough cut")
    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if let url = navigationResponse.response.url, url.query?.contains("download=1") == true {
            decisionHandler(.download)
            return
        }
        if !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let downloadsDir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first!
        var dest = downloadsDir.appendingPathComponent(suggestedFilename)
        var counter = 1
        while FileManager.default.fileExists(atPath: dest.path) {
            let base = dest.deletingPathExtension().lastPathComponent
            let ext = dest.pathExtension
            dest = downloadsDir.appendingPathComponent("\(base)-\(counter).\(ext)")
            counter += 1
        }
        completionHandler(dest)
    }

    func downloadDidFinish(_ download: WKDownload) {
        // File saved cleanly to ~/Downloads
    }

    // Support JS alert() / confirm() if ever used
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "Nextdraft"
        alert.informativeText = message
        alert.runModal()
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "Nextdraft"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
