import UIKit

/// Transparent overlay drawn above the AVFoundation camera preview to render real-time page
/// boundaries (1 or 2 quadrilaterals), the book spine line, and brief shutter flash feedback
/// using the app's design tokens.
internal final class BookCameraOverlayView: UIView {
    private let quadFillLayer = CAShapeLayer()
    // White under the accent lines, so that they show on dark wood and on light paper alike.
    private let quadUnderLayer = CAShapeLayer()
    private let spineUnderLayer = CAShapeLayer()
    private let quadStrokeLayer = CAShapeLayer()
    private let spineLayer = CAShapeLayer()
    private let flashLayer = CAShapeLayer()

    private var pages: [BookCameraNormalizedQuad] = []
    private var spine: BookCameraNormalizedSpine?
    private var isReady: Bool = false
    private var previewWidth: Int = 0
    private var previewHeight: Int = 0
    private var rotationDeltaDegrees: Int = 0
    private var flashHideWorkItem: DispatchWorkItem?

    override init(frame: CGRect) {
        super.init(frame: frame)
        commonInit()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        commonInit()
    }

    deinit {
        flashHideWorkItem?.cancel()
    }

    private func commonInit() {
        isUserInteractionEnabled = false
        backgroundColor = .clear

        quadFillLayer.strokeColor = nil

        quadStrokeLayer.fillColor = nil
        quadStrokeLayer.lineWidth = 2.5
        quadStrokeLayer.lineCap = .round
        quadStrokeLayer.lineJoin = .round

        for under in [quadUnderLayer, spineUnderLayer] {
            under.fillColor = nil
            under.lineWidth = 6
            under.lineCap = .round
            under.lineJoin = .round
            under.strokeColor = BookCameraTokens.docPaper.cgColor
        }

        spineLayer.fillColor = nil
        spineLayer.lineWidth = 2.0
        spineLayer.lineCap = .round
        spineLayer.lineDashPattern = [8, 6]

        flashLayer.strokeColor = nil
        flashLayer.isHidden = true

        layer.addSublayer(quadFillLayer)
        layer.addSublayer(quadUnderLayer)
        layer.addSublayer(quadStrokeLayer)
        layer.addSublayer(spineUnderLayer)
        layer.addSublayer(spineLayer)
        layer.addSublayer(flashLayer)

        applyColors()
    }

    func updateDetection(
        detectedPages: [BookCameraNormalizedQuad],
        detectedSpine: BookCameraNormalizedSpine?,
        ready: Bool,
        frameWidth: Int,
        frameHeight: Int,
        rotationDeltaDegrees: Int = 0
    ) {
        pages = detectedPages
        spine = detectedSpine
        isReady = ready
        if frameWidth > 0 && frameHeight > 0 {
            previewWidth = frameWidth
            previewHeight = frameHeight
        }
        self.rotationDeltaDegrees = ((rotationDeltaDegrees % 360) + 360) % 360
        redrawPaths()
    }

    func clearDetection() {
        pages = []
        spine = nil
        isReady = false
        redrawPaths()
    }

    func triggerCaptureFlash() {
        guard !UIAccessibility.isReduceMotionEnabled else { return }
        flashHideWorkItem?.cancel()

        let rect = computeContentRect()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        flashLayer.path = UIBezierPath(rect: rect).cgPath
        flashLayer.isHidden = false
        CATransaction.commit()

        let workItem = DispatchWorkItem { [weak self] in
            guard let self else { return }
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            self.flashLayer.isHidden = true
            CATransaction.commit()
        }
        flashHideWorkItem = workItem
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12, execute: workItem)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        quadFillLayer.frame = bounds
        quadUnderLayer.frame = bounds
        quadStrokeLayer.frame = bounds
        spineUnderLayer.frame = bounds
        spineLayer.frame = bounds
        flashLayer.frame = bounds
        CATransaction.commit()
        redrawPaths()
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        if previousTraitCollection?.hasDifferentColorAppearance(comparedTo: traitCollection) == true {
            applyColors()
        }
    }

    private func applyColors() {
        let accent = BookCameraTokens.cameraLine
        let surface = BookCameraTokens.surface.resolvedColor(with: traitCollection)

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        quadFillLayer.fillColor = accent.withAlphaComponent(isReady ? 0.13 : 0.06).cgColor
        quadStrokeLayer.strokeColor = accent.cgColor
        spineLayer.strokeColor = accent.cgColor
        flashLayer.fillColor = surface.withAlphaComponent(0.35).cgColor
        CATransaction.commit()
    }

    private func computeContentRect() -> CGRect {
        let vw = bounds.width
        let vh = bounds.height
        guard vw > 0, vh > 0 else { return .zero }

        let rotated = rotationDeltaDegrees == 90 || rotationDeltaDegrees == 270
        let fw = CGFloat(rotated ? previewHeight : previewWidth)
        let fh = CGFloat(rotated ? previewWidth : previewHeight)
        guard fw > 0, fh > 0 else {
            return CGRect(x: 0, y: 0, width: vw, height: vh)
        }

        // Matches AVCaptureVideoPreviewLayer.videoGravity = .resizeAspect so normalized [0..1]
        // frame coordinates align cleanly with the visible camera image.
        let viewAspect = vw / vh
        let frameAspect = fw / fh
        if frameAspect > viewAspect {
            let drawH = vw / frameAspect
            let top = (vh - drawH) * 0.5
            return CGRect(x: 0, y: top, width: vw, height: drawH)
        } else {
            let drawW = vh * frameAspect
            let left = (vw - drawW) * 0.5
            return CGRect(x: left, y: 0, width: drawW, height: vh)
        }
    }

    private func mapNormalizedPoint(u: CGFloat, v: CGFloat, in rect: CGRect) -> CGPoint {
        let rx: CGFloat
        let ry: CGFloat
        switch rotationDeltaDegrees {
        case 90:
            rx = 1.0 - v
            ry = u
        case 180:
            rx = 1.0 - u
            ry = 1.0 - v
        case 270:
            rx = v
            ry = 1.0 - u
        default:
            rx = u
            ry = v
        }
        return CGPoint(
            x: rect.minX + rx * rect.width,
            y: rect.minY + ry * rect.height
        )
    }

    private func setPaths(quads: CGPath?, spine: CGPath?) {
        quadFillLayer.path = quads
        quadUnderLayer.path = quads
        quadStrokeLayer.path = quads
        spineUnderLayer.path = spine
        spineLayer.path = spine
    }

    private func redrawPaths() {
        let rect = computeContentRect()
        let accent = BookCameraTokens.cameraLine

        CATransaction.begin()
        CATransaction.setDisableActions(true)

        quadFillLayer.fillColor = accent.withAlphaComponent(isReady ? 0.13 : 0.06).cgColor

        guard rect.width > 0, rect.height > 0 else {
            setPaths(quads: nil, spine: nil)
            CATransaction.commit()
            return
        }

        guard !pages.isEmpty else {
            setPaths(quads: nil, spine: nil)
            CATransaction.commit()
            return
        }

        let combined = UIBezierPath()
        for quad in pages {
            let tl = mapNormalizedPoint(u: quad.topLeft.x, v: quad.topLeft.y, in: rect)
            let tr = mapNormalizedPoint(u: quad.topRight.x, v: quad.topRight.y, in: rect)
            let br = mapNormalizedPoint(u: quad.bottomRight.x, v: quad.bottomRight.y, in: rect)
            let bl = mapNormalizedPoint(u: quad.bottomLeft.x, v: quad.bottomLeft.y, in: rect)
            combined.move(to: tl)
            combined.addLine(to: tr)
            combined.addLine(to: br)
            combined.addLine(to: bl)
            combined.close()
        }

        var spinePath: UIBezierPath?
        if let spine, let ends = bookCameraSpineEnds(pages: pages, spine: spine) {
            let path = UIBezierPath()
            path.move(to: mapNormalizedPoint(u: ends.top.x, v: ends.top.y, in: rect))
            path.addLine(to: mapNormalizedPoint(u: ends.bottom.x, v: ends.bottom.y, in: rect))
            spinePath = path
        }
        setPaths(quads: combined.cgPath, spine: spinePath?.cgPath)

        CATransaction.commit()
    }
}
