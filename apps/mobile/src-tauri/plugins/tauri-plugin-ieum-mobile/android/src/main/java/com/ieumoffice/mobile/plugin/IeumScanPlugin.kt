package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.pm.PackageManager
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors

@InvokeArg
class LaunchScannerArgs {
    var destDir: String = ""
    var startIndex: Int = 1
}

@InvokeArg
class RecognizeTextArgs {
    var imagePath: String = ""
    var preferredLangs: List<String> = emptyList()
}

/**
 * Android document scanner and on-device OCR plugin.
 *
 * Keeps all Google ML Kit classes isolated inside [MlKitScanRuntime] so neither plugin
 * registration nor [checkCapability] loads or initializes ML Kit before the user explicitly
 * triggers document scanning or OCR.
 */
@TauriPlugin
class IeumScanPlugin(private val activity: Activity) : Plugin(activity) {
    companion object {
        private const val GMS_PACKAGE = "com.google.android.gms"
        private const val MIN_SCANNER_RAM_BYTES = 1_700_000_000L
    }

    private val ioExecutor = Executors.newSingleThreadExecutor()

    @Command
    fun checkCapability(invoke: Invoke) {
        val hasCamera = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
        val hasGms = isGooglePlayServicesPresent(activity.applicationContext)
        val hasEnoughRam = hasSufficientMemory(activity.applicationContext)

        val unavailableReason: String? = when {
            !hasGms -> "noGooglePlayServices"
            !hasEnoughRam -> "lowMemory"
            !hasCamera -> "noCamera"
            else -> null
        }

        val result = JSObject().apply {
            put("platform", "android")
            put("scannerSupported", unavailableReason == null)
            put("ocrSupported", hasGms)
            put("koreanOcrSupported", hasGms)
            put("usesMlKit", true)
            put("hasCamera", hasCamera)
            if (unavailableReason != null) {
                put("unavailableReason", unavailableReason)
            }
        }
        invoke.resolve(result)
    }

    @Command
    fun launchScanner(invoke: Invoke) {
        val args = invoke.parseArgs(LaunchScannerArgs::class.java)
        if (args.destDir.isBlank()) {
            invoke.rejectLogged("INVALID_ARGUMENT: destDir is required")
            return
        }
        if (!isGooglePlayServicesPresent(activity.applicationContext)) {
            invoke.rejectLogged("UNSUPPORTED: Google Play services is not available")
            return
        }
        if (!hasSufficientMemory(activity.applicationContext)) {
            invoke.rejectLogged("UNSUPPORTED: device memory is below 1.7 GB")
            return
        }
        if (!activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            invoke.rejectLogged("UNSUPPORTED: device has no camera")
            return
        }
        MlKitScanRuntime.launchScanner(
            activity = activity,
            ioExecutor = ioExecutor,
            destDir = args.destDir,
            startIndex = args.startIndex.coerceAtLeast(1),
            invoke = invoke,
        )
    }

    @Command
    fun recognizeText(invoke: Invoke) {
        val args = invoke.parseArgs(RecognizeTextArgs::class.java)
        if (args.imagePath.isBlank()) {
            invoke.rejectLogged("INVALID_ARGUMENT: imagePath is required")
            return
        }
        if (!isGooglePlayServicesPresent(activity.applicationContext)) {
            invoke.rejectLogged("UNSUPPORTED: Google Play services is not available")
            return
        }
        MlKitScanRuntime.recognizeText(
            context = activity.applicationContext,
            ioExecutor = ioExecutor,
            imagePath = args.imagePath,
            preferredLangs = args.preferredLangs,
            invoke = invoke,
        )
    }

    @Command
    fun launchBookCamera(invoke: Invoke) {
        val args = invoke.parseArgs(LaunchBookCameraArgs::class.java)
        if (args.draftId.isBlank()) {
            invoke.rejectLogged("INVALID_ARGUMENT: draftId is required")
            return
        }
        if (args.incomingDir.isBlank()) {
            invoke.rejectLogged("INVALID_ARGUMENT: incomingDir is required")
            return
        }
        if (!activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            invoke.rejectLogged("UNSUPPORTED: device has no camera")
            return
        }
        // Entry placeholder; the CameraX book camera Activity lands in T12.
        invoke.rejectLogged("UNSUPPORTED: Android book camera UI is not implemented yet")
    }

    private fun isGooglePlayServicesPresent(context: Context): Boolean {
        return try {
            @Suppress("DEPRECATION")
            val info = context.packageManager.getPackageInfo(GMS_PACKAGE, 0)
            info.applicationInfo?.enabled == true
        } catch (_: Exception) {
            false
        }
    }

    private fun hasSufficientMemory(context: Context): Boolean {
        return try {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
                ?: return true
            val memInfo = ActivityManager.MemoryInfo()
            am.getMemoryInfo(memInfo)
            memInfo.totalMem >= MIN_SCANNER_RAM_BYTES
        } catch (_: Exception) {
            true
        }
    }
}
