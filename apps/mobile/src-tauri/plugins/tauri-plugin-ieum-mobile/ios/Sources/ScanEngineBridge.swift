import CIeumScanEngine
import Foundation

/// Initial capture settings forwarded to the iOS book camera screen.
/// Field names match the camelCase JSON contract in `tauri-plugin-ieum-mobile/src/scan.rs`.
struct BookCameraSettingsArgs: Decodable {
    let layout: String?
    let captureMode: String?
    let intervalSec: Int?
    let fingerRemoval: Bool?
    let spreadOrder: String?
    let flash: Bool?
}

/// Arguments for `IeumScanPlugin.launchBookCamera`.
struct LaunchBookCameraArgs: Decodable {
    let draftId: String
    let incomingDir: String
    let settings: BookCameraSettingsArgs?
}

/// Layout hints passed into `ScanEngineBridge` matching `IEUM_SCAN_LAYOUT_HINT_*`.
public enum ScanEngineLayoutHint: UInt32 {
    case auto = 0
    case single = 1
    case spread = 2
}

/// Direct C ABI bridge from iOS native camera code into the single on-device Rust
/// `scan-engine` static library (`libieumoffice_mobile_lib.a`).
///
/// Memory ownership:
/// - Input `Data` / `String` buffers are borrowed only for the duration of each call.
/// - Every `IeumScanBuffer` returned by Rust is copied into a Swift `String` and
///   released immediately via `ieum_scan_free_buffer` inside `consumeBuffer`.
public enum ScanEngineBridge {
    private static let emptyBufferError = "{\"ok\":false,\"error\":\"empty FFI response\"}"

    private static func consumeBuffer(_ buf: IeumScanBuffer) -> String {
        defer { ieum_scan_free_buffer(buf) }
        guard let ptr = buf.ptr, buf.len > 0 else {
            return emptyBufferError
        }
        let data = Data(bytes: ptr, count: buf.len)
        return String(data: data, encoding: .utf8) ?? emptyBufferError
    }

    public static func engineVersion() -> UInt32 {
        return ieum_scan_engine_version()
    }

    public static func detectLivePreviewRgb(
        rgb: Data,
        width: UInt32,
        height: UInt32,
        layoutHint: ScanEngineLayoutHint = .auto,
        prevStateJson: String? = nil
    ) -> String {
        let prevData = prevStateJson?.data(using: .utf8)
        return rgb.withUnsafeBytes { rgbRaw in
            let rgbPtr = rgbRaw.bindMemory(to: UInt8.self).baseAddress
            if let prevData, !prevData.isEmpty {
                return prevData.withUnsafeBytes { prevRaw in
                    let prevPtr = prevRaw.bindMemory(to: UInt8.self).baseAddress
                    let buf = ieum_scan_detect_live_preview_rgb(
                        rgbPtr,
                        rgb.count,
                        width,
                        height,
                        layoutHint.rawValue,
                        prevPtr,
                        prevData.count
                    )
                    return consumeBuffer(buf)
                }
            }
            let buf = ieum_scan_detect_live_preview_rgb(
                rgbPtr,
                rgb.count,
                width,
                height,
                layoutHint.rawValue,
                nil,
                0
            )
            return consumeBuffer(buf)
        }
    }

    public static func detectLivePreviewEncoded(
        imageBytes: Data,
        layoutHint: ScanEngineLayoutHint = .auto,
        prevStateJson: String? = nil
    ) -> String {
        let prevData = prevStateJson?.data(using: .utf8)
        return imageBytes.withUnsafeBytes { imgRaw in
            let imgPtr = imgRaw.bindMemory(to: UInt8.self).baseAddress
            if let prevData, !prevData.isEmpty {
                return prevData.withUnsafeBytes { prevRaw in
                    let prevPtr = prevRaw.bindMemory(to: UInt8.self).baseAddress
                    let buf = ieum_scan_detect_live_preview_encoded(
                        imgPtr,
                        imageBytes.count,
                        layoutHint.rawValue,
                        prevPtr,
                        prevData.count
                    )
                    return consumeBuffer(buf)
                }
            }
            let buf = ieum_scan_detect_live_preview_encoded(
                imgPtr,
                imageBytes.count,
                layoutHint.rawValue,
                nil,
                0
            )
            return consumeBuffer(buf)
        }
    }

    public static func classifyPageLayoutRgb(
        rgb: Data,
        width: UInt32,
        height: UInt32
    ) -> String {
        return rgb.withUnsafeBytes { rgbRaw in
            let rgbPtr = rgbRaw.bindMemory(to: UInt8.self).baseAddress
            let buf = ieum_scan_classify_page_layout_rgb(rgbPtr, rgb.count, width, height)
            return consumeBuffer(buf)
        }
    }

    public static func classifyPageLayoutEncoded(imageBytes: Data) -> String {
        return imageBytes.withUnsafeBytes { imgRaw in
            let imgPtr = imgRaw.bindMemory(to: UInt8.self).baseAddress
            let buf = ieum_scan_classify_page_layout_encoded(imgPtr, imageBytes.count)
            return consumeBuffer(buf)
        }
    }

    public static func pageFingerprintRgb(
        rgb: Data,
        width: UInt32,
        height: UInt32
    ) -> String {
        return rgb.withUnsafeBytes { rgbRaw in
            let rgbPtr = rgbRaw.bindMemory(to: UInt8.self).baseAddress
            let buf = ieum_scan_page_fingerprint_rgb(rgbPtr, rgb.count, width, height)
            return consumeBuffer(buf)
        }
    }

    public static func pageFingerprintEncoded(imageBytes: Data) -> String {
        return imageBytes.withUnsafeBytes { imgRaw in
            let imgPtr = imgRaw.bindMemory(to: UInt8.self).baseAddress
            let buf = ieum_scan_page_fingerprint_encoded(imgPtr, imageBytes.count)
            return consumeBuffer(buf)
        }
    }

    public static func comparePageFingerprints(aJson: String, bJson: String) -> String {
        let aData = Data(aJson.utf8)
        let bData = Data(bJson.utf8)
        return aData.withUnsafeBytes { aRaw in
            bData.withUnsafeBytes { bRaw in
                let aPtr = aRaw.bindMemory(to: UInt8.self).baseAddress
                let bPtr = bRaw.bindMemory(to: UInt8.self).baseAddress
                let buf = ieum_scan_compare_page_fingerprints(aPtr, aData.count, bPtr, bData.count)
                return consumeBuffer(buf)
            }
        }
    }

    public static func checkPossibleDuplicate(imageA: Data, imageB: Data) -> String {
        return imageA.withUnsafeBytes { aRaw in
            imageB.withUnsafeBytes { bRaw in
                let aPtr = aRaw.bindMemory(to: UInt8.self).baseAddress
                let bPtr = bRaw.bindMemory(to: UInt8.self).baseAddress
                let buf = ieum_scan_check_possible_duplicate(aPtr, imageA.count, bPtr, imageB.count)
                return consumeBuffer(buf)
            }
        }
    }
}
