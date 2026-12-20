import Foundation

/// Fetches the models that are missing. What has come stays in `<file>.part` and is gone on with,
/// after a break of the network, after the app was in the background, as well as days later.
/// Everything here runs on `hands`.
final class ModelFetch: NSObject, URLSessionDataDelegate {
    private struct Model {
        let url: URL
        let part: URL
        let file: String
        let bytes: Int64
    }

    private(set) var bytes: Int64 = 0
    private(set) var have: Int64 = 0
    /// `wifi` or `network` while there is none.
    private(set) var waiting: String?

    private let hands: DispatchQueue
    private let wifiOnly: Bool
    private let changed: () -> Void
    private let ended: (String?) -> Void

    private var session: URLSession?
    private var model: Model?
    private var file: FileHandle?
    /// Of the model that is coming: what is in its file.
    private var at: Int64 = 0
    private var told: Int64 = 0
    private var lastCame = Date()
    private var refused = 0
    private var over = false

    private static let giveUp: TimeInterval = 10 * 60
    private static let pause: TimeInterval = 3
    /// Told anew after this many bytes.
    private static let tell: Int64 = 2_000_000
    /// Space that stays free beside the models.
    private static let room: Int64 = 200_000_000

    /// `ended` gets nil when everything is there, or `stopped`, `no-wifi`, `no-network`, `disk` or
    /// `damaged`.
    init(
        wifiOnly: Bool, hands: DispatchQueue, changed: @escaping () -> Void,
        ended: @escaping (String?) -> Void
    ) {
        self.wifiOnly = wifiOnly
        self.hands = hands
        self.changed = changed
        self.ended = ended
    }

    func start() {
        let how = URLSessionConfiguration.ephemeral
        how.allowsExpensiveNetworkAccess = !wifiOnly
        how.allowsConstrainedNetworkAccess = !wifiOnly
        how.waitsForConnectivity = true
        how.timeoutIntervalForResource = Self.giveUp * 6
        how.timeoutIntervalForRequest = 30
        how.httpAdditionalHeaders = ["Accept-Encoding": "identity"]
        let queue = OperationQueue()
        queue.underlyingQueue = hands
        queue.maxConcurrentOperationCount = 1
        session = URLSession(configuration: how, delegate: self, delegateQueue: queue)
        next()
    }

    func stop() { end("stopped") }

    private func end(_ why: String?) {
        guard !over else { return }
        over = true
        close()
        // It holds on to this object until then.
        session?.invalidateAndCancel()
        ended(why)
    }

    private func close() {
        try? file?.close()
        file = nil
    }

    private func next() {
        guard !over else { return }
        let models = HearCore.now()["models"] as? Json ?? [:]
        bytes = number(models["bytes"])
        have = number(models["have"])
        changed()
        guard let first = (models["missing"] as? [Json])?.first else { return end(nil) }
        guard let url = (first["url"] as? String).flatMap(URL.init(string:)),
            let part = first["part"] as? String, let name = first["file"] as? String
        else { return end("damaged") }
        let model = Model(
            url: url, part: URL(fileURLWithPath: part), file: name, bytes: number(first["bytes"]))
        self.model = model
        at = number(first["have"])
        told = at
        if at >= model.bytes { return check(model) }
        let space = try? model.part.deletingLastPathComponent()
            .resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity
        if let space, Int64(space) < bytes - have + Self.room { return end("disk") }
        var request = URLRequest(url: url)
        if at > 0 { request.setValue("bytes=\(at)-", forHTTPHeaderField: "Range") }
        session?.dataTask(with: request).resume()
    }

    private func number(_ value: Any?) -> Int64 { (value as? NSNumber)?.int64Value ?? 0 }

    private func check(_ model: Model) {
        if !HearCore.accept(model.file) {
            refused += 1
            if refused == 2 { return end("damaged") }
        }
        next()
    }

    private func wait(for what: String) {
        guard waiting != what else { return }
        waiting = what
        changed()
    }

    // MARK: - URLSessionDataDelegate

    func urlSession(_ session: URLSession, taskIsWaitingForConnectivity task: URLSessionTask) {
        wait(for: wifiOnly ? "wifi" : "network")
        // The system waits longer than anybody looks at a screen.
        hands.asyncAfter(deadline: .now() + Self.giveUp) { [weak self] in
            guard let self, self.waiting != nil, task.state == .running else { return }
            self.end(self.wifiOnly ? "no-wifi" : "no-network")
        }
    }

    func urlSession(
        _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard !over, let model, let answer = response as? HTTPURLResponse else {
            return completionHandler(.cancel)
        }
        let range = answer.value(forHTTPHeaderField: "Content-Range") ?? ""
        let goesOn = answer.statusCode == 206 && range.hasPrefix("bytes \(at)-")
        guard goesOn || answer.statusCode == 200 else { return completionHandler(.cancel) }
        do {
            if !goesOn {
                have -= at
                at = 0
                told = 0
                try Data().write(to: model.part)
            }
            let file = try FileHandle(forWritingTo: model.part)
            try file.seekToEnd()
            self.file = file
        } catch {
            end("disk")
            return completionHandler(.cancel)
        }
        if waiting != nil {
            waiting = nil
            changed()
        }
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard !over, let file else { return }
        do {
            try file.write(contentsOf: data)
        } catch {
            return end("disk")
        }
        at += Int64(data.count)
        have += Int64(data.count)
        lastCame = Date()
        guard at - told >= Self.tell else { return }
        told = at
        changed()
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?
    ) {
        guard !over, let model else { return }
        close()
        if at >= model.bytes { return check(model) }
        // It broke off, or the server did not give it. What came is in the file.
        wait(for: "network")
        if Date().timeIntervalSince(lastCame) > Self.giveUp { return end("no-network") }
        hands.asyncAfter(deadline: .now() + Self.pause) { [weak self] in self?.next() }
    }
}
