import Foundation
import WebKit

/// Runs the shared calculation engine (`Resources/Engine/engine.html`, built by `npm run build:engine`) in a hidden
/// WKWebView. JavaScriptCore used directly from the app has no JIT on iOS; WKWebView runs in its own process with JIT,
/// and the engine runs in a Web Worker there so Cancel can stop it (spec #013).
///
/// The page loads only local code. Network requests are blocked and the data store is not persistent.
@MainActor
final class EngineHost: NSObject {
    static let shared = EngineHost()

    /// Engine version (first 12 hex digits of the source hash), once loaded.
    private(set) var version: String?
    /// Static data, loaded once (`catalog()`).
    var cachedCatalog: EngineCatalog?

    private var webView: WKWebView?
    private var loading: Task<WKWebView, Error>?
    private var didLoad: CheckedContinuation<Void, Error>?
    /// Bumped when the web process dies, so a call in flight knows to retry.
    private var generation = 0
    private var nextId = 1
    private var progress: [Int: (EngineProgress) -> Void] = [:]

    /// Static data: default params, presets, cities, facade types and materials.
    func defaults() async throws -> JSONValue {
        try await call(["op": .string("defaults")])
    }

    /// A non-job operation of the protocol (`quickstart`, `elevation`, `trace`).
    func request(op: String, input: JSONValue, onProgress: ((EngineProgress) -> Void)? = nil) async throws -> JSONValue {
        try await call(["op": .string(op), "input": input], onProgress: onProgress)
    }

    /// Run a job on a design. Each job runs in its own worker; cancelling the calling task stops only this job.
    func run(
        _ job: EngineJob,
        params: JSONValue,
        seed: Int? = nil,
        onProgress: ((EngineProgress) -> Void)? = nil
    ) async throws -> JSONValue {
        var input: [String: JSONValue] = ["S": params]
        if let seed { input["seed"] = .number(Double(seed)) }
        return try await call(["op": .string("run"), "job": job.json, "input": .object(input)], onProgress: onProgress)
    }

    private func cancel(_ id: Int) {
        webView?.evaluateJavaScript("engine.cancel(\(id))")
    }

    // MARK: - Calls

    private func call(
        _ request: [String: JSONValue],
        onProgress: ((EngineProgress) -> Void)? = nil,
        retried: Bool = false
    ) async throws -> JSONValue {
        let id = nextId
        nextId += 1
        var body = request
        body["id"] = .number(Double(id))
        let json = String(decoding: try JSONEncoder().encode(JSONValue.object(body)), as: UTF8.self)
        let page = try await page()
        let gen = generation
        if let onProgress { progress[id] = onProgress }
        defer { progress[id] = nil }
        do {
            let raw = try await withTaskCancellationHandler {
                try await page.callAsyncJavaScript(
                    "return await engine.call(json)",
                    arguments: ["json": json],
                    contentWorld: .page
                )
            } onCancel: {
                Task { @MainActor in EngineHost.shared.cancel(id) }
            }
            guard let text = raw as? String, let reply = try? JSONDecoder().decode(Reply.self, from: Data(text.utf8))
            else { throw EngineError.badReply }
            switch reply.kind {
            case "result": return reply.value ?? .null
            case _ where reply.message == "cancelled": throw CancellationError()
            default: throw EngineError.failed(reply.message ?? "The calculation failed.")
            }
        } catch let error where gen != generation && !retried {
            // the web process was killed (memory pressure, background); reload once and repeat the call
            _ = error
            return try await call(request, onProgress: onProgress, retried: true)
        }
    }

    private struct Reply: Decodable {
        var kind: String
        var value: JSONValue?
        var message: String?
    }

    // MARK: - Page

    private func page() async throws -> WKWebView {
        if let webView { return webView }
        if let loading { return try await loading.value }
        let task = Task { try await load() }
        loading = task
        defer { loading = nil }
        let view = try await task.value
        webView = view
        return view
    }

    private func load() async throws -> WKWebView {
        guard let url = Bundle.main.url(forResource: "engine", withExtension: "html", subdirectory: "Engine"),
              let html = try? String(contentsOf: url, encoding: .utf8)
        else { throw EngineError.unavailable("engine.html is missing from the app bundle") }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(ProgressRelay(host: self), name: "progress")
        let rules = try await WKContentRuleListStore.default().compileContentRuleList(
            forIdentifier: "envelope-gen-engine-offline",
            // content-blocker regexes have no alternation (|): one rule per scheme
            encodedContentRuleList: #"""
            [{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},
             {"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}},
             {"trigger":{"url-filter":"^ftp://"},"action":{"type":"block"}}]
            """#
        )
        if let rules { config.userContentController.add(rules) }

        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            didLoad = c
            // a secure origin (never fetched) so the page may start a blob: worker
            view.loadHTMLString(html, baseURL: URL(string: "https://engine.envelopegen.invalid/"))
        }
        version = try await view.evaluateJavaScript("engine.version") as? String
        return view
    }

    fileprivate func relay(_ body: Any) {
        guard let m = body as? [String: Any], let id = m["id"] as? Int, let f = m["fraction"] as? Double else { return }
        progress[id]?(EngineProgress(fraction: f, message: m["message"] as? String))
    }
}

extension EngineHost: WKNavigationDelegate {
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        didLoad?.resume()
        didLoad = nil
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        didLoad?.resume(throwing: EngineError.unavailable(error.localizedDescription))
        didLoad = nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        generation += 1
        if self.webView === webView { self.webView = nil }
    }
}

/// Forwards progress messages without WKUserContentController retaining the host.
private final class ProgressRelay: NSObject, WKScriptMessageHandler {
    weak var host: EngineHost?
    init(host: EngineHost) { self.host = host }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        MainActor.assumeIsolated { host?.relay(message.body) }
    }
}
