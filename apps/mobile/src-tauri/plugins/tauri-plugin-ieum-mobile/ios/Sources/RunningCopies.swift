import Foundation

/// Why a copy into the app ended before its end. The text is what the Rust side is told.
enum CopyEnd: String, Error {
    case noRoom = "NO_ROOM: the copy would leave too little space"
    case stopped = "STOPPED: the copy was stopped"
}

/// The copies that run, by the path they go to, so that one can be stopped from another thread.
final class RunningCopies {
    private let lock = NSLock()
    private var running: [String: Int] = [:]
    private var stopped: Set<String> = []

    func begin(_ path: String) {
        lock.lock()
        defer { lock.unlock() }
        running[path, default: 0] += 1
    }

    func end(_ path: String) {
        lock.lock()
        defer { lock.unlock() }
        let left = (running[path] ?? 1) - 1
        running[path] = left > 0 ? left : nil
        if left <= 0 { stopped.remove(path) }
    }

    /// Nothing is remembered for a path no copy goes to: the next one there is another.
    func stop(_ path: String) {
        lock.lock()
        defer { lock.unlock() }
        if running[path] != nil { stopped.insert(path) }
    }

    func isStopped(_ path: String?) -> Bool {
        guard let path else { return false }
        lock.lock()
        defer { lock.unlock() }
        return stopped.contains(path)
    }
}
