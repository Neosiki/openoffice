import Foundation
#if os(Linux)
func autoreleasepool<T>(invoking body: () throws -> T) rethrows -> T { try body() }
#endif
let c = RunningCopies()
c.stop("a"); c.begin("a"); print("a stop just before it begins is kept:", c.isStopped("a"))
c.end("a"); c.begin("a"); print("the next one there is another:", !c.isStopped("a"))
c.stop("a"); print("stopped:", c.isStopped("a"), "others not:", !c.isStopped("b"), !c.isStopped(nil)); c.end("a")
c.stop("old", at: Date() - 31); c.begin("old"); print("one asked for long before is forgotten:", !c.isStopped("old"))
final class P { let copies = RunningCopies()
  static var free: Int64 = .max
  static func freeSpace(at: URL) -> Int64 { free }
LOOP
}
let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
let from = dir.appendingPathComponent("from"), to = dir.appendingPathComponent("to")
let bytes = Data((0..<5_300_000).map { UInt8(truncatingIfNeeded: $0 &* 31 >> 3) })
try bytes.write(to: from)
let p = P()
print("whole:", try p.streamCoordinatedFile(from: from, to: to, maxBytes: nil), try Data(contentsOf: to) == bytes)
print("part:", try p.streamCoordinatedFile(from: from, to: to, maxBytes: 70_000), try Data(contentsOf: to) == bytes.prefix(70_000))
print("none:", try p.streamCoordinatedFile(from: from, to: to, maxBytes: 0))
final class ShortReads: P { }
P.free = 10
print("room:", try p.streamCoordinatedFile(from: from, to: to, maxBytes: nil, keepFree: 10))
do { _ = try p.streamCoordinatedFile(from: from, to: to, maxBytes: nil, keepFree: 11); print("WRONG") } catch let e as CopyEnd { print(e.rawValue) }
var asked = 0
final class Q { let copies = RunningCopies()
  static var asked = 0
  static func freeSpace(at: URL) -> Int64 { asked += 1; return .max }
LOOP2
}
_ = try Q().streamCoordinatedFile(from: from, to: to, maxBytes: nil, keepFree: 1)
print("looked at the space every MB:", Q.asked, "for", bytes.count / (1024 * 1024) + 1)
p.copies.stop("x")
do { _ = try p.streamCoordinatedFile(from: from, to: to, maxBytes: nil, copy: "x"); print("WRONG") } catch let e as CopyEnd { print(e.rawValue) }
