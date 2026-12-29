package com.ieumoffice.mobile.plugin

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Outline
import android.hardware.display.DisplayManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.util.Size
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.OrientationEventListener
import android.view.Surface
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.core.TorchState
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Full-screen CameraX book scanning Activity (spec section 5).
 *
 * Streams live preview frames directly into the single on-device Rust `scan-engine` via
 * [ScanEngineNative] for real-time page boundary/spine overlays, guidance hints, page-turn
 * auto-capture, automatic single/spread layout classification, and duplicate detection.
 * Each captured original is written atomically straight into the draft's `incoming/` directory
 * alongside a `<stem>.meta.json` sidecar so completed shots survive app termination.
 */
class BookCameraActivity : AppCompatActivity() {
    companion object {
        const val EXTRA_DRAFT_ID = "ieum_book_camera_draft_id"
        const val EXTRA_INCOMING_DIR = "ieum_book_camera_incoming_dir"
        const val EXTRA_INIT_LAYOUT = "ieum_book_camera_init_layout"
        const val EXTRA_INIT_CAPTURE_MODE = "ieum_book_camera_init_capture_mode"
        const val EXTRA_INIT_INTERVAL_SEC = "ieum_book_camera_init_interval_sec"
        const val EXTRA_INIT_FINGER_REMOVAL = "ieum_book_camera_init_finger_removal"
        const val EXTRA_INIT_SPREAD_ORDER = "ieum_book_camera_init_spread_order"

        const val EXTRA_CAPTURED_COUNT = "ieum_book_camera_captured_count"
        const val EXTRA_CANCELLED = "ieum_book_camera_cancelled"

        /** Result code returned when the user chooses [Import from photos] on the permission screen. */
        const val RESULT_IMPORT_PHOTOS = Activity.RESULT_FIRST_USER + 1

        private const val STATE_LAST_FINGERPRINT_JSON = "ieum_book_camera_last_fingerprint"
        private const val ANALYSIS_MIN_INTERVAL_MS = BookCameraTuning.ANALYSIS_MIN_INTERVAL_MS

        /** The controls stand in a column this wide beside the picture when the device lies down. */
        private const val SIDE_DOCK_DP = 232f

        private const val PERMISSION_COLUMN_DP = 360f

        /** A shot that was not saved stays on screen at least this long, and until the next good one. */
        private const val SHOT_FAILED_MIN_MS = 6000L
    }

    private enum class CaptureTrigger {
        MANUAL,
        AUTO_PAGE_TURN,
        AUTO_INTERVAL,
    }

    private lateinit var incomingDir: File
    private lateinit var captureWriter: AtomicCaptureWriter
    private var settings: BookCameraSettingsState = BookCameraSettingsState()

    private val mainHandler = Handler(Looper.getMainLooper())
    private val analysisExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val captureExecutor: ExecutorService = Executors.newSingleThreadExecutor()

    private val capturedCount = AtomicInteger(0)
    private val isCapturing = AtomicBoolean(false)
    private val finishRequested = AtomicBoolean(false)
    private val storageBlocked = AtomicBoolean(false)
    @Volatile private var pendingFinishExplicitCancel: Boolean? = null

    private val pageTurnTrigger = PageTurnTrigger()
    @Volatile private var lastFrameStateJson: String? = null
    @Volatile private var latestLiveDetection: LivePreviewResult? = null
    @Volatile private var lastAnalysisMs: Long = 0L
    @Volatile private var lastFingerprintJson: String? = null
    @Volatile private var lastCapturedPreviewFingerprintJson: String? = null

    private var cameraProvider: ProcessCameraProvider? = null
    private var boundCamera: Camera? = null
    private var imageCapture: ImageCapture? = null
    private var imageAnalysis: ImageAnalysis? = null

    private var displayManager: DisplayManager? = null
    private var displayListener: DisplayManager.DisplayListener? = null
    private var orientationListener: OrientationEventListener? = null
    @Volatile private var displayRotation: Int = Surface.ROTATION_0
    @Volatile private var sensorRotation: Int? = null
    @Volatile private var currentTargetRotation: Int = Surface.ROTATION_0

    private var intervalRunning: Boolean = false
    private var intervalPaused: Boolean = false
    private var intervalRemainingSec: Int = BookCameraSettingsState.DEFAULT_INTERVAL_SEC

    /** Nothing is captured by itself while the settings are open over the picture. */
    @Volatile private var settingsOpen: Boolean = false
    private var settingsSheet: BookCameraSettingsSheet? = null
    private var shotFailedAtMs: Long? = null
    private var barInsets: Insets = Insets.NONE
    private var showingPermissionDenied: Boolean = false

    // Root views
    private lateinit var rootFrame: FrameLayout
    private lateinit var cameraContainer: LinearLayout
    private lateinit var permissionContainer: LinearLayout
    private lateinit var topBar: LinearLayout
    private lateinit var permissionColumn: ScrollView
    private lateinit var stage: LinearLayout
    private lateinit var dockScroll: ScrollView
    private lateinit var bottomDock: LinearLayout

    // Camera UI widgets
    private lateinit var previewContainer: FrameLayout
    private lateinit var previewView: PreviewView
    private lateinit var overlayView: BookCameraOverlayView
    private lateinit var closeButton: ImageButton
    private lateinit var flashButton: ImageButton
    private lateinit var guidancePill: TextView
    private lateinit var alertBanner: LinearLayout
    private lateinit var alertTitleText: TextView
    private lateinit var alertBodyText: TextView

    // Dock: the settings line, then the last shot, the shutter and [Done]
    private lateinit var settingsRow: LinearLayout
    private lateinit var settingsButton: LinearLayout
    private lateinit var settingsText: TextView
    private lateinit var intervalActionButton: TextView
    private lateinit var shutterRow: LinearLayout
    private lateinit var lastShotCell: LinearLayout
    private lateinit var lastShotImage: ImageView
    private lateinit var countText: TextView
    private lateinit var shutterButton: View
    private lateinit var doneCell: FrameLayout
    private lateinit var doneButton: TextView

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            showCameraUiAndStart()
        } else {
            showPermissionDeniedUi()
        }
    }

    private val intervalTickRunnable = object : Runnable {
        override fun run() {
            if (!intervalRunning || intervalPaused || storageBlocked.get() || isFinishing) {
                return
            }
            if (settingsOpen) {
                mainHandler.postDelayed(this, 1000L)
                return
            }
            if (intervalRemainingSec <= 1) {
                intervalRemainingSec = settings.intervalSec
                updateGuidanceUi()
                triggerCapture(CaptureTrigger.AUTO_INTERVAL)
                mainHandler.postDelayed(this, 1000L)
            } else {
                intervalRemainingSec -= 1
                updateGuidanceUi()
                mainHandler.postDelayed(this, 1000L)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        applySystemBarAppearance()

        val incomingPath = intent.getStringExtra(EXTRA_INCOMING_DIR).orEmpty()
        if (incomingPath.isBlank()) {
            setResult(Activity.RESULT_CANCELED)
            finish()
            return
        }
        incomingDir = File(incomingPath)
        captureWriter = AtomicCaptureWriter(incomingDir)
        // Restore committed count from incoming/ so dark-mode or locale recreation never resets to 0.
        capturedCount.set(captureWriter.countCompletedShots())
        lastFingerprintJson = savedInstanceState?.getString(STATE_LAST_FINGERPRINT_JSON)

        val fallback = BookCameraSettingsState(
            layout = BookCameraSettingsState.normalizeLayout(intent.getStringExtra(EXTRA_INIT_LAYOUT)),
            captureMode = BookCameraSettingsState.normalizeCaptureMode(
                intent.getStringExtra(EXTRA_INIT_CAPTURE_MODE),
            ),
            intervalSec = BookCameraSettingsState.normalizeIntervalSec(
                intent.getIntExtra(EXTRA_INIT_INTERVAL_SEC, BookCameraSettingsState.DEFAULT_INTERVAL_SEC),
            ),
            fingerRemoval = intent.getBooleanExtra(EXTRA_INIT_FINGER_REMOVAL, true),
            spreadOrder = BookCameraSettingsState.normalizeSpreadOrder(
                intent.getStringExtra(EXTRA_INIT_SPREAD_ORDER),
            ),
            flash = false,
        )
        settings = BookCameraPrefs.load(this, fallback)
        intervalRemainingSec = settings.intervalSec

        buildViews()
        setContentView(rootFrame)
        applyWindowInsets()
        setupRotationTrackers()
        refreshAllControls()
        if (capturedCount.get() > 0) loadLastShotThumbnail()

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    finishWithCaptures(explicitCancel = capturedCount.get() == 0)
                }
            },
        )

        if (hasCameraPermission()) {
            showCameraUiAndStart()
        } else {
            // Show permission screen underneath while the system permission prompt is presented.
            showPermissionDeniedUi()
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        lastFingerprintJson?.let { outState.putString(STATE_LAST_FINGERPRINT_JSON, it) }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applySystemBarAppearance()
        applyDockLayout()
        // its width and height were taken from the old window
        if (settingsOpen) {
            settingsSheet?.dismiss()
            openSettings()
        }
        refreshDisplayRotationAndTargets()
    }

    override fun onResume() {
        super.onResume()
        orientationListener?.enable()
        refreshDisplayRotationAndTargets()
        liftStorageBlockIfFreed()
        if (showingPermissionDenied && hasCameraPermission()) {
            showCameraUiAndStart()
        } else if (!showingPermissionDenied && boundCamera != null) {
            syncTorchOnResume()
        }
    }

    override fun onPause() {
        super.onPause()
        orientationListener?.disable()
        if (intervalRunning && !intervalPaused) {
            pauseIntervalCapture()
        }
        setTorchEnabled(false, syncUiOnFailure = false)
    }

    override fun onDestroy() {
        settingsSheet?.dismiss()
        stopIntervalCapture()
        teardownRotationTrackers()
        mainHandler.removeCallbacksAndMessages(null)
        setTorchEnabled(false, syncUiOnFailure = false)
        cameraProvider?.unbindAll()
        analysisExecutor.shutdownNow()
        captureExecutor.shutdown()
        super.onDestroy()
    }

    private fun setupRotationTrackers() {
        displayRotation = queryDisplayRotation()
        currentTargetRotation = resolveEffectiveTargetRotation()

        val dm = getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager
        displayManager = dm
        if (dm != null) {
            val listener = object : DisplayManager.DisplayListener {
                override fun onDisplayAdded(displayId: Int) = Unit
                override fun onDisplayRemoved(displayId: Int) = Unit
                override fun onDisplayChanged(displayId: Int) {
                    refreshDisplayRotationAndTargets()
                }
            }
            displayListener = listener
            dm.registerDisplayListener(listener, mainHandler)
        }

        val listener = object : OrientationEventListener(this) {
            override fun onOrientationChanged(orientation: Int) {
                if (orientation == ORIENTATION_UNKNOWN) return
                val mapped = when (orientation) {
                    in 45 until 135 -> Surface.ROTATION_270
                    in 135 until 225 -> Surface.ROTATION_180
                    in 225 until 315 -> Surface.ROTATION_90
                    else -> Surface.ROTATION_0
                }
                if (sensorRotation != mapped) {
                    sensorRotation = mapped
                    updateTargetRotations()
                }
            }
        }
        if (listener.canDetectOrientation()) {
            orientationListener = listener
            listener.enable()
        }
    }

    private fun teardownRotationTrackers() {
        orientationListener?.disable()
        orientationListener = null
        val dm = displayManager
        val listener = displayListener
        if (dm != null && listener != null) {
            dm.unregisterDisplayListener(listener)
        }
        displayListener = null
        displayManager = null
    }

    private fun queryDisplayRotation(): Int {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                display?.rotation ?: Surface.ROTATION_0
            } else {
                @Suppress("DEPRECATION")
                windowManager.defaultDisplay?.rotation ?: Surface.ROTATION_0
            }
        } catch (_: Exception) {
            Surface.ROTATION_0
        }
    }

    private fun isAutoRotateEnabled(): Boolean {
        return try {
            Settings.System.getInt(contentResolver, Settings.System.ACCELEROMETER_ROTATION, 1) != 0
        } catch (_: Exception) {
            true
        }
    }

    private fun resolveEffectiveTargetRotation(): Int {
        // When the display itself is rotated (auto-rotate on, tablet landscape, or explicit user
        // rotation), follow the display. When rotation lock keeps the display at ROTATION_0, follow
        // the physical orientation sensor so landscape book captures are still upright.
        val disp = displayRotation
        if (disp != Surface.ROTATION_0 || isAutoRotateEnabled()) {
            return disp
        }
        return sensorRotation ?: disp
    }

    private fun refreshDisplayRotationAndTargets() {
        val nextDisplay = queryDisplayRotation()
        val displayChanged = nextDisplay != displayRotation
        displayRotation = nextDisplay
        updateTargetRotations(forceOverlayReset = displayChanged)
    }

    private fun updateTargetRotations(forceOverlayReset: Boolean = false) {
        val nextTarget = resolveEffectiveTargetRotation()
        val targetChanged = nextTarget != currentTargetRotation
        currentTargetRotation = nextTarget
        imageCapture?.targetRotation = nextTarget
        imageAnalysis?.targetRotation = nextTarget
        if (targetChanged || forceOverlayReset) {
            lastFrameStateJson = null
            if (::overlayView.isInitialized) {
                overlayView.clearDetection()
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (
            !showingPermissionDenied &&
            (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)
        ) {
            if (event?.repeatCount == 0) {
                triggerCapture(CaptureTrigger.MANUAL)
            }
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun hasCameraPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED

    private fun applySystemBarAppearance() {
        val isNight = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = !isNight
        controller.isAppearanceLightNavigationBars = !isNight
    }

    private fun applyWindowInsets() {
        // The base spacing is there from the start: on some devices no insets are ever reported.
        applyDockLayout()
        ViewCompat.setOnApplyWindowInsetsListener(rootFrame) { _, windowInsets ->
            barInsets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            applyDockLayout()
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(rootFrame)
    }

    private fun isLyingDown(): Boolean =
        resources.configuration.screenWidthDp > resources.configuration.screenHeightDp

    /** Puts the controls under the picture, or in a column at its end when the device lies down. */
    private fun applyDockLayout() {
        val side = isLyingDown()
        val match = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val insets = barInsets
        val space2 = dimenPx(R.dimen.ieum_token_space_2)
        val space3 = dimenPx(R.dimen.ieum_token_space_3)
        val space4 = dimenPx(R.dimen.ieum_token_space_4)
        val space5 = dimenPx(R.dimen.ieum_token_space_5)
        val space6 = dimenPx(R.dimen.ieum_token_space_6)

        topBar.setPadding(space2 + insets.left, insets.top, space2 + insets.right, 0)
        permissionContainer.setPadding(
            space6 + insets.left,
            insets.top,
            space6 + insets.right,
            space6 + insets.bottom,
        )
        val room = dpToPx(resources.configuration.screenWidthDp.toFloat()) -
            2 * space6 - insets.left - insets.right
        permissionColumn.layoutParams =
            LinearLayout.LayoutParams(minOf(room, dpToPx(PERMISSION_COLUMN_DP)), 0, 1f)

        // the bar on the side of the column belongs to the column, the others to the picture
        val rtl = resources.configuration.layoutDirection == View.LAYOUT_DIRECTION_RTL
        val dockLeft = if (!side || rtl) insets.left else 0
        val dockRight = if (!side || !rtl) insets.right else 0
        bottomDock.setPadding(
            space4 + dockLeft,
            if (side) space4 else space3,
            space4 + dockRight,
            space4 + insets.bottom,
        )
        previewContainer.setPadding(
            if (side && !rtl) insets.left else 0,
            0,
            if (side && rtl) insets.right else 0,
            if (side) insets.bottom else 0,
        )

        stage.orientation = if (side) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
        previewContainer.layoutParams =
            if (side) LinearLayout.LayoutParams(0, match, 1f)
            else LinearLayout.LayoutParams(match, 0, 1f)
        dockScroll.layoutParams =
            if (side) {
                LinearLayout.LayoutParams(dpToPx(SIDE_DOCK_DP) + dockLeft + dockRight, match)
            } else {
                LinearLayout.LayoutParams(match, wrap)
            }

        settingsRow.orientation = if (side) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
        settingsButton.layoutParams =
            if (side) LinearLayout.LayoutParams(match, wrap)
            else LinearLayout.LayoutParams(0, match, 1f)
        intervalActionButton.layoutParams = LinearLayout.LayoutParams(if (side) match else wrap, wrap)
            .apply {
                if (side) topMargin = space2 else marginStart = space2
            }

        shutterRow.orientation = if (side) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
        shutterRow.layoutParams =
            if (side) LinearLayout.LayoutParams(match, 0, 1f)
            else LinearLayout.LayoutParams(match, wrap)
        (shutterRow.layoutParams as LinearLayout.LayoutParams).topMargin = space3
        lastShotCell.layoutParams =
            if (side) LinearLayout.LayoutParams(wrap, wrap) else LinearLayout.LayoutParams(0, wrap, 1f)
        val shutterSize = dpToPx(64f)
        shutterButton.layoutParams = LinearLayout.LayoutParams(shutterSize, shutterSize).apply {
            if (side) setMargins(0, space5, 0, space5) else setMargins(space3, 0, space3, 0)
        }
        doneCell.layoutParams =
            if (side) LinearLayout.LayoutParams(match, wrap) else LinearLayout.LayoutParams(0, wrap, 1f)
        doneButton.layoutParams = FrameLayout.LayoutParams(
            if (side) match else wrap,
            wrap,
            Gravity.END or Gravity.CENTER_VERTICAL,
        )
    }

    private fun buildViews() {
        rootFrame = FrameLayout(this).apply {
            setBackgroundColor(tokenColor(R.color.ieum_token_surface))
        }

        // 1. Live camera container
        cameraContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        topBar = buildTopBar()
        cameraContainer.addView(topBar)

        previewContainer = buildPreviewContainer()
        bottomDock = buildBottomDock()
        // scrolls only when the words are too large for the height
        dockScroll = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(tokenColor(R.color.ieum_token_surface))
            addView(bottomDock)
        }
        stage = LinearLayout(this).apply {
            addView(previewContainer)
            addView(dockScroll)
        }
        cameraContainer.addView(
            stage,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f),
        )

        // 2. Permission denied view (spec section 5.1)
        permissionContainer = buildPermissionDeniedView()
        permissionContainer.visibility = View.GONE

        rootFrame.addView(cameraContainer)
        rootFrame.addView(permissionContainer)
    }

    private fun buildTopBar(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dimenPx(R.dimen.ieum_token_appbar_h)
            setBackgroundColor(tokenColor(R.color.ieum_token_surface))
        }
        val hit = dimenPx(R.dimen.ieum_token_hit)

        closeButton = plainIconButton(
            R.drawable.ieum_ic_camera_close,
            getString(R.string.ieum_book_camera_close),
        ) { finishWithCaptures(explicitCancel = capturedCount.get() == 0) }
        bar.addView(closeButton, LinearLayout.LayoutParams(hit, hit))

        bar.addView(
            tokenText(R.dimen.ieum_token_text_title_m, bold = true).apply {
                text = getString(R.string.ieum_book_camera_title)
                gravity = Gravity.CENTER
                ViewCompat.setAccessibilityHeading(this, true)
            },
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
        )

        flashButton = plainIconButton(
            R.drawable.ieum_ic_camera_flash_off,
            getString(R.string.ieum_book_camera_flash_label),
        ) {
            settings = settings.copy(flash = !settings.flash)
            // Flash is intentionally never persisted (spec section 5.2).
            applyFlashToCamera(syncUiOnFailure = true)
            refreshFlashButton()
        }
        bar.addView(flashButton, LinearLayout.LayoutParams(hit, hit))
        return bar
    }

    private fun buildPreviewContainer(): FrameLayout {
        val container = FrameLayout(this).apply {
            setBackgroundColor(tokenColor(R.color.ieum_token_camera_canvas))
            isClickable = true
            isFocusable = true
            contentDescription = getString(R.string.ieum_book_camera_shutter)
            setOnClickListener {
                triggerCapture(CaptureTrigger.MANUAL)
            }
        }

        previewView = PreviewView(this).apply {
            scaleType = PreviewView.ScaleType.FIT_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }
        container.addView(previewView)

        overlayView = BookCameraOverlayView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }
        container.addView(overlayView)

        guidancePill = tokenText(R.dimen.ieum_token_text_body_s, bold = true).apply {
            gravity = Gravity.CENTER
            setPadding(
                dimenPx(R.dimen.ieum_token_space_4),
                dimenPx(R.dimen.ieum_token_space_2),
                dimenPx(R.dimen.ieum_token_space_4),
                dimenPx(R.dimen.ieum_token_space_2),
            )
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.CENTER_HORIZONTAL,
            ).apply {
                topMargin = dimenPx(R.dimen.ieum_token_space_3)
                marginStart = dimenPx(R.dimen.ieum_token_space_4)
                marginEnd = dimenPx(R.dimen.ieum_token_space_4)
            }
        }
        container.addView(guidancePill)

        alertBanner = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            background = tokenShape(
                R.color.ieum_token_surface,
                R.color.ieum_token_danger,
                dimenPx(R.dimen.ieum_token_selected_ring_w),
                R.dimen.ieum_token_radius_card,
            )
            val pad = dimenPx(R.dimen.ieum_token_space_3)
            setPadding(pad, pad, pad, pad)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM,
            ).apply {
                val m = dimenPx(R.dimen.ieum_token_space_3)
                setMargins(m, 0, m, m)
            }
        }
        alertTitleText =
            tokenText(R.dimen.ieum_token_text_body_s, R.color.ieum_token_danger, bold = true)
        alertBodyText = tokenText(R.dimen.ieum_token_text_caption, R.color.ieum_token_text_secondary)
        alertBanner.addView(alertTitleText)
        alertBanner.addView(alertBodyText)
        container.addView(alertBanner)

        return container
    }

    private fun buildBottomDock(): LinearLayout {
        settingsText = tokenText(R.dimen.ieum_token_text_body_s, bold = true)
        settingsButton = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dimenPx(R.dimen.ieum_token_hit)
            val h = dimenPx(R.dimen.ieum_token_space_4)
            val v = dimenPx(R.dimen.ieum_token_space_2)
            setPadding(h, v, h, v)
            background = tokenShape(R.color.ieum_token_surface, R.color.ieum_token_border)
            isFocusable = true
            addView(ImageView(context).apply { setImageResource(R.drawable.ieum_ic_camera_settings) })
            addView(
                settingsText,
                LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { marginStart = v },
            )
            setOnClickListener { openSettings() }
        }
        intervalActionButton = wideButton("") { handleIntervalActionClick() }
        settingsRow = LinearLayout(this).apply {
            addView(settingsButton)
            addView(intervalActionButton)
        }

        lastShotImage = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            setBackgroundColor(tokenColor(R.color.ieum_token_surface_subtle))
            clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    outline.setRoundRect(0, 0, view.width, view.height, dpToPx(6f).toFloat())
                }
            }
        }
        countText = tokenText(R.dimen.ieum_token_text_body_s, bold = true)
        lastShotCell = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(lastShotImage, LinearLayout.LayoutParams(dpToPx(56f), dpToPx(42f)))
            addView(
                countText,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ).apply { marginStart = dimenPx(R.dimen.ieum_token_space_2) },
            )
        }

        val coreSize = dpToPx(48f)
        shutterButton = FrameLayout(this).apply {
            contentDescription = getString(R.string.ieum_book_camera_shutter)
            isClickable = true
            isFocusable = true
            background = tokenShape(
                R.color.ieum_token_surface,
                R.color.ieum_token_primary,
                dpToPx(3f),
                R.dimen.ieum_token_radius_full,
            )
            addView(
                View(context).apply {
                    background = tokenShape(
                        R.color.ieum_token_primary,
                        R.color.ieum_token_primary,
                        0,
                        R.dimen.ieum_token_radius_full,
                    )
                },
                FrameLayout.LayoutParams(coreSize, coreSize, Gravity.CENTER),
            )
            setOnClickListener { triggerCapture(CaptureTrigger.MANUAL) }
        }

        doneButton = wideButton(getString(R.string.ieum_book_camera_done)) {
            finishWithCaptures(explicitCancel = capturedCount.get() == 0)
        }
        doneButton.styleAsButton(primary = true)
        doneCell = FrameLayout(this).apply { addView(doneButton) }

        shutterRow = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            addView(lastShotCell)
            addView(shutterButton)
            addView(doneCell)
        }
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(settingsRow)
            addView(shutterRow)
        }
    }

    private fun openSettings() {
        if (finishRequested.get()) return
        settingsOpen = true
        settingsSheet = BookCameraSettingsSheet(
            activity = this,
            current = { settings },
            onChange = ::applySettings,
            onClosed = { settingsOpen = false },
        ).also { it.show() }
    }

    private fun applySettings(next: BookCameraSettingsState) {
        val before = settings
        settings = next
        BookCameraPrefs.save(this, next)
        if (next.captureMode != before.captureMode) {
            stopIntervalCapture()
            pageTurnTrigger.reset()
        }
        if (next.intervalSec != before.intervalSec) intervalRemainingSec = next.intervalSec
        refreshAllControls()
    }

    private fun buildPermissionDeniedView(): LinearLayout {
        val wrapper = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(tokenColor(R.color.ieum_token_surface))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        val hit = dimenPx(R.dimen.ieum_token_hit)
        val header = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dimenPx(R.dimen.ieum_token_appbar_h)
            addView(
                plainIconButton(
                    R.drawable.ieum_ic_camera_close,
                    getString(R.string.ieum_book_camera_close),
                ) {
                    setResult(Activity.RESULT_CANCELED)
                    finish()
                },
                LinearLayout.LayoutParams(hit, hit).apply {
                    // the icon, not its touch area, stands on the edge of the words below
                    marginStart = -dimenPx(R.dimen.ieum_token_space_3)
                },
            )
        }
        wrapper.addView(
            header,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )

        fun row(top: Int) = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = if (top == 0) 0 else dimenPx(top) }

        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            addView(
                tokenText(R.dimen.ieum_token_text_title_l, bold = true).apply {
                    text = getString(R.string.ieum_book_camera_permission_title)
                    gravity = Gravity.CENTER
                    ViewCompat.setAccessibilityHeading(this, true)
                },
                row(0),
            )
            addView(
                tokenText(R.dimen.ieum_token_text_body, R.color.ieum_token_text_secondary).apply {
                    text = getString(R.string.ieum_book_camera_permission_body)
                    gravity = Gravity.CENTER
                },
                row(R.dimen.ieum_token_space_3),
            )
            addView(
                wideButton(getString(R.string.ieum_book_camera_open_settings)) { openAppSettings() }
                    .apply { styleAsButton(primary = true) },
                row(R.dimen.ieum_token_space_6),
            )
            addView(
                wideButton(getString(R.string.ieum_book_camera_import_photos)) {
                    setResult(RESULT_IMPORT_PHOTOS)
                    finish()
                }.apply { styleAsButton(primary = false) },
                row(R.dimen.ieum_token_space_3),
            )
        }
        permissionColumn = ScrollView(this).apply {
            isFillViewport = true
            addView(column)
        }
        wrapper.addView(permissionColumn)
        return wrapper
    }

    private fun openAppSettings() {
        try {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", packageName, null),
            )
            startActivity(intent)
        } catch (err: Exception) {
            Log.w(SCAN_LOG_TAG, "failed to open app settings", err)
        }
    }

    private fun showPermissionDeniedUi() {
        showingPermissionDenied = true
        stopIntervalCapture()
        cameraProvider?.unbindAll()
        cameraContainer.visibility = View.GONE
        permissionContainer.visibility = View.VISIBLE
    }

    private fun showCameraUiAndStart() {
        showingPermissionDenied = false
        permissionContainer.visibility = View.GONE
        cameraContainer.visibility = View.VISIBLE
        bindCamera()
    }

    private fun bindCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener(
            {
                if (isFinishing || isDestroyed) return@addListener
                try {
                    val provider = future.get()
                    cameraProvider = provider

                    val selector = when {
                        provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) ->
                            CameraSelector.DEFAULT_BACK_CAMERA
                        provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) ->
                            CameraSelector.DEFAULT_FRONT_CAMERA
                        else -> {
                            showAlertBanner(
                                getString(R.string.ieum_book_camera_init_error),
                                "",
                            )
                            return@addListener
                        }
                    }

                    displayRotation = queryDisplayRotation()
                    val initialRotation = resolveEffectiveTargetRotation()
                    currentTargetRotation = initialRotation

                    val preview = Preview.Builder().build().also {
                        it.surfaceProvider = previewView.surfaceProvider
                    }

                    val captureResolution = ResolutionSelector.Builder()
                        .setResolutionStrategy(
                            ResolutionStrategy(
                                BookCameraTuning.TARGET_CAPTURE_SIZE,
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER,
                            ),
                        )
                        .setResolutionFilter { supportedSizes, _ ->
                            BookCameraTuning.filterCaptureSizes(supportedSizes)
                        }
                        .build()
                    val capture = ImageCapture.Builder()
                        .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
                        .setResolutionSelector(captureResolution)
                        .setTargetRotation(initialRotation)
                        .setFlashMode(
                            if (settings.flash) ImageCapture.FLASH_MODE_ON
                            else ImageCapture.FLASH_MODE_OFF,
                        )
                        .build()

                    val analysisResolution = ResolutionSelector.Builder()
                        .setResolutionStrategy(
                            ResolutionStrategy(
                                Size(640, 480),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER,
                            ),
                        )
                        .build()
                    val analysis = ImageAnalysis.Builder()
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setResolutionSelector(analysisResolution)
                        .setTargetRotation(initialRotation)
                        .build()
                    analysis.setAnalyzer(analysisExecutor) { proxy ->
                        analyzePreviewFrame(proxy)
                    }

                    provider.unbindAll()
                    val camera = provider.bindToLifecycle(this, selector, preview, capture, analysis)
                    boundCamera = camera
                    refreshFlashButton()
                    imageCapture = capture
                    imageAnalysis = analysis
                    applyFlashToCamera(syncUiOnFailure = true)
                } catch (err: Exception) {
                    Log.w(SCAN_LOG_TAG, "failed to bind CameraX use cases", err)
                    showAlertBanner(
                        getString(R.string.ieum_book_camera_init_error),
                        err.message.orEmpty(),
                    )
                }
            },
            ContextCompat.getMainExecutor(this),
        )
    }

    private fun syncTorchOnResume() {
        applyFlashToCamera(syncUiOnFailure = true)
        refreshFlashButton()
    }

    private fun applyFlashToCamera(syncUiOnFailure: Boolean = false) {
        imageCapture?.flashMode = if (settings.flash) {
            ImageCapture.FLASH_MODE_ON
        } else {
            ImageCapture.FLASH_MODE_OFF
        }
        setTorchEnabled(settings.flash, syncUiOnFailure = syncUiOnFailure)
    }

    private fun setTorchEnabled(enabled: Boolean, syncUiOnFailure: Boolean = false) {
        val cam = boundCamera ?: return
        if (!cam.cameraInfo.hasFlashUnit()) {
            if (enabled && syncUiOnFailure) {
                syncFlashStateToActual(false)
            }
            return
        }
        try {
            val future = cam.cameraControl.enableTorch(enabled)
            if (syncUiOnFailure) {
                future.addListener(
                    {
                        try {
                            future.get()
                            val actualOn = cam.cameraInfo.torchState.value == TorchState.ON
                            if (settings.flash != actualOn) {
                                syncFlashStateToActual(actualOn)
                            }
                        } catch (_: Exception) {
                            val actualOn = cam.cameraInfo.torchState.value == TorchState.ON
                            syncFlashStateToActual(actualOn)
                        }
                    },
                    ContextCompat.getMainExecutor(this),
                )
            }
        } catch (_: Exception) {
            if (syncUiOnFailure) {
                syncFlashStateToActual(false)
            }
        }
    }

    private fun syncFlashStateToActual(actualOn: Boolean) {
        if (isFinishing || isDestroyed) return
        if (settings.flash == actualOn) return
        settings = settings.copy(flash = actualOn)
        imageCapture?.flashMode = if (actualOn) {
            ImageCapture.FLASH_MODE_ON
        } else {
            ImageCapture.FLASH_MODE_OFF
        }
        refreshFlashButton()
    }

    private fun analyzePreviewFrame(proxy: androidx.camera.core.ImageProxy) {
        try {
            val nowMs = SystemClock.elapsedRealtime()
            if (nowMs - lastAnalysisMs < ANALYSIS_MIN_INTERVAL_MS) return
            lastAnalysisMs = nowMs

            val cam = boundCamera
            val analysisRotDeg = ((proxy.imageInfo.rotationDegrees % 360) + 360) % 360
            val previewRotDeg = try {
                cam?.cameraInfo?.getSensorRotationDegrees(displayRotation) ?: analysisRotDeg
            } catch (_: Exception) {
                analysisRotDeg
            }
            val cwDelta = ((previewRotDeg - analysisRotDeg) % 360 + 360) % 360

            val rgb = ImageProxyRgbConverter.toUprightRgb(proxy) ?: return
            val layoutHint = when (settings.layout) {
                BookCameraSettingsState.LAYOUT_SINGLE -> ScanEngineNative.LAYOUT_HINT_SINGLE
                BookCameraSettingsState.LAYOUT_SPREAD -> ScanEngineNative.LAYOUT_HINT_SPREAD
                else -> ScanEngineNative.LAYOUT_HINT_AUTO
            }
            val rawJson = ScanEngineNative.detectLivePreviewRgb(
                rgb = rgb.bytes,
                width = rgb.width,
                height = rgb.height,
                layoutHint = layoutHint,
                prevStateJson = lastFrameStateJson,
            )
            val det = ScanEngineJson.parseLivePreview(rawJson) ?: return
            lastFrameStateJson = det.frameStateJson
            latestLiveDetection = det

            var shouldAutoCapture = false
            var candidatePreviewFpJson: String? = null
            if (
                settings.captureMode == BookCameraSettingsState.MODE_PAGE_TURN &&
                !settingsOpen &&
                !storageBlocked.get() &&
                !isCapturing.get() &&
                !finishRequested.get()
            ) {
                val referenceFpJson = lastCapturedPreviewFingerprintJson ?: lastFingerprintJson
                when (pageTurnTrigger.onFrame(det, nowMs, hasPreviousCapture = referenceFpJson != null)) {
                    PageTurnTrigger.Action.NONE -> Unit
                    PageTurnTrigger.Action.CAPTURE -> {
                        candidatePreviewFpJson = ScanEngineJson.parseFingerprintDataJson(
                            ScanEngineNative.pageFingerprintRgb(rgb.bytes, rgb.width, rgb.height),
                        )
                        shouldAutoCapture = true
                    }
                    PageTurnTrigger.Action.CHECK_DUPLICATE_THEN_CAPTURE -> {
                        val currentPreviewFpJson = ScanEngineJson.parseFingerprintDataJson(
                            ScanEngineNative.pageFingerprintRgb(rgb.bytes, rgb.width, rgb.height),
                        )
                        if (referenceFpJson != null && currentPreviewFpJson != null) {
                            if (
                                pageTurnTrigger.confirmAfterDuplicateCheck(
                                    lastCapturedFpJson = referenceFpJson,
                                    currentPreviewFpJson = currentPreviewFpJson,
                                    nowMs = nowMs,
                                )
                            ) {
                                candidatePreviewFpJson = currentPreviewFpJson
                                shouldAutoCapture = true
                            }
                        }
                    }
                }
            }

            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                overlayView.updateDetection(
                    detectedPages = det.pages,
                    detectedSpine = det.spine,
                    ready = det.guidance == "ready",
                    frameWidth = rgb.width,
                    frameHeight = rgb.height,
                    rotationDeltaDegrees = cwDelta,
                )
                updateGuidanceUi()
                if (shouldAutoCapture) {
                    triggerCapture(CaptureTrigger.AUTO_PAGE_TURN, previewFpJson = candidatePreviewFpJson)
                }
            }
        } catch (err: Throwable) {
            Log.w(SCAN_LOG_TAG, "live preview analysis error", err)
        } finally {
            proxy.close()
        }
    }

    private fun triggerCapture(trigger: CaptureTrigger, previewFpJson: String? = null) {
        if (showingPermissionDenied || isFinishing || isDestroyed || finishRequested.get()) return
        val capture = imageCapture ?: return
        if (!isCapturing.compareAndSet(false, true)) return

        if (!StorageGuard.hasEnoughStorage(incomingDir)) {
            storageBlocked.set(true)
            isCapturing.set(false)
            mainHandler.post {
                stopIntervalCapture()
                showAlertBanner(
                    getString(R.string.ieum_book_camera_low_storage_title),
                    getString(R.string.ieum_book_camera_low_storage_body),
                )
                refreshAllControls()
            }
            return
        }

        if (trigger == CaptureTrigger.MANUAL) {
            pageTurnTrigger.onManualCapture(SystemClock.elapsedRealtime())
        }

        // Ensure ImageCapture uses the latest target rotation right before taking the picture.
        val rotationForShot = resolveEffectiveTargetRotation()
        currentTargetRotation = rotationForShot
        capture.targetRotation = rotationForShot

        val currentSettings = settings
        val liveSnapshot = latestLiveDetection
        val slot = captureWriter.allocateSlot()

        mainHandler.post {
            refreshShotControls()
            performCaptureHaptic()
            overlayView.triggerCaptureFlash()
        }

        val outputOptions = ImageCapture.OutputFileOptions.Builder(slot.tempJpeg).build()
        capture.takePicture(
            outputOptions,
            captureExecutor,
            object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(outputFileResults: ImageCapture.OutputFileResults) {
                    var saved = false
                    try {
                        if (!slot.tempJpeg.isFile || slot.tempJpeg.length() <= 0L) {
                            captureWriter.cleanupTemp(slot)
                            return
                        }

                        // Decode once into a downscaled upright RGB frame for both auto-layout and
                        // duplicate checks instead of decoding the full-resolution JPEG twice.
                        val analysisRgb = CaptureImageDecoder.decodeDownscaledUprightRgb(slot.tempJpeg)

                        // Resolve auto layout into concrete "single" or "spread" per spec section 3 & 5.
                        val (resolvedLayout, splitLine) = resolveLayoutForCapture(
                            analysisRgb = analysisRgb,
                            selectedLayout = currentSettings.layout,
                            liveDetection = liveSnapshot,
                        )

                        // Duplicate badge applies only when this shot was triggered automatically
                        // (page-turn auto or interval auto), not on manual shutter/tap/volume shots.
                        val currentFpJson = if (analysisRgb != null) {
                            ScanEngineJson.parseFingerprintDataJson(
                                ScanEngineNative.pageFingerprintRgb(
                                    analysisRgb.bytes,
                                    analysisRgb.width,
                                    analysisRgb.height,
                                ),
                            )
                        } else {
                            null
                        }
                        val prevFpJson = lastFingerprintJson
                        val isAutoTrigger =
                            trigger == CaptureTrigger.AUTO_PAGE_TURN ||
                                trigger == CaptureTrigger.AUTO_INTERVAL
                        val possibleDuplicate = if (isAutoTrigger && prevFpJson != null && currentFpJson != null) {
                            ScanEngineJson.parseIsPossibleDuplicate(
                                ScanEngineNative.comparePageFingerprints(prevFpJson, currentFpJson),
                            )
                        } else {
                            false
                        }

                        val metaJson = CaptureMetadataBuilder.buildSidecarJson(
                            resolvedLayout = resolvedLayout,
                            split = splitLine,
                            fingerRemoval = currentSettings.fingerRemoval,
                            spreadOrder = currentSettings.spreadOrder,
                            possibleDuplicate = possibleDuplicate,
                        )
                        if (captureWriter.commit(slot, metaJson)) {
                            saved = true
                            if (currentFpJson != null) {
                                lastFingerprintJson = currentFpJson
                            }
                            lastCapturedPreviewFingerprintJson =
                                if (trigger == CaptureTrigger.AUTO_PAGE_TURN) previewFpJson else null
                            pageTurnTrigger.onCaptureCommitted(SystemClock.elapsedRealtime())
                            lastFrameStateJson = null
                            capturedCount.set(captureWriter.countCompletedShots())
                            val thumbnail = try {
                                analysisRgb?.let(CaptureImageDecoder::toThumbnail)
                            } catch (err: Throwable) {
                                Log.w(SCAN_LOG_TAG, "failed to draw the last shot", err)
                                null
                            }
                            mainHandler.post {
                                if (!isFinishing && !isDestroyed) {
                                    thumbnail?.let(lastShotImage::setImageBitmap)
                                    clearShotFailedIfSeen()
                                    refreshShotControls()
                                    refreshIntervalActionButton()
                                    updateGuidanceUi()
                                }
                            }
                        }
                    } catch (err: Throwable) {
                        Log.w(SCAN_LOG_TAG, "failed to finalize captured book page", err)
                        captureWriter.cleanupTemp(slot)
                    } finally {
                        if (!saved) reportShotFailed()
                        onCaptureSettled()
                    }
                }

                override fun onError(exception: ImageCaptureException) {
                    Log.w(SCAN_LOG_TAG, "CameraX capture failed", exception)
                    captureWriter.cleanupTemp(slot)
                    reportShotFailed()
                    onCaptureSettled()
                }
            },
        )
    }

    private fun onCaptureSettled() {
        lastFrameStateJson = null
        isCapturing.set(false)
        mainHandler.post {
            val pendingCancel = pendingFinishExplicitCancel
            if (finishRequested.get() && pendingCancel != null) {
                pendingFinishExplicitCancel = null
                completeFinish(pendingCancel)
            } else if (!isFinishing && !isDestroyed) {
                refreshShotControls()
            }
        }
    }

    /**
     * Someone who turns pages and lets the camera capture does not watch the screen: a lost page is
     * felt as well as shown.
     */
    private fun reportShotFailed() {
        mainHandler.post {
            if (isFinishing || isDestroyed) return@post
            shotFailedAtMs = SystemClock.elapsedRealtime()
            shutterButton.performHapticFeedback(
                HapticFeedbackConstants.LONG_PRESS,
                HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING,
            )
            updateGuidanceUi()
        }
    }

    private fun clearShotFailedIfSeen() {
        val at = shotFailedAtMs ?: return
        if (SystemClock.elapsedRealtime() - at >= SHOT_FAILED_MIN_MS) shotFailedAtMs = null
    }

    private fun loadLastShotThumbnail() {
        captureExecutor.execute {
            val shot = captureWriter.lastCompletedShot() ?: return@execute
            val thumbnail: Bitmap = try {
                CaptureImageDecoder.decodeDownscaledUprightRgb(shot, CaptureImageDecoder.THUMBNAIL_SIDE)
                    ?.let(CaptureImageDecoder::toThumbnail)
            } catch (err: Throwable) {
                Log.w(SCAN_LOG_TAG, "failed to read the last shot again", err)
                null
            } ?: return@execute
            mainHandler.post {
                if (!isDestroyed && lastShotImage.drawable == null) {
                    lastShotImage.setImageBitmap(thumbnail)
                }
            }
        }
    }

    private fun resolveLayoutForCapture(
        analysisRgb: RgbFrame?,
        selectedLayout: String,
        liveDetection: LivePreviewResult?,
    ): Pair<String, NormalizedSpine?> {
        return when (selectedLayout) {
            BookCameraSettingsState.LAYOUT_SINGLE -> BookCameraSettingsState.LAYOUT_SINGLE to null
            BookCameraSettingsState.LAYOUT_SPREAD ->
                BookCameraSettingsState.LAYOUT_SPREAD to liveDetection?.spine
            else -> {
                val classified = if (analysisRgb != null) {
                    ScanEngineJson.parseClassifyLayout(
                        ScanEngineNative.classifyPageLayoutRgb(
                            analysisRgb.bytes,
                            analysisRgb.width,
                            analysisRgb.height,
                        ),
                    )
                } else {
                    null
                }
                if (classified != null) {
                    classified.layout to classified.spine
                } else {
                    val fallbackLayout = liveDetection?.detectedLayout
                        ?: BookCameraSettingsState.LAYOUT_SPREAD
                    fallbackLayout to liveDetection?.spine
                }
            }
        }
    }

    private fun performCaptureHaptic() {
        val flag = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            HapticFeedbackConstants.CONFIRM
        } else {
            HapticFeedbackConstants.VIRTUAL_KEY
        }
        shutterButton.performHapticFeedback(flag, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING)
    }

    private fun handleIntervalActionClick() {
        if (storageBlocked.get()) return
        if (!intervalRunning) {
            intervalRunning = true
            intervalPaused = false
            intervalRemainingSec = settings.intervalSec
            mainHandler.removeCallbacks(intervalTickRunnable)
            mainHandler.postDelayed(intervalTickRunnable, 1000L)
        } else if (!intervalPaused) {
            pauseIntervalCapture()
        } else {
            intervalPaused = false
            mainHandler.removeCallbacks(intervalTickRunnable)
            mainHandler.postDelayed(intervalTickRunnable, 1000L)
        }
        refreshAllControls()
    }

    private fun pauseIntervalCapture() {
        intervalPaused = true
        mainHandler.removeCallbacks(intervalTickRunnable)
        refreshAllControls()
    }

    private fun stopIntervalCapture() {
        intervalRunning = false
        intervalPaused = false
        intervalRemainingSec = settings.intervalSec
        mainHandler.removeCallbacks(intervalTickRunnable)
    }

    private fun refreshAllControls() {
        refreshShotControls()
        refreshFlashButton()
        refreshSettingsLine()
        refreshIntervalActionButton()
        updateGuidanceUi()
    }

    private fun refreshShotControls() {
        val count = capturedCount.get()
        val hasShots = count > 0
        countText.text = getString(R.string.ieum_book_camera_captured_count, count)
        lastShotCell.visibility = if (hasShots) View.VISIBLE else View.INVISIBLE
        doneButton.visibility = if (hasShots) View.VISIBLE else View.INVISIBLE
        val busy = isCapturing.get() || finishRequested.get()
        doneButton.isEnabled = !busy
        doneButton.alpha = if (busy) 0.5f else 1f
        // [Close] keeps the shots too; without this it sounds like throwing them away
        closeButton.contentDescription = if (hasShots) {
            getString(R.string.ieum_book_camera_close_kept, count)
        } else {
            getString(R.string.ieum_book_camera_close)
        }
    }

    private fun refreshFlashButton() {
        val hasFlash = boundCamera?.cameraInfo?.hasFlashUnit() ?: true
        flashButton.visibility = if (hasFlash) View.VISIBLE else View.INVISIBLE
        flashButton.setImageResource(
            if (settings.flash) R.drawable.ieum_ic_camera_flash else R.drawable.ieum_ic_camera_flash_off,
        )
        val state = getString(
            if (settings.flash) R.string.ieum_book_camera_on else R.string.ieum_book_camera_off,
        )
        flashButton.contentDescription =
            "${getString(R.string.ieum_book_camera_flash_label)}: $state"
    }

    private fun refreshSettingsLine() {
        val layout = getString(
            when (settings.layout) {
                BookCameraSettingsState.LAYOUT_SINGLE -> R.string.ieum_book_camera_layout_single
                BookCameraSettingsState.LAYOUT_AUTO -> R.string.ieum_book_camera_layout_auto
                else -> R.string.ieum_book_camera_layout_spread
            },
        )
        val mode = when (settings.captureMode) {
            BookCameraSettingsState.MODE_INTERVAL ->
                getString(R.string.ieum_book_camera_interval_every, settings.intervalSec)
            BookCameraSettingsState.MODE_MANUAL -> getString(R.string.ieum_book_camera_mode_manual)
            else -> getString(R.string.ieum_book_camera_mode_page_turn)
        }
        settingsText.text = "$layout · $mode"
        settingsButton.contentDescription =
            "${getString(R.string.ieum_book_camera_settings)}: $layout · $mode"
    }

    private fun refreshIntervalActionButton() {
        val show = settings.captureMode == BookCameraSettingsState.MODE_INTERVAL
        intervalActionButton.visibility = if (show) View.VISIBLE else View.GONE
        if (!show) return
        intervalActionButton.text = getString(
            when {
                !intervalRunning -> R.string.ieum_book_camera_interval_start
                intervalPaused -> R.string.ieum_book_camera_interval_resume
                else -> R.string.ieum_book_camera_interval_pause
            },
        )
        // one filled button at a time: [Done] is the filled one once there are shots
        intervalActionButton.styleAsButton(primary = !intervalRunning && capturedCount.get() == 0)
    }

    private fun updateGuidanceUi() {
        if (shotFailedAtMs != null) {
            showGuidance(getString(R.string.ieum_book_camera_shot_failed), alert = true)
            return
        }
        if (settings.captureMode == BookCameraSettingsState.MODE_INTERVAL && intervalRunning && !intervalPaused) {
            showGuidance(
                getString(R.string.ieum_book_camera_interval_countdown, intervalRemainingSec),
                spoken = false,
            )
            return
        }
        val det = latestLiveDetection
        val pageTurn = settings.captureMode == BookCameraSettingsState.MODE_PAGE_TURN
        val text = when {
            pageTurn && pageTurnTrigger.isWaitingForTurn() ->
                getString(R.string.ieum_book_camera_guide_turn_page)
            det == null -> getString(R.string.ieum_book_camera_guide_place_book)
            det.guidance == "move-farther" -> getString(R.string.ieum_book_camera_guide_move_farther)
            det.guidance == "move-closer" -> getString(R.string.ieum_book_camera_guide_move_closer)
            det.guidance == "hold-steady" -> getString(R.string.ieum_book_camera_guide_hold_steady)
            det.guidance == "ready" && pageTurn && !storageBlocked.get() ->
                getString(R.string.ieum_book_camera_guide_ready) + " · " +
                    getString(R.string.ieum_book_camera_guide_ready_auto)
            det.guidance == "ready" -> getString(R.string.ieum_book_camera_guide_ready)
            else -> getString(R.string.ieum_book_camera_guide_place_book)
        }
        showGuidance(text)
    }

    /** Called for every analyzed frame: touches the pill only when its words change. */
    private fun showGuidance(text: String, alert: Boolean = false, spoken: Boolean = true) {
        if (guidancePill.text.toString() == text) return
        guidancePill.accessibilityLiveRegion = when {
            alert -> View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE
            spoken -> View.ACCESSIBILITY_LIVE_REGION_POLITE
            else -> View.ACCESSIBILITY_LIVE_REGION_NONE
        }
        guidancePill.setTextColor(
            tokenColor(if (alert) R.color.ieum_token_danger else R.color.ieum_token_text_primary),
        )
        guidancePill.background = tokenShape(
            R.color.ieum_token_surface,
            if (alert) R.color.ieum_token_danger else R.color.ieum_token_border,
            radius = R.dimen.ieum_token_radius_sheet,
        )
        guidancePill.text = text
    }

    /** The user may have freed space in another app: measure again instead of staying blocked. */
    private fun liftStorageBlockIfFreed() {
        if (!storageBlocked.get() || !StorageGuard.hasEnoughStorage(incomingDir)) return
        storageBlocked.set(false)
        // A camera error shown since then uses the same banner and stays.
        if (alertTitleText.text.toString() == getString(R.string.ieum_book_camera_low_storage_title)) {
            alertBanner.visibility = View.GONE
        }
        refreshAllControls()
    }

    private fun showAlertBanner(title: String, body: String) {
        alertTitleText.text = title
        alertBodyText.text = body
        alertBodyText.visibility = if (body.isBlank()) View.GONE else View.VISIBLE
        alertBanner.visibility = View.VISIBLE
    }

    private fun finishWithCaptures(explicitCancel: Boolean) {
        if (!finishRequested.compareAndSet(false, true)) return
        stopIntervalCapture()
        if (isCapturing.get()) {
            // Wait for the in-flight capture and atomic sidecar commit to complete before finishing.
            pendingFinishExplicitCancel = explicitCancel
            refreshShotControls()
            return
        }
        completeFinish(explicitCancel)
    }

    private fun completeFinish(explicitCancel: Boolean) {
        if (isFinishing || isDestroyed) return
        val count = captureWriter.countCompletedShots()
        capturedCount.set(count)
        val data = Intent().apply {
            putExtra(EXTRA_CAPTURED_COUNT, count)
            putExtra(EXTRA_CANCELLED, if (count > 0) false else explicitCancel)
        }
        setResult(Activity.RESULT_OK, data)
        finish()
    }
}
