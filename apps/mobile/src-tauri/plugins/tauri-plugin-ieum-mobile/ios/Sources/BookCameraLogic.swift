import CoreGraphics
import CoreVideo
import Darwin
import Foundation

internal struct BookCameraNormalizedPoint {
    let x: CGFloat
    let y: CGFloat
}

internal struct BookCameraNormalizedQuad {
    let topLeft: BookCameraNormalizedPoint
    let topRight: BookCameraNormalizedPoint
    let bottomRight: BookCameraNormalizedPoint
    let bottomLeft: BookCameraNormalizedPoint
}

internal struct BookCameraNormalizedSpine {
    let topX: Double
    let bottomX: Double
}

internal struct BookCameraLivePreviewResult {
    let pages: [BookCameraNormalizedQuad]
    let spine: BookCameraNormalizedSpine?
    let detectedLayout: String
    let confidence: Double
    let stability: Double
    let sceneChange: Double
    let guidance: String
    let frameStateJson: String?
}

internal struct BookCameraLayoutClassificationResult {
    let layout: String
    let spine: BookCameraNormalizedSpine?
}

internal struct BookCameraCaptureSlot {
    let index: Int
    let tempJpeg: URL
    let finalJpeg: URL
    let tempMeta: URL
    let finalMeta: URL
}

internal struct BookCameraRgbFrame {
    let data: Data
    let width: Int
    let height: Int
}

/// JSON envelope parsers for `ScanEngineBridge` responses.
internal enum BookCameraEngineJson {
    private static func parseDouble(_ value: Any?) -> Double? {
        guard let num = value as? NSNumber else { return nil }
        let d = num.doubleValue
        return d.isFinite ? d : nil
    }

    private static func parsePoint(_ raw: Any?) -> BookCameraNormalizedPoint? {
        guard let dict = raw as? [String: Any],
              let x = parseDouble(dict["x"]),
              let y = parseDouble(dict["y"])
        else {
            return nil
        }
        return BookCameraNormalizedPoint(
            x: CGFloat(max(0.0, min(1.0, x))),
            y: CGFloat(max(0.0, min(1.0, y)))
        )
    }

    private static func parseQuad(_ raw: Any?) -> BookCameraNormalizedQuad? {
        guard let dict = raw as? [String: Any],
              let tl = parsePoint(dict["topLeft"]),
              let tr = parsePoint(dict["topRight"]),
              let br = parsePoint(dict["bottomRight"]),
              let bl = parsePoint(dict["bottomLeft"])
        else {
            return nil
        }
        return BookCameraNormalizedQuad(topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl)
    }

    private static func parseSpine(_ raw: Any?) -> BookCameraNormalizedSpine? {
        guard let dict = raw as? [String: Any],
              let topX = parseDouble(dict["topX"]),
              let bottomX = parseDouble(dict["bottomX"])
        else {
            return nil
        }
        guard topX > 0.0, topX < 1.0, bottomX > 0.0, bottomX < 1.0 else {
            return nil
        }
        return BookCameraNormalizedSpine(topX: topX, bottomX: bottomX)
    }

    private static func encodeJsonObject(_ obj: Any?) -> String? {
        guard let obj, JSONSerialization.isValidJSONObject(obj),
              let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
              let str = String(data: data, encoding: .utf8)
        else {
            return nil
        }
        return str
    }

    private static func parseEnvelopeData(_ envelopeJson: String) -> [String: Any]? {
        guard let data = envelopeJson.data(using: .utf8),
              let env = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let ok = (env["ok"] as? NSNumber)?.boolValue, ok,
              let payload = env["data"] as? [String: Any]
        else {
            return nil
        }
        return payload
    }

    static func parseLivePreview(_ envelopeJson: String) -> BookCameraLivePreviewResult? {
        guard let data = parseEnvelopeData(envelopeJson) else { return nil }
        var pages: [BookCameraNormalizedQuad] = []
        if let pagesArr = data["pages"] as? [Any] {
            pages.reserveCapacity(min(pagesArr.count, 2))
            for item in pagesArr {
                if let quad = parseQuad(item) {
                    pages.append(quad)
                }
            }
        }
        let spine = parseSpine(data["spine"])
        let rawLayout = data["detectedLayout"] as? String
        let detectedLayout = rawLayout == BookCameraSettingsState.layoutSingle
            ? BookCameraSettingsState.layoutSingle
            : BookCameraSettingsState.layoutSpread
        let confidence = parseDouble(data["confidence"]) ?? 0.0
        let stability = parseDouble(data["stability"]) ?? 0.0
        let sceneChange = parseDouble(data["sceneChange"]) ?? 0.0
        let guidance = (data["guidance"] as? String) ?? "no-page"
        let frameStateJson = encodeJsonObject(data["frameState"])
        return BookCameraLivePreviewResult(
            pages: pages,
            spine: spine,
            detectedLayout: detectedLayout,
            confidence: confidence,
            stability: stability,
            sceneChange: sceneChange,
            guidance: guidance,
            frameStateJson: frameStateJson
        )
    }

    static func parseClassifyLayout(_ envelopeJson: String) -> BookCameraLayoutClassificationResult? {
        guard let data = parseEnvelopeData(envelopeJson) else { return nil }
        let rawLayout = data["layout"] as? String
        let layout: String
        switch rawLayout {
        case BookCameraSettingsState.layoutSingle:
            layout = BookCameraSettingsState.layoutSingle
        case BookCameraSettingsState.layoutSpread:
            layout = BookCameraSettingsState.layoutSpread
        default:
            return nil
        }
        return BookCameraLayoutClassificationResult(
            layout: layout,
            spine: parseSpine(data["spine"])
        )
    }

    static func parseFingerprintDataJson(_ envelopeJson: String) -> String? {
        guard let data = parseEnvelopeData(envelopeJson) else { return nil }
        return encodeJsonObject(data)
    }

    static func parseIsPossibleDuplicate(_ envelopeJson: String) -> Bool {
        guard let data = parseEnvelopeData(envelopeJson),
              let flag = (data["isPossibleDuplicate"] as? NSNumber)?.boolValue
        else {
            return false
        }
        return flag
    }
}

/// State machine for page-turn auto-capture (spec section 5.3).
///
/// - First capture fires as soon as page boundaries are detected and held steady.
/// - Subsequent captures wait for a noticeable scene change (turning the page)
///   followed by renewed boundary detection and stability.
internal final class BookCameraPageTurnTrigger {
    private enum State {
        case awaitingFirstStable
        case waitingForTurn
        case turnDetected
    }

    private static let requiredStableFrames = 3
    private static let minStability = 0.78
    private static let turnSceneChangeThreshold = 0.12
    private static let captureCooldownMs: Int64 = 1200

    private let lock = NSLock()
    private var state: State = .awaitingFirstStable
    private var stableFrames: Int = 0
    private var cooldownUntilMs: Int64 = 0

    var isWaitingForTurn: Bool {
        lock.lock()
        defer { lock.unlock() }
        return state == .waitingForTurn
    }

    func reset() {
        lock.lock()
        state = .awaitingFirstStable
        stableFrames = 0
        cooldownUntilMs = 0
        lock.unlock()
    }

    func onManualCapture(nowMs: Int64) {
        lock.lock()
        state = .waitingForTurn
        stableFrames = 0
        cooldownUntilMs = nowMs + Self.captureCooldownMs
        lock.unlock()
    }

    func onFrame(result: BookCameraLivePreviewResult, nowMs: Int64) -> Bool {
        lock.lock()
        defer { lock.unlock() }

        if nowMs < cooldownUntilMs {
            stableFrames = 0
            return false
        }

        let hasPage = !result.pages.isEmpty
        let isSteady = hasPage && result.guidance == "ready" && result.stability >= Self.minStability

        switch state {
        case .awaitingFirstStable:
            if isSteady {
                stableFrames += 1
                if stableFrames >= Self.requiredStableFrames {
                    state = .waitingForTurn
                    stableFrames = 0
                    cooldownUntilMs = nowMs + Self.captureCooldownMs
                    return true
                }
            } else {
                stableFrames = 0
            }

        case .waitingForTurn:
            if !hasPage || result.sceneChange >= Self.turnSceneChangeThreshold {
                state = .turnDetected
                stableFrames = 0
            }

        case .turnDetected:
            if isSteady {
                stableFrames += 1
                if stableFrames >= Self.requiredStableFrames {
                    state = .waitingForTurn
                    stableFrames = 0
                    cooldownUntilMs = nowMs + Self.captureCooldownMs
                    return true
                }
            } else {
                stableFrames = 0
            }
        }
        return false
    }
}

/// Checks remaining disk space before each capture (spec sections 5.3, 11, 14).
internal enum BookCameraStorageGuard {
    // Tunable minimum free space headroom to safely store a full-resolution JPEG + metadata.
    static let minFreeBytesForCapture: Int64 = 40 * 1024 * 1024

    static func availableBytes(for targetDir: URL) -> Int64 {
        let fm = FileManager.default
        var current = targetDir.standardizedFileURL
        while !fm.fileExists(atPath: current.path) {
            let parent = current.deletingLastPathComponent()
            if parent.path == current.path {
                break
            }
            current = parent
        }
        guard fm.fileExists(atPath: current.path) else {
            return 0
        }
        do {
            let values = try current.resourceValues(forKeys: [
                .volumeAvailableCapacityForImportantUsageKey,
                .volumeAvailableCapacityKey,
            ])
            if let important = values.volumeAvailableCapacityForImportantUsage, important >= 0 {
                return important
            }
            if let fallback = values.volumeAvailableCapacity, fallback >= 0 {
                return Int64(fallback)
            }
            return Int64.max
        } catch {
            return Int64.max
        }
    }

    static func hasEnoughStorage(for targetDir: URL) -> Bool {
        return availableBytes(for: targetDir) >= minFreeBytesForCapture
    }
}

/// Serializes sidecar metadata matching `draft_store.rs`'s `IncomingSidecarMeta` (`<stem>.meta.json`).
internal enum BookCameraMetadataBuilder {
    static let settingsFormatVersion = 1

    static func buildSidecarJson(
        resolvedLayout: String,
        split: BookCameraNormalizedSpine?,
        fingerRemoval: Bool,
        spreadOrder: String,
        possibleDuplicate: Bool
    ) -> String? {
        let layout = resolvedLayout == BookCameraSettingsState.layoutSingle
            ? BookCameraSettingsState.layoutSingle
            : BookCameraSettingsState.layoutSpread
        let order = BookCameraSettingsState.normalizeSpreadOrder(spreadOrder)

        let splitValue: Any
        if layout == BookCameraSettingsState.layoutSpread,
           let split,
           split.topX.isFinite,
           split.bottomX.isFinite,
           split.topX > 0.0,
           split.topX < 1.0,
           split.bottomX > 0.0,
           split.bottomX < 1.0
        {
            splitValue = [
                "topX": split.topX,
                "bottomX": split.bottomX,
            ]
        } else {
            splitValue = NSNull()
        }

        let settingsObj: [String: Any] = [
            "formatVersion": settingsFormatVersion,
            "kind": "book",
            "layout": layout,
            "split": splitValue,
            "finger": fingerRemoval,
            "order": order,
        ]
        let root: [String: Any] = [
            "origin": "book-camera",
            "settings": settingsObj,
            "possibleDuplicate": possibleDuplicate,
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: root, options: []),
              let str = String(data: data, encoding: .utf8)
        else {
            return nil
        }
        return str
    }
}

/// Writes each captured original and its `.meta.json` sidecar atomically into `incoming/`.
///
/// Crash safety (spec section 11):
/// 1. Full-resolution JPEG bytes are written and fsynced into `.shot-NNNN.jpg.tmp` (ignored and
///    swept by `ingest_incoming` if the process terminates mid-write).
/// 2. Sidecar metadata is written and fsynced into `.shot-NNNN.meta.json.tmp` and renamed to
///    `shot-NNNN.meta.json` first (orphaned sidecars without a paired image are cleaned by Rust).
/// 3. `.shot-NNNN.jpg.tmp` is renamed to `shot-NNNN.jpg` last, making the capture atomically visible.
internal final class BookCameraAtomicCaptureWriter {
    private static let shotRegex = try? NSRegularExpression(
        pattern: "^shot-(\\d+)\\.(jpg|jpeg|png)$",
        options: [.caseInsensitive]
    )

    private let incomingDir: URL
    private let lock = NSLock()
    private var nextIndex: Int

    init(incomingDir: URL) {
        self.incomingDir = incomingDir
        self.nextIndex = Self.scanStartingIndex(in: incomingDir)
    }

    func allocateSlot() -> BookCameraCaptureSlot {
        lock.lock()
        ensureIncomingDir()
        let index = nextIndex
        nextIndex += 1
        lock.unlock()

        let stem = String(format: "shot-%04d", index)
        return BookCameraCaptureSlot(
            index: index,
            tempJpeg: incomingDir.appendingPathComponent(".\(stem).jpg.tmp"),
            finalJpeg: incomingDir.appendingPathComponent("\(stem).jpg"),
            tempMeta: incomingDir.appendingPathComponent(".\(stem).meta.json.tmp"),
            finalMeta: incomingDir.appendingPathComponent("\(stem).meta.json")
        )
    }

    func writeTempJpeg(_ data: Data, to slot: BookCameraCaptureSlot) -> Bool {
        return Self.writeAndFsync(data: data, to: slot.tempJpeg)
    }

    func commit(slot: BookCameraCaptureSlot, sidecarMetaJson: String) -> Bool {
        guard let metaData = sidecarMetaJson.data(using: .utf8) else {
            cleanupTemp(slot)
            return false
        }
        guard Self.writeAndFsync(data: metaData, to: slot.tempMeta) else {
            cleanupTemp(slot)
            return false
        }
        guard Self.renameOrCopy(from: slot.tempMeta, to: slot.finalMeta) else {
            cleanupTemp(slot)
            return false
        }
        guard Self.renameOrCopy(from: slot.tempJpeg, to: slot.finalJpeg) else {
            try? FileManager.default.removeItem(at: slot.finalMeta)
            cleanupTemp(slot)
            return false
        }
        return true
    }

    func cleanupTemp(_ slot: BookCameraCaptureSlot) {
        try? FileManager.default.removeItem(at: slot.tempJpeg)
        try? FileManager.default.removeItem(at: slot.tempMeta)
    }

    private func ensureIncomingDir() {
        let fm = FileManager.default
        if !fm.fileExists(atPath: incomingDir.path) {
            try? fm.createDirectory(at: incomingDir, withIntermediateDirectories: true)
            var dirUrl = incomingDir
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? dirUrl.setResourceValues(values)
        }
    }

    private static func writeAndFsync(data: Data, to url: URL) -> Bool {
        let fm = FileManager.default
        if fm.fileExists(atPath: url.path) {
            try? fm.removeItem(at: url)
        }
        guard fm.createFile(atPath: url.path, contents: nil, attributes: nil) else {
            return false
        }
        do {
            let handle = try FileHandle(forWritingTo: url)
            defer { try? handle.close() }
            try handle.write(contentsOf: data)
            try handle.synchronize()
            return true
        } catch {
            try? fm.removeItem(at: url)
            return false
        }
    }

    private static func renameOrCopy(from src: URL, to dest: URL) -> Bool {
        if Darwin.rename(src.path, dest.path) == 0 {
            return true
        }
        let fm = FileManager.default
        do {
            if fm.fileExists(atPath: dest.path) {
                try fm.removeItem(at: dest)
            }
            try fm.moveItem(at: src, to: dest)
            return true
        } catch {
            try? fm.removeItem(at: dest)
            return false
        }
    }

    private static func scanStartingIndex(in dir: URL) -> Int {
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: dir.path),
              let regex = shotRegex
        else {
            return 1
        }
        var highest = 0
        for name in names {
            let ns = name as NSString
            let range = NSRange(location: 0, length: ns.length)
            guard let match = regex.firstMatch(in: name, options: [], range: range),
                  match.numberOfRanges >= 2
            else {
                continue
            }
            let digits = ns.substring(with: match.range(at: 1))
            if let n = Int(digits), n > highest {
                highest = n
            }
        }
        return highest + 1
    }
}

/// Converts a 32-bit BGRA `CVPixelBuffer` from `AVCaptureVideoDataOutput` into a downscaled
/// upright packed 8-bit RGB buffer for `ScanEngineBridge.detectLivePreviewRgb`.
internal enum BookCameraPixelBufferConverter {
    private static let maxPreviewLongSide = 320

    static func toRgbFrame(pixelBuffer: CVPixelBuffer) -> BookCameraRgbFrame? {
        guard CVPixelBufferGetPixelFormatType(pixelBuffer) == kCVPixelFormatType_32BGRA else {
            return nil
        }
        let srcW = CVPixelBufferGetWidth(pixelBuffer)
        let srcH = CVPixelBufferGetHeight(pixelBuffer)
        guard srcW > 0, srcH > 0 else { return nil }

        let longest = max(srcW, srcH)
        let scale: Double = longest > maxPreviewLongSide
            ? Double(maxPreviewLongSide) / Double(longest)
            : 1.0
        let sampledW = max(16, Int((Double(srcW) * scale).rounded()))
        let sampledH = max(16, Int((Double(srcH) * scale).rounded()))

        let lockStatus = CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
        guard lockStatus == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }

        guard let baseAddress = CVPixelBufferGetBaseAddress(pixelBuffer) else {
            return nil
        }
        let bytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer)
        let srcPtr = baseAddress.assumingMemoryBound(to: UInt8.self)

        var outData = Data(count: sampledW * sampledH * 3)
        let xStep = Double(srcW) / Double(sampledW)
        let yStep = Double(srcH) / Double(sampledH)

        outData.withUnsafeMutableBytes { rawOut in
            guard let dstPtr = rawOut.bindMemory(to: UInt8.self).baseAddress else { return }
            var dstIdx = 0
            for sy in 0..<sampledH {
                let srcY = min(srcH - 1, Int(Double(sy) * yStep))
                let rowOffset = srcY * bytesPerRow
                for sx in 0..<sampledW {
                    let srcX = min(srcW - 1, Int(Double(sx) * xStep))
                    let pxOffset = rowOffset + srcX * 4
                    // kCVPixelFormatType_32BGRA memory order: B, G, R, A.
                    dstPtr[dstIdx] = srcPtr[pxOffset + 2]
                    dstPtr[dstIdx + 1] = srcPtr[pxOffset + 1]
                    dstPtr[dstIdx + 2] = srcPtr[pxOffset]
                    dstIdx += 3
                }
            }
        }
        return BookCameraRgbFrame(data: outData, width: sampledW, height: sampledH)
    }
}
