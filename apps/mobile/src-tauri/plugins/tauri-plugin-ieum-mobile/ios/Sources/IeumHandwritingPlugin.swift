import CoreGraphics
import Foundation
import Tauri
import Vision

private struct InkStrokeArgs: Decodable {
    let x: [Double]
    let y: [Double]
}

private struct InkAreaArgs: Decodable {
    let height: Double
}

private struct InkLineArgs: Decodable {
    let tag: String
    let strokes: [InkStrokeArgs]
    let area: InkAreaArgs?
}

/// Handwriting to text (`src/handwriting.rs`) with Vision, which reads a picture of the strokes on the
/// phone. It has its languages with it, and no use for the times of the strokes or the text before.
public final class IeumHandwritingPlugin: Plugin {
    private let work = DispatchQueue(label: "com.ieumoffice.mobile.handwriting", qos: .userInitiated)

    private static func question() -> VNRecognizeTextRequest {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        return request
    }

    @objc public func state(_ invoke: Invoke) {
        work.async {
            let tags = (try? Self.question().supportedRecognitionLanguages()) ?? []
            invoke.resolve(
                ["engine": "vision", "ready": tags, "downloading": [String]()] as JsonObject)
        }
    }

    @objc public func download(_ invoke: Invoke) {
        invoke.resolve()
    }

    @objc public func remove(_ invoke: Invoke) {
        invoke.resolve()
    }

    @objc public func recognize(_ invoke: Invoke) throws {
        let line = try invoke.parseArgs(InkLineArgs.self)
        work.async {
            let request = Self.question()
            let known = (try? request.supportedRecognitionLanguages()) ?? []
            guard known.contains(line.tag) else {
                invoke.reject("NOT_AVAILABLE: Vision does not read \(line.tag)")
                return
            }
            // Latin letters stand between those of every language.
            request.recognitionLanguages = line.tag == "en-US" ? [line.tag] : [line.tag, "en-US"]
            guard let picture = Self.picture(line) else {
                invoke.reject("FAILED: the strokes could not be drawn")
                return
            }
            do {
                try VNImageRequestHandler(cgImage: picture, options: [:]).perform([request])
                let parts = request.results ?? []
                invoke.resolve(["candidates": Self.candidates(parts, line.tag)] as JsonObject)
            } catch {
                invoke.reject("FAILED: \(error.localizedDescription)")
            }
        }
    }

    /// Vision may take a wide gap for the end of a line. The parts are put together again as the
    /// language is written, and then there is only one reading.
    private static func candidates(
        _ parts: [VNRecognizedTextObservation], _ tag: String
    ) -> [[String: Any]] {
        if parts.count == 1 {
            return parts[0].topCandidates(5).map { ["text": $0.string, "score": Double($0.confidence)] }
        }
        let leftwards = tag.hasPrefix("ar") || tag.hasPrefix("he")
        let best = parts
            .sorted {
                leftwards
                    ? $0.boundingBox.maxX > $1.boundingBox.maxX
                    : $0.boundingBox.minX < $1.boundingBox.minX
            }
            .compactMap { $0.topCandidates(1).first }
        guard let score = best.map(\.confidence).min() else { return [] }
        return [["text": best.map(\.string).joined(separator: " "), "score": Double(score)]]
    }

    /// Black on white, with the line about 100 pixels high and some air around it.
    private static func picture(_ line: InkLineArgs) -> CGImage? {
        let xs = line.strokes.flatMap(\.x)
        let ys = line.strokes.flatMap(\.y)
        guard let left = xs.min(), let right = xs.max(), let top = ys.min(), let bottom = ys.max()
        else { return nil }
        let longest = max(right - left, bottom - top)
        let row = line.area?.height ?? (bottom - top)
        // A single dot has no size to go by.
        var scale = longest > 0 ? 4000 / longest : 1
        if row > 0 { scale = min(scale, 100 / row) }

        let margin = 40.0
        let width = Int((right - left) * scale + 2 * margin)
        let height = Int((bottom - top) * scale + 2 * margin)
        guard let paper = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
        else { return nil }
        paper.setFillColor(gray: 1, alpha: 1)
        paper.fill(CGRect(x: 0, y: 0, width: width, height: height))
        // The strokes count downwards, and the paper upwards.
        paper.translateBy(x: margin, y: Double(height) - margin)
        paper.scaleBy(x: scale, y: -scale)
        paper.translateBy(x: -left, y: -top)
        paper.setStrokeColor(gray: 0, alpha: 1)
        paper.setLineWidth(5 / scale)
        paper.setLineCap(.round)
        paper.setLineJoin(.round)
        for stroke in line.strokes {
            let points = zip(stroke.x, stroke.y).map { x, y in CGPoint(x: x, y: y) }
            guard let first = points.first else { continue }
            paper.move(to: first)
            // Of a dot nothing would be drawn, since it has no length.
            paper.addLine(to: CGPoint(x: first.x + CGFloat(0.1 / scale), y: first.y))
            points.dropFirst().forEach { paper.addLine(to: $0) }
        }
        paper.strokePath()
        return paper.makeImage()
    }
}

@_cdecl("init_plugin_ieum_handwriting")
func initPluginIeumHandwriting() -> Plugin {
    return IeumHandwritingPlugin()
}
