import AVFoundation
#if canImport(AVKit)
import AVKit
#endif
import UIKit

/// Result reported when `BookCameraViewController` closes.
internal enum BookCameraCompletion {
    case finished(capturedCount: Int, cancelled: Bool)
    case importPhotos
}

/// Token-styled pill/control button with a minimum 48pt touch target and Dynamic Type support.
private final class BookCameraPillButton: UIControl {
    private let titleLabel = UILabel()
    private var fillColor: UIColor = BookCameraTokens.surfaceSubtle
    private var strokeColor: UIColor = BookCameraTokens.border
    private var strokeWidth: CGFloat = 1
    private var cornerRadius: CGFloat = BookCameraTokens.radiusControl
    private var tapHandler: (() -> Void)?

    var title: String? {
        get { titleLabel.text }
        set {
            titleLabel.text = newValue
            accessibilityLabel = newValue
        }
    }

    init(
        horizontalPadding: CGFloat = BookCameraTokens.space3,
        verticalPadding: CGFloat = BookCameraTokens.space2,
        icon: String? = nil,
        onTap: (() -> Void)? = nil
    ) {
        self.tapHandler = onTap
        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
        isAccessibilityElement = true
        accessibilityTraits = .button

        titleLabel.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textBodyS,
            weight: .semibold,
            textStyle: .subheadline
        )
        titleLabel.adjustsFontForContentSizeCategory = true
        titleLabel.textAlignment = icon == nil ? .center : .natural
        titleLabel.numberOfLines = 0
        titleLabel.isUserInteractionEnabled = false
        addSubview(titleLabel)

        var titleStart = titleLabel.leadingAnchor.constraint(
            equalTo: leadingAnchor, constant: horizontalPadding)
        if let icon {
            let image = UIImageView(
                image: UIImage(
                    systemName: icon,
                    withConfiguration: UIImage.SymbolConfiguration(pointSize: 16, weight: .medium)
                )
            )
            image.translatesAutoresizingMaskIntoConstraints = false
            image.tintColor = BookCameraTokens.textPrimary
            image.setContentHuggingPriority(.required, for: .horizontal)
            image.setContentCompressionResistancePriority(.required, for: .horizontal)
            addSubview(image)
            image.leadingAnchor.constraint(
                equalTo: leadingAnchor, constant: horizontalPadding
            ).isActive = true
            image.centerYAnchor.constraint(equalTo: centerYAnchor).isActive = true
            titleStart = titleLabel.leadingAnchor.constraint(
                equalTo: image.trailingAnchor, constant: BookCameraTokens.space2)
        }

        NSLayoutConstraint.activate([
            heightAnchor.constraint(greaterThanOrEqualToConstant: BookCameraTokens.hit),
            widthAnchor.constraint(greaterThanOrEqualToConstant: BookCameraTokens.hit),
            titleStart,
            titleLabel.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -horizontalPadding),
            titleLabel.topAnchor.constraint(equalTo: topAnchor, constant: verticalPadding),
            titleLabel.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -verticalPadding),
        ])

        addTarget(self, action: #selector(handleTap), for: .touchUpInside)
        applyAppearance()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func setAction(_ handler: @escaping () -> Void) {
        tapHandler = handler
    }

    func configure(
        fill: UIColor,
        stroke: UIColor,
        strokeWidth: CGFloat,
        textColor: UIColor,
        cornerRadius: CGFloat = BookCameraTokens.radiusControl,
        selected: Bool = false
    ) {
        self.fillColor = fill
        self.strokeColor = stroke
        self.strokeWidth = strokeWidth
        self.cornerRadius = cornerRadius
        titleLabel.textColor = textColor
        isSelected = selected
        accessibilityTraits = selected ? [.button, .selected] : .button
        applyAppearance()
    }

    override var isHighlighted: Bool {
        didSet {
            updateAlpha()
        }
    }

    override var isEnabled: Bool {
        didSet {
            updateAlpha()
        }
    }

    private func updateAlpha() {
        if !isEnabled {
            alpha = 0.5
        } else if isHighlighted {
            alpha = 0.72
        } else {
            alpha = 1.0
        }
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        if previousTraitCollection?.hasDifferentColorAppearance(comparedTo: traitCollection) == true {
            applyAppearance()
        }
    }

    private func applyAppearance() {
        backgroundColor = fillColor
        layer.cornerRadius = cornerRadius
        layer.borderWidth = strokeWidth
        layer.borderColor = strokeColor.resolvedColor(with: traitCollection).cgColor
        layer.masksToBounds = true
    }

    @objc private func handleTap() {
        tapHandler?()
    }
}

/// Full-screen AVFoundation book scanning view controller (spec section 5).
///
/// Streams live preview frames directly into the single on-device Rust `scan-engine` via
/// `ScanEngineBridge` for real-time page boundary/spine overlays, guidance hints, page-turn
/// auto-capture, automatic single/spread layout classification, and duplicate detection.
/// Each captured original is written atomically straight into the draft's `incoming/` directory
/// alongside a `<stem>.meta.json` sidecar so completed shots survive app termination.
internal final class BookCameraViewController: UIViewController,
    AVCaptureVideoDataOutputSampleBufferDelegate,
    AVCapturePhotoCaptureDelegate
{
    private enum CaptureTrigger {
        case manual
        case autoPageTurn
        case autoInterval
    }

    private struct CaptureContext {
        let slot: BookCameraCaptureSlot
        let settings: BookCameraSettingsState
        let liveSnapshot: BookCameraLivePreviewResult?
        let trigger: CaptureTrigger
        let previewFpJson: String?
    }

    private static let analysisMinIntervalMs: Int64 = BookCameraTuning.analysisMinIntervalMs

    /// The controls stand in a column this wide beside the picture when the device lies down.
    private static let sideDockWidth: CGFloat = 232

    /// A shot that was not saved stays on screen at least this long, and until the next good one.
    private static let shotFailedMinMs: Int64 = 6000

    private let incomingDir: URL
    private let captureWriter: BookCameraAtomicCaptureWriter
    private let onComplete: (BookCameraCompletion) -> Void

    private let sessionQueue = DispatchQueue(
        label: "com.ieumoffice.mobile.bookCamera.session",
        qos: .userInitiated
    )
    private let analysisQueue = DispatchQueue(
        label: "com.ieumoffice.mobile.bookCamera.analysis",
        qos: .userInitiated
    )
    private let captureQueue = DispatchQueue(
        label: "com.ieumoffice.mobile.bookCamera.capture",
        qos: .userInitiated
    )

    private let stateLock = NSLock()
    private var settings: BookCameraSettingsState
    private var capturedCount: Int = 0
    private var isCapturing: Bool = false
    private var storageBlocked: Bool = false
    /// Nothing is captured by itself while the settings are open over the picture.
    private var settingsOpen: Bool = false
    private var isClosing: Bool = false
    private var pendingCompletionOutcome: BookCameraCompletion?
    private var lastFrameStateJson: String?
    private var latestLiveDetection: BookCameraLivePreviewResult?
    private var lastAnalysisMs: Int64 = 0
    private var lastFingerprintJson: String?
    private var lastCapturedPreviewFingerprintJson: String?
    private var inFlightCaptures: [Int64: CaptureContext] = [:]
    private var currentPreviewAngleDeg: Int = 90
    private var currentCaptureAngleDeg: Int = 90

    private let pageTurnTrigger = BookCameraPageTurnTrigger()
    private let captureHaptic = UIImpactFeedbackGenerator(style: .medium)

    private let captureSession = AVCaptureSession()
    private let photoOutput = AVCapturePhotoOutput()
    private let videoDataOutput = AVCaptureVideoDataOutput()
    private var videoDevice: AVCaptureDevice?
    private var sessionConfigured: Bool = false
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var rotationCoordinator: AnyObject?
    private var previewRotationObservation: NSKeyValueObservation?
    private var captureRotationObservation: NSKeyValueObservation?
    private var lastValidDeviceOrientation: AVCaptureVideoOrientation?
    private var generatingDeviceOrientation: Bool = false

    private var intervalTimer: Timer?
    private var intervalRunning: Bool = false
    private var intervalPaused: Bool = false
    private var intervalRemainingSec: Int
    private var shotFailedAtMs: Int64?
    private var dockAtSide: Bool?
    private var dockConstraints: [NSLayoutConstraint] = []
    private var showingPermissionDenied: Bool = false
    private var previousIdleTimerDisabled: Bool = false
    private var captureEventInteraction: AnyObject?

    // Root containers
    private let cameraContainer = UIView()
    private let permissionContainer = UIView()
    private let topBar = UIView()
    private let previewContainer = UIView()
    private let overlayView = BookCameraOverlayView()
    private let bottomDock = UIView()

    // Top bar widgets
    private let closeButton = UIButton(type: .system)
    private let titleLabel = UILabel()
    private let flashButton = UIButton(type: .system)
    private let doneButton = BookCameraPillButton(
        horizontalPadding: BookCameraTokens.space4,
        verticalPadding: BookCameraTokens.space2
    )

    // Preview overlay widgets
    private let guidancePillContainer = UIView()
    private let guidancePillLabel = UILabel()
    private let alertBanner = UIView()
    private let alertTitleLabel = UILabel()
    private let alertBodyLabel = UILabel()

    // Bottom dock widgets
    private let dockScroll = UIScrollView()
    private let dockStack = UIStackView()
    private let settingsRow = UIStackView()
    private let settingsButton = BookCameraPillButton(
        horizontalPadding: BookCameraTokens.space4,
        icon: "slider.horizontal.3"
    )
    private let shutterHost = UIView()
    private let shutterRow = UIStackView()
    private let lastShotCell = UIView()
    private let lastShotStack = UIStackView()
    private let lastShotImage = UIImageView()
    private let countLabel = UILabel()
    private let doneCell = UIView()
    private let intervalActionButton = BookCameraPillButton(
        horizontalPadding: BookCameraTokens.space4,
        verticalPadding: BookCameraTokens.space2
    )
    private let shutterButton = UIControl()
    private let shutterCore = UIView()

    // Permission screen widgets
    private let permissionCloseButton = UIButton(type: .system)
    private let openSettingsButton = BookCameraPillButton(
        horizontalPadding: BookCameraTokens.space5,
        verticalPadding: BookCameraTokens.space2
    )
    private let importPhotosButton = BookCameraPillButton(
        horizontalPadding: BookCameraTokens.space5,
        verticalPadding: BookCameraTokens.space2
    )

    init(
        incomingDir: URL,
        initialSettings: BookCameraSettingsState,
        onComplete: @escaping (BookCameraCompletion) -> Void
    ) {
        self.incomingDir = incomingDir
        self.captureWriter = BookCameraAtomicCaptureWriter(incomingDir: incomingDir)
        let loaded = BookCameraPrefs.load(fallback: initialSettings)
        self.settings = loaded
        self.capturedCount = self.captureWriter.countCompletedShots()
        self.intervalRemainingSec = loaded.intervalSec
        self.onComplete = onComplete
        super.init(nibName: nil, bundle: nil)
        self.modalPresentationStyle = .fullScreen
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    deinit {
        previewRotationObservation?.invalidate()
        captureRotationObservation?.invalidate()
        NotificationCenter.default.removeObserver(self)
        intervalTimer?.invalidate()
        if generatingDeviceOrientation {
            UIDevice.current.endGeneratingDeviceOrientationNotifications()
        }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        return .default
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = BookCameraTokens.surface
        captureHaptic.prepare()

        buildViews()
        installVolumeShutterIfAvailable()
        registerLifecycleObservers()
        refreshAllControls()
        if readCapturedCount() > 0 { loadLastShotThumbnail() }
        evaluateInitialPermission()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        previousIdleTimerDisabled = UIApplication.shared.isIdleTimerDisabled
        UIApplication.shared.isIdleTimerDisabled = true
        if !generatingDeviceOrientation {
            UIDevice.current.beginGeneratingDeviceOrientationNotifications()
            generatingDeviceOrientation = true
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = previousIdleTimerDisabled
        if generatingDeviceOrientation {
            UIDevice.current.endGeneratingDeviceOrientationNotifications()
            generatingDeviceOrientation = false
        }
        if intervalRunning && !intervalPaused {
            pauseIntervalCapture()
        }
        setTorchEnabled(false, syncUi: false)
    }

    override func viewWillLayoutSubviews() {
        super.viewWillLayoutSubviews()
        applyDockLayout(side: view.bounds.width > view.bounds.height)
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        previewLayer?.frame = previewContainer.bounds
        CATransaction.commit()
        updateVideoOrientations()
    }

    override func viewWillTransition(
        to size: CGSize,
        with coordinator: UIViewControllerTransitionCoordinator
    ) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: { _ in
            self.updateVideoOrientations()
        })
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        if previousTraitCollection?.hasDifferentColorAppearance(comparedTo: traitCollection) == true {
            applyDynamicLayerColors()
            refreshAllControls()
        }
    }

    // MARK: - Lifecycle & Hardware Shutter

    private func registerLifecycleObservers() {
        let nc = NotificationCenter.default
        nc.addObserver(
            self,
            selector: #selector(handleWillResignActive),
            name: UIApplication.willResignActiveNotification,
            object: nil
        )
        nc.addObserver(
            self,
            selector: #selector(handleDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
        nc.addObserver(
            self,
            selector: #selector(handleDeviceOrientationDidChange),
            name: UIDevice.orientationDidChangeNotification,
            object: nil
        )
    }

    @objc private func handleDeviceOrientationDidChange() {
        updateVideoOrientations()
    }

    @objc private func handleWillResignActive() {
        if intervalRunning && !intervalPaused {
            pauseIntervalCapture()
        }
        setTorchEnabled(false, syncUi: false)
    }

    @objc private func handleDidBecomeActive() {
        liftStorageBlockIfFreed()
        if showingPermissionDenied &&
            AVCaptureDevice.authorizationStatus(for: .video) == .authorized
        {
            showCameraUiAndStart()
        } else if !showingPermissionDenied {
            syncTorchOnResume()
        }
    }

    private func installVolumeShutterIfAvailable() {
        #if canImport(AVKit)
        if #available(iOS 17.2, *) {
            // Official Apple public API (iOS 17.2+) for hardware volume-button photo capture.
            // Older iOS 15.0-17.1 releases have no public volume-shutter API and use on-screen
            // shutter or preview tap instead.
            let interaction = AVCaptureEventInteraction { [weak self] event in
                if event.phase == .began {
                    self?.triggerCapture(.manual)
                }
            }
            view.addInteraction(interaction)
            captureEventInteraction = interaction
        }
        #endif
    }

    private func setVolumeShutterEnabled(_ enabled: Bool) {
        #if canImport(AVKit)
        if #available(iOS 17.2, *),
           let interaction = captureEventInteraction as? AVCaptureEventInteraction
        {
            interaction.isEnabled = enabled
        }
        #endif
    }

    // MARK: - View Construction

    private func buildViews() {
        buildCameraContainer()
        buildPermissionDeniedView()

        view.addSubview(cameraContainer)
        view.addSubview(permissionContainer)

        NSLayoutConstraint.activate([
            cameraContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            cameraContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            cameraContainer.topAnchor.constraint(equalTo: view.topAnchor),
            cameraContainer.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            permissionContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            permissionContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            permissionContainer.topAnchor.constraint(equalTo: view.topAnchor),
            permissionContainer.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        permissionContainer.isHidden = true
        applyDynamicLayerColors()
    }

    private func buildCameraContainer() {
        cameraContainer.translatesAutoresizingMaskIntoConstraints = false
        cameraContainer.backgroundColor = BookCameraTokens.surface

        buildTopBar()
        buildPreviewContainer()
        buildBottomDock()

        cameraContainer.addSubview(topBar)
        cameraContainer.addSubview(previewContainer)
        cameraContainer.addSubview(bottomDock)

        NSLayoutConstraint.activate([
            topBar.leadingAnchor.constraint(equalTo: cameraContainer.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: cameraContainer.trailingAnchor),
            topBar.topAnchor.constraint(equalTo: cameraContainer.topAnchor),

            previewContainer.leadingAnchor.constraint(equalTo: cameraContainer.leadingAnchor),
            previewContainer.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            bottomDock.trailingAnchor.constraint(equalTo: cameraContainer.trailingAnchor),
            bottomDock.bottomAnchor.constraint(equalTo: cameraContainer.bottomAnchor),
        ])
    }

    /// Puts the controls under the picture, or in a column at its end when the device lies down.
    private func applyDockLayout(side: Bool) {
        guard dockAtSide != side else { return }
        dockAtSide = side
        NSLayoutConstraint.deactivate(dockConstraints)

        settingsRow.axis = side ? .vertical : .horizontal
        shutterRow.axis = side ? .vertical : .horizontal
        shutterRow.spacing = side ? BookCameraTokens.space5 : BookCameraTokens.space3

        if side {
            dockConstraints = [
                previewContainer.trailingAnchor.constraint(equalTo: bottomDock.leadingAnchor),
                previewContainer.bottomAnchor.constraint(equalTo: cameraContainer.bottomAnchor),
                bottomDock.topAnchor.constraint(equalTo: topBar.bottomAnchor),
                bottomDock.safeAreaLayoutGuide.widthAnchor.constraint(
                    equalToConstant: Self.sideDockWidth),
                // the shutter stands in the middle of what is left under the settings
                dockStack.heightAnchor.constraint(
                    greaterThanOrEqualTo: dockScroll.frameLayoutGuide.heightAnchor),
                doneCell.widthAnchor.constraint(equalTo: shutterRow.widthAnchor),
                doneButton.leadingAnchor.constraint(equalTo: doneCell.leadingAnchor),
            ]
        } else {
            let fits = dockScroll.heightAnchor.constraint(equalTo: dockStack.heightAnchor)
            // gives way when the words are so large that no picture would be left
            fits.priority = .defaultHigh
            dockConstraints = [
                previewContainer.trailingAnchor.constraint(equalTo: cameraContainer.trailingAnchor),
                previewContainer.bottomAnchor.constraint(equalTo: bottomDock.topAnchor),
                previewContainer.heightAnchor.constraint(greaterThanOrEqualToConstant: 160),
                bottomDock.leadingAnchor.constraint(equalTo: cameraContainer.leadingAnchor),
                fits,
                // the shutter stays in the middle whatever stands beside it
                lastShotCell.widthAnchor.constraint(equalTo: doneCell.widthAnchor),
            ]
        }
        NSLayoutConstraint.activate(dockConstraints)
    }

    private func buildTopBar() {
        topBar.translatesAutoresizingMaskIntoConstraints = false
        topBar.backgroundColor = BookCameraTokens.surface

        let content = UIView()
        content.translatesAutoresizingMaskIntoConstraints = false
        topBar.addSubview(content)

        configureCloseButton(closeButton)
        closeButton.addTarget(self, action: #selector(handleCloseTap), for: .touchUpInside)

        titleLabel.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.text = BookCameraStrings.title
        titleLabel.textColor = BookCameraTokens.textPrimary
        titleLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textTitleM,
            weight: .bold,
            textStyle: .headline
        )
        titleLabel.adjustsFontForContentSizeCategory = true
        titleLabel.textAlignment = .center
        titleLabel.accessibilityTraits = .header

        flashButton.translatesAutoresizingMaskIntoConstraints = false
        flashButton.tintColor = BookCameraTokens.textPrimary
        flashButton.addTarget(self, action: #selector(handleFlashTap), for: .touchUpInside)

        content.addSubview(closeButton)
        content.addSubview(titleLabel)
        content.addSubview(flashButton)

        NSLayoutConstraint.activate([
            content.leadingAnchor.constraint(
                equalTo: topBar.safeAreaLayoutGuide.leadingAnchor,
                constant: BookCameraTokens.space2
            ),
            content.trailingAnchor.constraint(
                equalTo: topBar.safeAreaLayoutGuide.trailingAnchor,
                constant: -BookCameraTokens.space2
            ),
            content.topAnchor.constraint(equalTo: topBar.safeAreaLayoutGuide.topAnchor),
            content.bottomAnchor.constraint(equalTo: topBar.bottomAnchor),
            content.heightAnchor.constraint(greaterThanOrEqualToConstant: BookCameraTokens.appbarHeight),

            closeButton.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            closeButton.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            closeButton.widthAnchor.constraint(equalToConstant: BookCameraTokens.hit),
            closeButton.heightAnchor.constraint(equalToConstant: BookCameraTokens.hit),

            flashButton.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            flashButton.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            flashButton.widthAnchor.constraint(equalToConstant: BookCameraTokens.hit),
            flashButton.heightAnchor.constraint(equalToConstant: BookCameraTokens.hit),

            titleLabel.leadingAnchor.constraint(
                equalTo: closeButton.trailingAnchor,
                constant: BookCameraTokens.space2
            ),
            titleLabel.trailingAnchor.constraint(
                equalTo: flashButton.leadingAnchor,
                constant: -BookCameraTokens.space2
            ),
            titleLabel.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            titleLabel.heightAnchor.constraint(lessThanOrEqualTo: content.heightAnchor),
        ])
    }

    private func buildPreviewContainer() {
        previewContainer.translatesAutoresizingMaskIntoConstraints = false
        previewContainer.backgroundColor = BookCameraTokens.cameraCanvas
        previewContainer.clipsToBounds = true
        previewContainer.isAccessibilityElement = false

        let tap = UITapGestureRecognizer(target: self, action: #selector(handlePreviewTap))
        previewContainer.addGestureRecognizer(tap)

        let layer = AVCaptureVideoPreviewLayer(session: captureSession)
        layer.videoGravity = .resizeAspect
        previewContainer.layer.addSublayer(layer)
        previewLayer = layer

        overlayView.translatesAutoresizingMaskIntoConstraints = false
        previewContainer.addSubview(overlayView)

        guidancePillContainer.translatesAutoresizingMaskIntoConstraints = false
        guidancePillContainer.backgroundColor = BookCameraTokens.surface
        guidancePillContainer.layer.borderWidth = 1
        guidancePillContainer.layer.cornerRadius = BookCameraTokens.radiusControl + BookCameraTokens.space2
        guidancePillContainer.isUserInteractionEnabled = false

        guidancePillLabel.translatesAutoresizingMaskIntoConstraints = false
        guidancePillLabel.textColor = BookCameraTokens.textPrimary
        guidancePillLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textBodyS,
            weight: .semibold,
            textStyle: .subheadline
        )
        guidancePillLabel.adjustsFontForContentSizeCategory = true
        guidancePillLabel.textAlignment = .center
        guidancePillLabel.numberOfLines = 0
        guidancePillContainer.addSubview(guidancePillLabel)
        previewContainer.addSubview(guidancePillContainer)

        alertBanner.translatesAutoresizingMaskIntoConstraints = false
        alertBanner.backgroundColor = BookCameraTokens.surface
        alertBanner.layer.cornerRadius = BookCameraTokens.radiusCard
        alertBanner.layer.borderWidth = BookCameraTokens.selectedRingWidth
        alertBanner.isHidden = true

        alertTitleLabel.translatesAutoresizingMaskIntoConstraints = false
        alertTitleLabel.textColor = BookCameraTokens.danger
        alertTitleLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textBodyS,
            weight: .bold,
            textStyle: .subheadline
        )
        alertTitleLabel.adjustsFontForContentSizeCategory = true
        alertTitleLabel.numberOfLines = 0

        alertBodyLabel.translatesAutoresizingMaskIntoConstraints = false
        alertBodyLabel.textColor = BookCameraTokens.textSecondary
        alertBodyLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textCaption,
            weight: .medium,
            textStyle: .caption1
        )
        alertBodyLabel.adjustsFontForContentSizeCategory = true
        alertBodyLabel.numberOfLines = 0

        let alertStack = UIStackView(arrangedSubviews: [alertTitleLabel, alertBodyLabel])
        alertStack.translatesAutoresizingMaskIntoConstraints = false
        alertStack.axis = .vertical
        alertStack.spacing = BookCameraTokens.space1
        alertBanner.addSubview(alertStack)
        previewContainer.addSubview(alertBanner)

        NSLayoutConstraint.activate([
            overlayView.leadingAnchor.constraint(equalTo: previewContainer.leadingAnchor),
            overlayView.trailingAnchor.constraint(equalTo: previewContainer.trailingAnchor),
            overlayView.topAnchor.constraint(equalTo: previewContainer.topAnchor),
            overlayView.bottomAnchor.constraint(equalTo: previewContainer.bottomAnchor),

            guidancePillContainer.topAnchor.constraint(
                equalTo: previewContainer.topAnchor,
                constant: BookCameraTokens.space3
            ),
            guidancePillContainer.centerXAnchor.constraint(equalTo: previewContainer.centerXAnchor),
            guidancePillContainer.leadingAnchor.constraint(
                greaterThanOrEqualTo: previewContainer.leadingAnchor,
                constant: BookCameraTokens.space4
            ),
            guidancePillContainer.trailingAnchor.constraint(
                lessThanOrEqualTo: previewContainer.trailingAnchor,
                constant: -BookCameraTokens.space4
            ),
            guidancePillLabel.leadingAnchor.constraint(
                equalTo: guidancePillContainer.leadingAnchor,
                constant: BookCameraTokens.space4
            ),
            guidancePillLabel.trailingAnchor.constraint(
                equalTo: guidancePillContainer.trailingAnchor,
                constant: -BookCameraTokens.space4
            ),
            guidancePillLabel.topAnchor.constraint(
                equalTo: guidancePillContainer.topAnchor,
                constant: BookCameraTokens.space2
            ),
            guidancePillLabel.bottomAnchor.constraint(
                equalTo: guidancePillContainer.bottomAnchor,
                constant: -BookCameraTokens.space2
            ),

            alertBanner.leadingAnchor.constraint(
                equalTo: previewContainer.leadingAnchor,
                constant: BookCameraTokens.space3
            ),
            alertBanner.trailingAnchor.constraint(
                equalTo: previewContainer.trailingAnchor,
                constant: -BookCameraTokens.space3
            ),
            alertBanner.bottomAnchor.constraint(
                equalTo: previewContainer.safeAreaLayoutGuide.bottomAnchor,
                constant: -BookCameraTokens.space3
            ),
            alertStack.leadingAnchor.constraint(
                equalTo: alertBanner.leadingAnchor,
                constant: BookCameraTokens.space3
            ),
            alertStack.trailingAnchor.constraint(
                equalTo: alertBanner.trailingAnchor,
                constant: -BookCameraTokens.space3
            ),
            alertStack.topAnchor.constraint(
                equalTo: alertBanner.topAnchor,
                constant: BookCameraTokens.space3
            ),
            alertStack.bottomAnchor.constraint(
                equalTo: alertBanner.bottomAnchor,
                constant: -BookCameraTokens.space3
            ),
        ])
    }

    private func buildBottomDock() {
        bottomDock.translatesAutoresizingMaskIntoConstraints = false
        bottomDock.backgroundColor = BookCameraTokens.surface

        settingsButton.setAction { [weak self] in self?.openSettings() }
        settingsButton.configure(
            fill: BookCameraTokens.surface,
            stroke: BookCameraTokens.border,
            strokeWidth: 1,
            textColor: BookCameraTokens.textPrimary
        )
        intervalActionButton.setAction { [weak self] in self?.handleIntervalActionTap() }
        // the settings line takes the room that the button leaves
        intervalActionButton.setContentHuggingPriority(.required, for: .horizontal)
        intervalActionButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        settingsRow.addArrangedSubview(settingsButton)
        settingsRow.addArrangedSubview(intervalActionButton)
        settingsRow.spacing = BookCameraTokens.space2

        lastShotImage.contentMode = .scaleAspectFill
        lastShotImage.clipsToBounds = true
        lastShotImage.layer.cornerRadius = 6
        lastShotImage.backgroundColor = BookCameraTokens.surfaceSubtle
        countLabel.textColor = BookCameraTokens.textPrimary
        countLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textBodyS,
            weight: .semibold,
            textStyle: .subheadline
        )
        countLabel.adjustsFontForContentSizeCategory = true
        countLabel.numberOfLines = 0
        lastShotStack.translatesAutoresizingMaskIntoConstraints = false
        lastShotStack.alignment = .center
        lastShotStack.spacing = BookCameraTokens.space2
        lastShotStack.addArrangedSubview(lastShotImage)
        lastShotStack.addArrangedSubview(countLabel)
        lastShotCell.addSubview(lastShotStack)

        doneButton.title = BookCameraStrings.done
        doneButton.configure(
            fill: BookCameraTokens.primary,
            stroke: BookCameraTokens.primary,
            strokeWidth: 0,
            textColor: BookCameraTokens.onPrimary
        )
        doneButton.setAction { [weak self] in self?.handleDoneTap() }
        doneCell.addSubview(doneButton)

        let shutterOuterSize: CGFloat = 64
        let shutterInnerSize: CGFloat = 48
        shutterButton.translatesAutoresizingMaskIntoConstraints = false
        shutterButton.isAccessibilityElement = true
        shutterButton.accessibilityLabel = BookCameraStrings.shutter
        shutterButton.accessibilityTraits = .button
        shutterButton.backgroundColor = BookCameraTokens.surface
        shutterButton.layer.cornerRadius = shutterOuterSize / 2
        shutterButton.layer.borderWidth = 3
        shutterButton.addTarget(self, action: #selector(handleShutterTap), for: .touchUpInside)

        shutterCore.translatesAutoresizingMaskIntoConstraints = false
        shutterCore.isUserInteractionEnabled = false
        shutterCore.backgroundColor = BookCameraTokens.primary
        shutterCore.layer.cornerRadius = shutterInnerSize / 2
        shutterButton.addSubview(shutterCore)

        shutterRow.translatesAutoresizingMaskIntoConstraints = false
        shutterRow.alignment = .center
        shutterRow.addArrangedSubview(lastShotCell)
        shutterRow.addArrangedSubview(shutterButton)
        shutterRow.addArrangedSubview(doneCell)
        shutterHost.addSubview(shutterRow)
        shutterHost.setContentHuggingPriority(.fittingSizeLevel, for: .vertical)

        dockStack.translatesAutoresizingMaskIntoConstraints = false
        dockStack.axis = .vertical
        dockStack.spacing = BookCameraTokens.space3
        dockStack.addArrangedSubview(settingsRow)
        dockStack.addArrangedSubview(shutterHost)
        dockScroll.translatesAutoresizingMaskIntoConstraints = false
        dockScroll.addSubview(dockStack)
        bottomDock.addSubview(dockScroll)

        // no taller than the row unless the dock has room to give
        let hostFits = shutterHost.heightAnchor.constraint(equalTo: shutterRow.heightAnchor)
        hostFits.priority = .defaultLow
        // as wide as its content unless it has to match the cell on the other side
        let cellFits = lastShotCell.trailingAnchor.constraint(equalTo: lastShotStack.trailingAnchor)
        cellFits.priority = .defaultLow
        let guide = bottomDock.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            hostFits,
            cellFits,
            shutterButton.widthAnchor.constraint(equalToConstant: shutterOuterSize),
            shutterButton.heightAnchor.constraint(equalToConstant: shutterOuterSize),
            shutterCore.centerXAnchor.constraint(equalTo: shutterButton.centerXAnchor),
            shutterCore.centerYAnchor.constraint(equalTo: shutterButton.centerYAnchor),
            shutterCore.widthAnchor.constraint(equalToConstant: shutterInnerSize),
            shutterCore.heightAnchor.constraint(equalToConstant: shutterInnerSize),

            lastShotImage.widthAnchor.constraint(equalToConstant: 56),
            lastShotImage.heightAnchor.constraint(equalToConstant: 42),
            lastShotStack.leadingAnchor.constraint(equalTo: lastShotCell.leadingAnchor),
            lastShotStack.trailingAnchor.constraint(lessThanOrEqualTo: lastShotCell.trailingAnchor),
            lastShotStack.topAnchor.constraint(equalTo: lastShotCell.topAnchor),
            lastShotStack.bottomAnchor.constraint(equalTo: lastShotCell.bottomAnchor),

            doneButton.trailingAnchor.constraint(equalTo: doneCell.trailingAnchor),
            doneButton.leadingAnchor.constraint(greaterThanOrEqualTo: doneCell.leadingAnchor),
            doneButton.topAnchor.constraint(equalTo: doneCell.topAnchor),
            doneButton.bottomAnchor.constraint(equalTo: doneCell.bottomAnchor),

            shutterRow.leadingAnchor.constraint(equalTo: shutterHost.leadingAnchor),
            shutterRow.trailingAnchor.constraint(equalTo: shutterHost.trailingAnchor),
            shutterRow.centerYAnchor.constraint(equalTo: shutterHost.centerYAnchor),
            shutterRow.topAnchor.constraint(greaterThanOrEqualTo: shutterHost.topAnchor),

            dockStack.leadingAnchor.constraint(equalTo: dockScroll.contentLayoutGuide.leadingAnchor),
            dockStack.trailingAnchor.constraint(equalTo: dockScroll.contentLayoutGuide.trailingAnchor),
            dockStack.topAnchor.constraint(equalTo: dockScroll.contentLayoutGuide.topAnchor),
            dockStack.bottomAnchor.constraint(equalTo: dockScroll.contentLayoutGuide.bottomAnchor),
            dockStack.widthAnchor.constraint(equalTo: dockScroll.frameLayoutGuide.widthAnchor),

            dockScroll.leadingAnchor.constraint(
                equalTo: guide.leadingAnchor, constant: BookCameraTokens.space4),
            dockScroll.trailingAnchor.constraint(
                equalTo: guide.trailingAnchor, constant: -BookCameraTokens.space4),
            dockScroll.topAnchor.constraint(
                equalTo: bottomDock.topAnchor, constant: BookCameraTokens.space3),
            dockScroll.bottomAnchor.constraint(
                equalTo: guide.bottomAnchor, constant: -BookCameraTokens.space4),
        ])
    }

    private func openSettings() {
        guard !readIsClosing(), presentedViewController == nil else { return }
        setSettingsOpen(true)
        setVolumeShutterEnabled(false)
        let sheet = BookCameraSettingsSheet(
            current: { [weak self] in self?.readSettings() ?? BookCameraSettingsState() },
            onChange: { [weak self] in self?.applySettings($0) },
            onClosed: { [weak self] in
                guard let self else { return }
                self.setSettingsOpen(false)
                self.setVolumeShutterEnabled(!self.showingPermissionDenied)
            }
        )
        present(sheet, animated: true)
    }

    private func applySettings(_ next: BookCameraSettingsState) {
        let before = readSettings()
        updateSettings { $0 = next }
        BookCameraPrefs.save(next)
        if next.captureMode != before.captureMode {
            stopIntervalCapture()
            pageTurnTrigger.reset()
        }
        if next.intervalSec != before.intervalSec {
            intervalRemainingSec = next.intervalSec
        }
        refreshAllControls()
    }

    private func setSettingsOpen(_ open: Bool) {
        stateLock.lock()
        settingsOpen = open
        stateLock.unlock()
    }

    private func readSettingsOpen() -> Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return settingsOpen
    }

    private func buildPermissionDeniedView() {
        permissionContainer.translatesAutoresizingMaskIntoConstraints = false
        permissionContainer.backgroundColor = BookCameraTokens.surface

        configureCloseButton(permissionCloseButton)
        permissionCloseButton.addTarget(
            self,
            action: #selector(handlePermissionCloseTap),
            for: .touchUpInside
        )

        let titleLabel = UILabel()
        titleLabel.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.text = BookCameraStrings.permissionTitle
        titleLabel.textColor = BookCameraTokens.textPrimary
        titleLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textTitleL,
            weight: .bold,
            textStyle: .title2
        )
        titleLabel.adjustsFontForContentSizeCategory = true
        titleLabel.textAlignment = .center
        titleLabel.numberOfLines = 0

        let bodyLabel = UILabel()
        bodyLabel.translatesAutoresizingMaskIntoConstraints = false
        bodyLabel.text = BookCameraStrings.permissionBody
        bodyLabel.textColor = BookCameraTokens.textSecondary
        bodyLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textBody,
            weight: .regular,
            textStyle: .body
        )
        bodyLabel.adjustsFontForContentSizeCategory = true
        bodyLabel.textAlignment = .center
        bodyLabel.numberOfLines = 0

        openSettingsButton.title = BookCameraStrings.openSettings
        openSettingsButton.configure(
            fill: BookCameraTokens.primary,
            stroke: BookCameraTokens.primary,
            strokeWidth: 0,
            textColor: BookCameraTokens.onPrimary
        )
        openSettingsButton.setAction { [weak self] in
            self?.openAppSettings()
        }

        importPhotosButton.title = BookCameraStrings.importPhotos
        importPhotosButton.configure(
            fill: BookCameraTokens.surface,
            stroke: BookCameraTokens.border,
            strokeWidth: 1,
            textColor: BookCameraTokens.textPrimary
        )
        importPhotosButton.setAction { [weak self] in
            self?.handleImportPhotosTap()
        }

        let centerStack = UIStackView(arrangedSubviews: [
            titleLabel,
            bodyLabel,
            openSettingsButton,
            importPhotosButton,
        ])
        centerStack.translatesAutoresizingMaskIntoConstraints = false
        centerStack.axis = .vertical
        centerStack.alignment = .fill
        centerStack.spacing = BookCameraTokens.space3
        centerStack.setCustomSpacing(BookCameraTokens.space6, after: bodyLabel)

        permissionContainer.addSubview(permissionCloseButton)
        permissionContainer.addSubview(centerStack)

        let columnFills = centerStack.widthAnchor.constraint(equalToConstant: 360)
        columnFills.priority = .defaultHigh
        NSLayoutConstraint.activate([
            permissionCloseButton.leadingAnchor.constraint(
                equalTo: permissionContainer.safeAreaLayoutGuide.leadingAnchor,
                constant: BookCameraTokens.space2
            ),
            permissionCloseButton.topAnchor.constraint(
                equalTo: permissionContainer.safeAreaLayoutGuide.topAnchor,
                constant: BookCameraTokens.space1
            ),
            permissionCloseButton.widthAnchor.constraint(equalToConstant: BookCameraTokens.hit),
            permissionCloseButton.heightAnchor.constraint(equalToConstant: BookCameraTokens.hit),

            centerStack.centerYAnchor.constraint(equalTo: permissionContainer.centerYAnchor),
            centerStack.centerXAnchor.constraint(equalTo: permissionContainer.centerXAnchor),
            columnFills,
            centerStack.leadingAnchor.constraint(
                greaterThanOrEqualTo: permissionContainer.safeAreaLayoutGuide.leadingAnchor,
                constant: BookCameraTokens.space6
            ),
            centerStack.trailingAnchor.constraint(
                lessThanOrEqualTo: permissionContainer.safeAreaLayoutGuide.trailingAnchor,
                constant: -BookCameraTokens.space6
            ),
        ])
    }

    private func configureCloseButton(_ button: UIButton) {
        button.translatesAutoresizingMaskIntoConstraints = false
        let iconConfig = UIImage.SymbolConfiguration(pointSize: 18, weight: .medium)
        button.setImage(UIImage(systemName: "xmark", withConfiguration: iconConfig), for: .normal)
        button.tintColor = BookCameraTokens.textPrimary
        button.accessibilityLabel = BookCameraStrings.close
    }

    private func applyDynamicLayerColors() {
        let pill = shotFailedAtMs == nil ? BookCameraTokens.border : BookCameraTokens.danger
        let pillCg = pill.resolvedColor(with: traitCollection).cgColor
        let dangerCg = BookCameraTokens.danger.resolvedColor(with: traitCollection).cgColor
        let primaryCg = BookCameraTokens.primary.resolvedColor(with: traitCollection).cgColor

        guidancePillContainer.layer.borderColor = pillCg
        alertBanner.layer.borderColor = dangerCg
        shutterButton.layer.borderColor = primaryCg
    }

    // MARK: - Permissions

    private func evaluateInitialPermission() {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        switch status {
        case .authorized:
            showCameraUiAndStart()
        case .notDetermined:
            showPermissionDeniedUi()
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if granted {
                        self.showCameraUiAndStart()
                    } else {
                        self.showPermissionDeniedUi()
                    }
                }
            }
        case .denied, .restricted:
            showPermissionDeniedUi()
        @unknown default:
            showPermissionDeniedUi()
        }
    }

    private func showPermissionDeniedUi() {
        showingPermissionDenied = true
        setVolumeShutterEnabled(false)
        stopIntervalCapture()
        stopSession()
        cameraContainer.isHidden = true
        permissionContainer.isHidden = false
    }

    private func showCameraUiAndStart() {
        showingPermissionDenied = false
        permissionContainer.isHidden = true
        cameraContainer.isHidden = false
        setVolumeShutterEnabled(true)
        startSession()
    }

    private func openAppSettings() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
    }

    // MARK: - AVFoundation Session

    private func startSession() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            if !self.sessionConfigured {
                guard self.configureSession() else { return }
            }
            if !self.captureSession.isRunning {
                self.captureSession.startRunning()
            }
            self.applyFlashToDevice(syncUi: true)
            DispatchQueue.main.async {
                self.refreshFlashButton()
                self.installRotationCoordinatorIfAvailable()
                self.updateVideoOrientations()
            }
        }
    }

    private func stopSession() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            self.setTorchOnSessionQueue(false, syncUi: false)
            if self.captureSession.isRunning {
                self.captureSession.stopRunning()
            }
        }
    }

    private func configureSession() -> Bool {
        captureSession.beginConfiguration()
        defer { captureSession.commitConfiguration() }

        captureSession.sessionPreset = .photo

        let preferredDevice =
            AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
            ?? AVCaptureDevice.default(for: .video)
        guard let device = preferredDevice else {
            DispatchQueue.main.async { [weak self] in
                self?.showAlertBanner(title: BookCameraStrings.initError, body: "")
            }
            return false
        }

        do {
            let input = try AVCaptureDeviceInput(device: device)
            guard captureSession.canAddInput(input) else {
                DispatchQueue.main.async { [weak self] in
                    self?.showAlertBanner(title: BookCameraStrings.initError, body: "")
                }
                return false
            }
            captureSession.addInput(input)
            videoDevice = device
        } catch {
            DispatchQueue.main.async { [weak self] in
                self?.showAlertBanner(
                    title: BookCameraStrings.initError,
                    body: error.localizedDescription
                )
            }
            return false
        }

        guard captureSession.canAddOutput(photoOutput) else {
            DispatchQueue.main.async { [weak self] in
                self?.showAlertBanner(title: BookCameraStrings.initError, body: "")
            }
            return false
        }
        captureSession.addOutput(photoOutput)
        if #available(iOS 16.0, *) {
            if let cappedDim = BookCameraTuning.selectMaxPhotoDimensions(
                from: device.activeFormat.supportedMaxPhotoDimensions
            ) {
                photoOutput.maxPhotoDimensions = cappedDim
            }
        } else {
            photoOutput.isHighResolutionCaptureEnabled = true
        }
        photoOutput.maxPhotoQualityPrioritization = .quality

        videoDataOutput.videoSettings = [
            kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA),
        ]
        videoDataOutput.alwaysDiscardsLateVideoFrames = true
        videoDataOutput.setSampleBufferDelegate(self, queue: analysisQueue)
        if captureSession.canAddOutput(videoDataOutput) {
            captureSession.addOutput(videoDataOutput)
        }

        sessionConfigured = true
        return true
    }

    private func installRotationCoordinatorIfAvailable() {
        if #available(iOS 17.0, *) {
            guard rotationCoordinator == nil, let device = videoDevice else { return }
            let coordinator = AVCaptureDevice.RotationCoordinator(
                device: device,
                previewLayer: previewLayer
            )
            rotationCoordinator = coordinator
            previewRotationObservation = coordinator.observe(
                \.videoRotationAngleForHorizonLevelPreview,
                options: [.new]
            ) { [weak self] _, _ in
                DispatchQueue.main.async {
                    self?.updateVideoOrientations()
                }
            }
            captureRotationObservation = coordinator.observe(
                \.videoRotationAngleForHorizonLevelCapture,
                options: [.new]
            ) { [weak self] _, _ in
                DispatchQueue.main.async {
                    self?.updateVideoOrientations()
                }
            }
        }
    }

    private func currentInterfaceVideoOrientation() -> AVCaptureVideoOrientation {
        let interfaceOrientation = view.window?.windowScene?.interfaceOrientation ?? .portrait
        switch interfaceOrientation {
        case .landscapeLeft:
            return .landscapeLeft
        case .landscapeRight:
            return .landscapeRight
        case .portraitUpsideDown:
            return .portraitUpsideDown
        default:
            return .portrait
        }
    }

    /// Resolves capture orientation from the physical device orientation so landscape book shots
    /// stay upright even when Portrait Orientation Lock is enabled (iOS 15-16 fallback).
    private func resolveDeviceCaptureOrientation(
        fallback: AVCaptureVideoOrientation
    ) -> AVCaptureVideoOrientation {
        switch UIDevice.current.orientation {
        case .portrait:
            lastValidDeviceOrientation = .portrait
            return .portrait
        case .portraitUpsideDown:
            lastValidDeviceOrientation = .portraitUpsideDown
            return .portraitUpsideDown
        case .landscapeLeft:
            // UIDeviceOrientation.landscapeLeft (top pointing left) maps to landscapeRight video.
            lastValidDeviceOrientation = .landscapeRight
            return .landscapeRight
        case .landscapeRight:
            // UIDeviceOrientation.landscapeRight (top pointing right) maps to landscapeLeft video.
            lastValidDeviceOrientation = .landscapeLeft
            return .landscapeLeft
        default:
            // Preserve the last non-flat orientation when aiming straight down at a flat book.
            return lastValidDeviceOrientation ?? fallback
        }
    }

    private static func videoOrientationToDegrees(_ orientation: AVCaptureVideoOrientation) -> Int {
        switch orientation {
        case .landscapeRight:
            return 0
        case .portrait:
            return 90
        case .landscapeLeft:
            return 180
        case .portraitUpsideDown:
            return 270
        @unknown default:
            return 90
        }
    }

    private func updateVideoOrientations() {
        if #available(iOS 17.0, *),
           let coordinator = rotationCoordinator as? AVCaptureDevice.RotationCoordinator
        {
            let previewAngle = coordinator.videoRotationAngleForHorizonLevelPreview
            let captureAngle = coordinator.videoRotationAngleForHorizonLevelCapture

            if let previewConn = previewLayer?.connection,
               previewConn.isVideoRotationAngleSupported(previewAngle)
            {
                previewConn.videoRotationAngle = previewAngle
            }

            let previewDeg = Int(previewAngle.rounded())
            let captureDeg = Int(captureAngle.rounded())
            stateLock.lock()
            let angleChanged =
                currentPreviewAngleDeg != previewDeg || currentCaptureAngleDeg != captureDeg
            currentPreviewAngleDeg = previewDeg
            currentCaptureAngleDeg = captureDeg
            if angleChanged {
                lastFrameStateJson = nil
            }
            stateLock.unlock()

            if angleChanged {
                overlayView.clearDetection()
            }

            sessionQueue.async { [weak self] in
                guard let self else { return }
                if let videoConn = self.videoDataOutput.connection(with: .video),
                   videoConn.isVideoRotationAngleSupported(captureAngle)
                {
                    videoConn.videoRotationAngle = captureAngle
                }
                if let photoConn = self.photoOutput.connection(with: .video),
                   photoConn.isVideoRotationAngleSupported(captureAngle)
                {
                    photoConn.videoRotationAngle = captureAngle
                }
            }
            return
        }

        let previewOrientation = currentInterfaceVideoOrientation()
        let captureOrientation = resolveDeviceCaptureOrientation(fallback: previewOrientation)

        if let previewConn = previewLayer?.connection, previewConn.isVideoOrientationSupported {
            previewConn.videoOrientation = previewOrientation
        }

        let previewDeg = Self.videoOrientationToDegrees(previewOrientation)
        let captureDeg = Self.videoOrientationToDegrees(captureOrientation)
        stateLock.lock()
        let angleChanged =
            currentPreviewAngleDeg != previewDeg || currentCaptureAngleDeg != captureDeg
        currentPreviewAngleDeg = previewDeg
        currentCaptureAngleDeg = captureDeg
        if angleChanged {
            lastFrameStateJson = nil
        }
        stateLock.unlock()

        if angleChanged {
            overlayView.clearDetection()
        }

        sessionQueue.async { [weak self] in
            guard let self else { return }
            if let videoConn = self.videoDataOutput.connection(with: .video),
               videoConn.isVideoOrientationSupported
            {
                videoConn.videoOrientation = captureOrientation
            }
            if let photoConn = self.photoOutput.connection(with: .video),
               photoConn.isVideoOrientationSupported
            {
                photoConn.videoOrientation = captureOrientation
            }
        }
    }

    private func syncTorchOnResume() {
        sessionQueue.async { [weak self] in
            guard let self, self.sessionConfigured else { return }
            self.applyFlashToDevice(syncUi: true)
        }
    }

    private func applyFlashToCamera(syncUi: Bool = true) {
        sessionQueue.async { [weak self] in
            self?.applyFlashToDevice(syncUi: syncUi)
        }
    }

    private func applyFlashToDevice(syncUi: Bool = true) {
        let flashOn = readSettings().flash
        setTorchOnSessionQueue(flashOn, syncUi: syncUi)
    }

    private func setTorchEnabled(_ enabled: Bool, syncUi: Bool = false) {
        sessionQueue.async { [weak self] in
            self?.setTorchOnSessionQueue(enabled, syncUi: syncUi)
        }
    }

    private func setTorchOnSessionQueue(_ enabled: Bool, syncUi: Bool) {
        guard let device = videoDevice else {
            if syncUi && enabled {
                syncFlashStateToActual(false)
            }
            return
        }
        guard device.hasTorch else {
            if syncUi && enabled {
                syncFlashStateToActual(false)
            }
            return
        }
        let mode: AVCaptureDevice.TorchMode = enabled ? .on : .off
        if device.isTorchModeSupported(mode) {
            do {
                try device.lockForConfiguration()
                device.torchMode = mode
                device.unlockForConfiguration()
            } catch {
                // Ignore torch toggle failures on devices without torch control.
            }
        }
        if syncUi {
            let actualOn = device.hasTorch && device.torchMode == .on
            syncFlashStateToActual(actualOn)
        }
    }

    private func syncFlashStateToActual(_ actualOn: Bool) {
        var changed = false
        stateLock.lock()
        if settings.flash != actualOn {
            settings.flash = actualOn
            changed = true
        }
        stateLock.unlock()
        if changed {
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.readIsClosing() else { return }
                self.refreshFlashButton()
            }
        }
    }

    // MARK: - Live Preview Analysis

    func captureOutput(
        _ output: AVCaptureOutput,
        didOutput sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        let nowMs = monotonicNowMs()
        stateLock.lock()
        let elapsed = nowMs - lastAnalysisMs
        if elapsed < Self.analysisMinIntervalMs || isClosing {
            stateLock.unlock()
            return
        }
        lastAnalysisMs = nowMs
        let currentSettings = settings
        let prevStateJson = lastFrameStateJson
        let blocked = storageBlocked
        let busy = isCapturing || settingsOpen
        let previewDeg = currentPreviewAngleDeg
        let captureDeg = currentCaptureAngleDeg
        stateLock.unlock()

        let cwDelta = ((previewDeg - captureDeg) % 360 + 360) % 360

        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer),
              let rgb = BookCameraPixelBufferConverter.toRgbFrame(pixelBuffer: pixelBuffer)
        else {
            return
        }

        let layoutHint: ScanEngineLayoutHint
        switch currentSettings.layout {
        case BookCameraSettingsState.layoutSingle:
            layoutHint = .single
        case BookCameraSettingsState.layoutSpread:
            layoutHint = .spread
        default:
            layoutHint = .auto
        }

        let rawJson = ScanEngineBridge.detectLivePreviewRgb(
            rgb: rgb.data,
            width: UInt32(rgb.width),
            height: UInt32(rgb.height),
            layoutHint: layoutHint,
            prevStateJson: prevStateJson
        )
        guard let det = BookCameraEngineJson.parseLivePreview(rawJson) else { return }

        stateLock.lock()
        lastFrameStateJson = det.frameStateJson
        latestLiveDetection = det
        let referenceFpJson = lastCapturedPreviewFingerprintJson ?? lastFingerprintJson
        stateLock.unlock()

        var shouldAutoCapture = false
        var candidatePreviewFpJson: String?
        if currentSettings.captureMode == BookCameraSettingsState.modePageTurn
            && !blocked
            && !busy
        {
            switch pageTurnTrigger.onFrame(
                result: det,
                nowMs: nowMs,
                hasPreviousCapture: referenceFpJson != nil
            ) {
            case .none:
                break
            case .capture:
                candidatePreviewFpJson = BookCameraEngineJson.parseFingerprintDataJson(
                    ScanEngineBridge.pageFingerprintRgb(
                        rgb: rgb.data,
                        width: UInt32(rgb.width),
                        height: UInt32(rgb.height)
                    )
                )
                shouldAutoCapture = true
            case .checkDuplicateThenCapture:
                let currentPreviewFpJson = BookCameraEngineJson.parseFingerprintDataJson(
                    ScanEngineBridge.pageFingerprintRgb(
                        rgb: rgb.data,
                        width: UInt32(rgb.width),
                        height: UInt32(rgb.height)
                    )
                )
                if let referenceFpJson, let currentPreviewFpJson,
                   pageTurnTrigger.confirmAfterDuplicateCheck(
                       lastCapturedFpJson: referenceFpJson,
                       currentPreviewFpJson: currentPreviewFpJson,
                       nowMs: nowMs
                   )
                {
                    candidatePreviewFpJson = currentPreviewFpJson
                    shouldAutoCapture = true
                }
            }
        }

        DispatchQueue.main.async { [weak self] in
            guard let self, !self.readIsClosing() else { return }
            self.overlayView.updateDetection(
                detectedPages: det.pages,
                detectedSpine: det.spine,
                ready: det.guidance == "ready",
                frameWidth: rgb.width,
                frameHeight: rgb.height,
                rotationDeltaDegrees: cwDelta
            )
            self.updateGuidanceUi()
            if shouldAutoCapture {
                self.triggerCapture(.autoPageTurn, previewFpJson: candidatePreviewFpJson)
            }
        }
    }

    // MARK: - Photo Capture & Finalization

    private func triggerCapture(_ trigger: CaptureTrigger, previewFpJson: String? = nil) {
        if showingPermissionDenied || readIsClosing() {
            return
        }

        stateLock.lock()
        if isCapturing || storageBlocked || isClosing {
            stateLock.unlock()
            return
        }
        isCapturing = true
        let currentSettings = settings
        let liveSnapshot = latestLiveDetection
        stateLock.unlock()

        if !BookCameraStorageGuard.hasEnoughStorage(for: incomingDir) {
            stateLock.lock()
            storageBlocked = true
            isCapturing = false
            stateLock.unlock()
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.stopIntervalCapture()
                self.showAlertBanner(
                    title: BookCameraStrings.lowStorageTitle,
                    body: BookCameraStrings.lowStorageBody
                )
                self.refreshAllControls()
            }
            return
        }

        if trigger == .manual {
            pageTurnTrigger.onManualCapture(nowMs: monotonicNowMs())
        }

        let slot = captureWriter.allocateSlot()
        let context = CaptureContext(
            slot: slot,
            settings: currentSettings,
            liveSnapshot: liveSnapshot,
            trigger: trigger,
            previewFpJson: previewFpJson
        )

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.refreshShotControls()
            self.captureHaptic.impactOccurred()
            self.captureHaptic.prepare()
            self.overlayView.triggerCaptureFlash()
        }

        sessionQueue.async { [weak self] in
            guard let self else { return }
            guard self.captureSession.isRunning else {
                self.captureWriter.cleanupTemp(slot)
                self.reportShotFailed()
                self.releaseCapturingFlag()
                return
            }

            if let photoConn = self.photoOutput.connection(with: .video) {
                if #available(iOS 17.0, *),
                   let coordinator = self.rotationCoordinator as? AVCaptureDevice.RotationCoordinator
                {
                    let captureAngle = coordinator.videoRotationAngleForHorizonLevelCapture
                    if photoConn.isVideoRotationAngleSupported(captureAngle) {
                        photoConn.videoRotationAngle = captureAngle
                    }
                } else if photoConn.isVideoOrientationSupported {
                    self.stateLock.lock()
                    let deg = self.currentCaptureAngleDeg
                    self.stateLock.unlock()
                    let orientation: AVCaptureVideoOrientation
                    switch deg {
                    case 0: orientation = .landscapeRight
                    case 180: orientation = .landscapeLeft
                    case 270: orientation = .portraitUpsideDown
                    default: orientation = .portrait
                    }
                    photoConn.videoOrientation = orientation
                }
            }

            let photoSettings: AVCapturePhotoSettings
            if self.photoOutput.availablePhotoCodecTypes.contains(.jpeg) {
                photoSettings = AVCapturePhotoSettings(
                    format: [AVVideoCodecKey: AVVideoCodecType.jpeg]
                )
            } else {
                photoSettings = AVCapturePhotoSettings()
            }
            if #available(iOS 16.0, *) {
                let maxDims = self.photoOutput.maxPhotoDimensions
                if maxDims.width > 0 && maxDims.height > 0 {
                    photoSettings.maxPhotoDimensions = maxDims
                }
            } else {
                photoSettings.isHighResolutionPhotoEnabled =
                    self.photoOutput.isHighResolutionCaptureEnabled
            }
            photoSettings.photoQualityPrioritization =
                self.photoOutput.maxPhotoQualityPrioritization

            let desiredFlash: AVCaptureDevice.FlashMode = currentSettings.flash ? .on : .off
            if self.photoOutput.supportedFlashModes.contains(desiredFlash) {
                photoSettings.flashMode = desiredFlash
            }

            self.stateLock.lock()
            self.inFlightCaptures[photoSettings.uniqueID] = context
            self.stateLock.unlock()

            self.photoOutput.capturePhoto(with: photoSettings, delegate: self)
        }
    }

    func photoOutput(
        _ output: AVCapturePhotoOutput,
        didFinishProcessingPhoto photo: AVCapturePhoto,
        error: Error?
    ) {
        let uniqueId = photo.resolvedSettings.uniqueID
        stateLock.lock()
        let context = inFlightCaptures.removeValue(forKey: uniqueId)
        stateLock.unlock()

        guard let context else {
            releaseCapturingFlag()
            return
        }

        guard error == nil, let jpegData = photo.fileDataRepresentation(), !jpegData.isEmpty else {
            captureWriter.cleanupTemp(context.slot)
            reportShotFailed()
            releaseCapturingFlag()
            return
        }

        captureQueue.async { [weak self] in
            guard let self else { return }
            var saved = false
            defer {
                if !saved { self.reportShotFailed() }
                self.releaseCapturingFlag()
            }

            guard self.captureWriter.writeTempJpeg(jpegData, to: context.slot) else {
                self.captureWriter.cleanupTemp(context.slot)
                return
            }

            // Decode once into a downscaled upright RGB frame for both auto-layout and duplicate
            // checks instead of decoding the full-resolution JPEG twice.
            let analysisRgb = BookCameraImageDecoder.decodeDownscaledUprightRgb(jpegData: jpegData)

            // Resolve auto layout into concrete "single" or "spread" per spec sections 3 & 5.
            let (resolvedLayout, splitLine) = self.resolveLayoutForCapture(
                analysisRgb: analysisRgb,
                selectedLayout: context.settings.layout,
                liveDetection: context.liveSnapshot
            )

            // Duplicate badge applies only when this shot was triggered automatically
            // (page-turn auto or interval auto), not on manual shutter/tap/volume shots.
            let currentFpJson: String?
            if let analysisRgb {
                currentFpJson = BookCameraEngineJson.parseFingerprintDataJson(
                    ScanEngineBridge.pageFingerprintRgb(
                        rgb: analysisRgb.data,
                        width: UInt32(analysisRgb.width),
                        height: UInt32(analysisRgb.height)
                    )
                )
            } else {
                currentFpJson = nil
            }
            self.stateLock.lock()
            let prevFpJson = self.lastFingerprintJson
            self.stateLock.unlock()

            let isAutoTrigger =
                context.trigger == .autoPageTurn
                || context.trigger == .autoInterval
            let possibleDuplicate: Bool
            if isAutoTrigger, let prevFpJson, let currentFpJson {
                possibleDuplicate = BookCameraEngineJson.parseIsPossibleDuplicate(
                    ScanEngineBridge.comparePageFingerprints(
                        aJson: prevFpJson,
                        bJson: currentFpJson
                    )
                )
            } else {
                possibleDuplicate = false
            }

            guard let metaJson = BookCameraMetadataBuilder.buildSidecarJson(
                resolvedLayout: resolvedLayout,
                split: splitLine,
                fingerRemoval: context.settings.fingerRemoval,
                spreadOrder: context.settings.spreadOrder,
                possibleDuplicate: possibleDuplicate
            ) else {
                self.captureWriter.cleanupTemp(context.slot)
                return
            }

            if self.captureWriter.commit(slot: context.slot, sidecarMetaJson: metaJson) {
                saved = true
                let committedCount = self.captureWriter.countCompletedShots()
                self.stateLock.lock()
                if let currentFpJson {
                    self.lastFingerprintJson = currentFpJson
                }
                self.lastCapturedPreviewFingerprintJson =
                    context.trigger == .autoPageTurn ? context.previewFpJson : nil
                self.lastFrameStateJson = nil
                self.capturedCount = committedCount
                self.stateLock.unlock()
                self.pageTurnTrigger.onCaptureCommitted(nowMs: self.monotonicNowMs())

                let thumbnail = BookCameraImageDecoder.thumbnail(jpegData: jpegData)
                DispatchQueue.main.async { [weak self] in
                    guard let self, !self.readIsClosing() else { return }
                    if let thumbnail { self.lastShotImage.image = UIImage(cgImage: thumbnail) }
                    self.clearShotFailedIfSeen()
                    self.refreshShotControls()
                    self.refreshIntervalActionButton()
                    self.updateGuidanceUi()
                }
            }
        }
    }

    func photoOutput(
        _ output: AVCapturePhotoOutput,
        didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings,
        error: Error?
    ) {
        // Safety net if capture aborted before `didFinishProcessingPhoto` was invoked.
        stateLock.lock()
        let leftover = inFlightCaptures.removeValue(forKey: resolvedSettings.uniqueID)
        stateLock.unlock()
        if let leftover {
            captureWriter.cleanupTemp(leftover.slot)
            reportShotFailed()
            releaseCapturingFlag()
        }
    }

    /// Someone who turns pages and lets the camera capture does not watch the screen: a lost page
    /// is felt as well as shown.
    private func reportShotFailed() {
        DispatchQueue.main.async { [weak self] in
            guard let self, !self.readIsClosing() else { return }
            self.shotFailedAtMs = self.monotonicNowMs()
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            self.updateGuidanceUi()
        }
    }

    private func clearShotFailedIfSeen() {
        guard let at = shotFailedAtMs, monotonicNowMs() - at >= Self.shotFailedMinMs else { return }
        shotFailedAtMs = nil
    }

    private func loadLastShotThumbnail() {
        captureQueue.async { [weak self] in
            guard let url = self?.captureWriter.lastCompletedShot(),
                  let data = try? Data(contentsOf: url),
                  let thumbnail = BookCameraImageDecoder.thumbnail(jpegData: data)
            else { return }
            DispatchQueue.main.async {
                guard let self, self.lastShotImage.image == nil else { return }
                self.lastShotImage.image = UIImage(cgImage: thumbnail)
            }
        }
    }

    private func resolveLayoutForCapture(
        analysisRgb: BookCameraRgbFrame?,
        selectedLayout: String,
        liveDetection: BookCameraLivePreviewResult?
    ) -> (String, BookCameraNormalizedSpine?) {
        switch selectedLayout {
        case BookCameraSettingsState.layoutSingle:
            return (BookCameraSettingsState.layoutSingle, nil)
        case BookCameraSettingsState.layoutSpread:
            return (BookCameraSettingsState.layoutSpread, liveDetection?.spine)
        default:
            if let analysisRgb,
               let classified = BookCameraEngineJson.parseClassifyLayout(
                   ScanEngineBridge.classifyPageLayoutRgb(
                       rgb: analysisRgb.data,
                       width: UInt32(analysisRgb.width),
                       height: UInt32(analysisRgb.height)
                   )
               )
            {
                return (classified.layout, classified.spine)
            }
            let fallbackLayout =
                liveDetection?.detectedLayout ?? BookCameraSettingsState.layoutSpread
            return (fallbackLayout, liveDetection?.spine)
        }
    }

    // MARK: - Interval Capture

    private func handleIntervalActionTap() {
        guard !readStorageBlocked() else { return }
        let currentInterval = readSettings().intervalSec
        if !intervalRunning {
            intervalRunning = true
            intervalPaused = false
            intervalRemainingSec = currentInterval
            startIntervalTimer()
        } else if !intervalPaused {
            pauseIntervalCapture()
        } else {
            intervalPaused = false
            startIntervalTimer()
        }
        refreshAllControls()
    }

    private func startIntervalTimer() {
        intervalTimer?.invalidate()
        intervalTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            self?.handleIntervalTick()
        }
    }

    private func handleIntervalTick() {
        guard intervalRunning, !intervalPaused, !readStorageBlocked(), !readIsClosing() else {
            return
        }
        if readSettingsOpen() { return }
        if intervalRemainingSec <= 1 {
            intervalRemainingSec = readSettings().intervalSec
            updateGuidanceUi()
            triggerCapture(.autoInterval)
        } else {
            intervalRemainingSec -= 1
            updateGuidanceUi()
        }
    }

    private func pauseIntervalCapture() {
        intervalPaused = true
        intervalTimer?.invalidate()
        intervalTimer = nil
        refreshAllControls()
    }

    private func stopIntervalCapture() {
        intervalRunning = false
        intervalPaused = false
        intervalRemainingSec = readSettings().intervalSec
        intervalTimer?.invalidate()
        intervalTimer = nil
    }

    // MARK: - Controls & Settings Updates

    @objc private func handleFlashTap() {
        updateSettings { $0.flash.toggle() }
        // Flash is intentionally never persisted (spec section 5.2).
        applyFlashToCamera()
        refreshFlashButton()
    }

    private func refreshAllControls() {
        refreshShotControls()
        refreshFlashButton()
        refreshSettingsLine()
        refreshIntervalActionButton()
        updateGuidanceUi()
    }

    private func refreshShotControls() {
        let count = readCapturedCount()
        let hasShots = count > 0
        countLabel.text = BookCameraStrings.capturedCount(count)
        lastShotStack.isHidden = !hasShots
        doneButton.isHidden = !hasShots
        doneButton.isEnabled = !readIsCapturingOrClosing()
        // [Close] keeps the shots too; without this it sounds like throwing them away
        closeButton.accessibilityLabel =
            hasShots ? BookCameraStrings.closeKept(count) : BookCameraStrings.close
    }

    private func refreshFlashButton() {
        let on = readSettings().flash
        flashButton.isHidden = !(videoDevice?.hasTorch ?? true)
        flashButton.setImage(
            UIImage(
                systemName: on ? "bolt.fill" : "bolt.slash",
                withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .medium)
            ),
            for: .normal
        )
        let state = on ? BookCameraStrings.on : BookCameraStrings.off
        flashButton.accessibilityLabel = "\(BookCameraStrings.flashLabel): \(state)"
    }

    private func refreshSettingsLine() {
        let current = readSettings()
        let layout: String
        switch current.layout {
        case BookCameraSettingsState.layoutSingle: layout = BookCameraStrings.layoutSingle
        case BookCameraSettingsState.layoutAuto: layout = BookCameraStrings.layoutAuto
        default: layout = BookCameraStrings.layoutSpread
        }
        let mode: String
        switch current.captureMode {
        case BookCameraSettingsState.modeInterval:
            mode = BookCameraStrings.intervalEvery(current.intervalSec)
        case BookCameraSettingsState.modeManual: mode = BookCameraStrings.modeManual
        default: mode = BookCameraStrings.modePageTurn
        }
        settingsButton.title = "\(layout) · \(mode)"
        settingsButton.accessibilityLabel = "\(BookCameraStrings.settings): \(layout) · \(mode)"
    }

    private func refreshIntervalActionButton() {
        let show = readSettings().captureMode == BookCameraSettingsState.modeInterval
        intervalActionButton.isHidden = !show
        if !show { return }
        if !intervalRunning {
            intervalActionButton.title = BookCameraStrings.intervalStart
        } else if intervalPaused {
            intervalActionButton.title = BookCameraStrings.intervalResume
        } else {
            intervalActionButton.title = BookCameraStrings.intervalPause
        }
        // one filled button at a time: [Done] is the filled one once there are shots
        let primary = !intervalRunning && readCapturedCount() == 0
        intervalActionButton.configure(
            fill: primary ? BookCameraTokens.primary : BookCameraTokens.surface,
            stroke: primary ? BookCameraTokens.primary : BookCameraTokens.border,
            strokeWidth: primary ? 0 : 1,
            textColor: primary ? BookCameraTokens.onPrimary : BookCameraTokens.textPrimary
        )
    }

    private func updateGuidanceUi() {
        if shotFailedAtMs != nil {
            showGuidance(BookCameraStrings.shotFailed, alert: true)
            return
        }
        let current = readSettings()
        if current.captureMode == BookCameraSettingsState.modeInterval
            && intervalRunning
            && !intervalPaused
        {
            showGuidance(BookCameraStrings.intervalCountdown(intervalRemainingSec), spoken: false)
            return
        }

        let pageTurn = current.captureMode == BookCameraSettingsState.modePageTurn
        if pageTurn && pageTurnTrigger.isWaitingForTurn {
            showGuidance(BookCameraStrings.guideTurnPage)
            return
        }
        switch readLatestLiveDetection()?.guidance {
        case "move-farther":
            showGuidance(BookCameraStrings.guideMoveFarther)
        case "move-closer":
            showGuidance(BookCameraStrings.guideMoveCloser)
        case "hold-steady":
            showGuidance(BookCameraStrings.guideHoldSteady)
        case "ready":
            let found = BookCameraStrings.guideReady
            showGuidance(
                pageTurn && !readStorageBlocked()
                    ? "\(found) · \(BookCameraStrings.guideReadyAuto)" : found
            )
        default:
            showGuidance(BookCameraStrings.guidePlaceBook)
        }
    }

    /// Called for every analyzed frame: touches the pill only when its words change.
    private func showGuidance(_ text: String, alert: Bool = false, spoken: Bool = true) {
        guard guidancePillLabel.text != text else { return }
        guidancePillLabel.text = text
        guidancePillLabel.textColor = alert ? BookCameraTokens.danger : BookCameraTokens.textPrimary
        applyDynamicLayerColors()
        if spoken { UIAccessibility.post(notification: .announcement, argument: text) }
    }

    /// The user may have freed space in another app: measure again instead of staying blocked.
    private func liftStorageBlockIfFreed() {
        guard readStorageBlocked(), BookCameraStorageGuard.hasEnoughStorage(for: incomingDir) else {
            return
        }
        stateLock.lock()
        storageBlocked = false
        stateLock.unlock()
        // A camera error shown since then uses the same banner and stays.
        if alertTitleLabel.text == BookCameraStrings.lowStorageTitle {
            alertBanner.isHidden = true
        }
        refreshAllControls()
    }

    private func showAlertBanner(title: String, body: String) {
        alertTitleLabel.text = title
        alertBodyLabel.text = body
        alertBodyLabel.isHidden = body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        alertBanner.isHidden = false
    }

    // MARK: - Actions & Dismissal

    @objc private func handlePreviewTap() {
        triggerCapture(.manual)
    }

    @objc private func handleShutterTap() {
        triggerCapture(.manual)
    }

    @objc private func handleCloseTap() {
        let count = readCapturedCount()
        finishWithOutcome(.finished(capturedCount: count, cancelled: count == 0))
    }

    private func handleDoneTap() {
        let count = readCapturedCount()
        finishWithOutcome(.finished(capturedCount: count, cancelled: count == 0))
    }

    @objc private func handlePermissionCloseTap() {
        finishWithOutcome(.finished(capturedCount: 0, cancelled: true))
    }

    private func handleImportPhotosTap() {
        finishWithOutcome(.importPhotos)
    }

    private func finishWithOutcome(_ outcome: BookCameraCompletion) {
        stateLock.lock()
        if isClosing {
            stateLock.unlock()
            return
        }
        isClosing = true
        let waitingForCapture = isCapturing || !inFlightCaptures.isEmpty
        if waitingForCapture {
            pendingCompletionOutcome = outcome
        }
        stateLock.unlock()

        setVolumeShutterEnabled(false)
        stopIntervalCapture()
        refreshShotControls()

        if waitingForCapture {
            // Defer stopping the capture session until the in-flight photo callback and atomic
            // commit finish so the last captured page is never dropped.
            return
        }
        completeDismissal(outcome)
    }

    private func completeDismissal(_ outcome: BookCameraCompletion) {
        stopSession()

        let finalize: () -> Void = {
            UIApplication.shared.isIdleTimerDisabled = self.previousIdleTimerDisabled
            let finalCount = self.captureWriter.countCompletedShots()
            self.stateLock.lock()
            self.capturedCount = finalCount
            self.stateLock.unlock()

            let resolvedOutcome: BookCameraCompletion
            switch outcome {
            case .importPhotos:
                resolvedOutcome = .importPhotos
            case .finished(_, let explicitCancel):
                resolvedOutcome = .finished(
                    capturedCount: finalCount,
                    cancelled: finalCount > 0 ? false : explicitCancel
                )
            }
            self.dismiss(animated: true) {
                self.onComplete(resolvedOutcome)
            }
        }
        captureQueue.async {
            DispatchQueue.main.async(execute: finalize)
        }
    }

    // MARK: - Locked State Accessors

    private func readSettings() -> BookCameraSettingsState {
        stateLock.lock()
        defer { stateLock.unlock() }
        return settings
    }

    private func updateSettings(_ mutate: (inout BookCameraSettingsState) -> Void) {
        stateLock.lock()
        mutate(&settings)
        stateLock.unlock()
    }

    private func readCapturedCount() -> Int {
        stateLock.lock()
        defer { stateLock.unlock() }
        return capturedCount
    }

    private func readStorageBlocked() -> Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return storageBlocked
    }

    private func readIsClosing() -> Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return isClosing
    }

    private func readIsCapturingOrClosing() -> Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return isCapturing || isClosing
    }

    private func readLatestLiveDetection() -> BookCameraLivePreviewResult? {
        stateLock.lock()
        defer { stateLock.unlock() }
        return latestLiveDetection
    }

    private func releaseCapturingFlag() {
        stateLock.lock()
        lastFrameStateJson = nil
        isCapturing = false
        let deferredOutcome: BookCameraCompletion?
        if isClosing && inFlightCaptures.isEmpty {
            deferredOutcome = pendingCompletionOutcome
            pendingCompletionOutcome = nil
        } else {
            deferredOutcome = nil
        }
        stateLock.unlock()

        if let deferredOutcome {
            DispatchQueue.main.async { [weak self] in
                self?.completeDismissal(deferredOutcome)
            }
        } else {
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.readIsClosing() else { return }
                self.refreshShotControls()
            }
        }
    }

    private func monotonicNowMs() -> Int64 {
        return Int64((ProcessInfo.processInfo.systemUptime * 1000.0).rounded())
    }
}
