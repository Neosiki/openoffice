package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import androidx.activity.result.IntentSenderRequest
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import com.google.mlkit.common.MlKit
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.concurrent.ExecutorService
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Isolated Google ML Kit runtime. MlKitInitProvider is stripped from the Android manifest so ML Kit
 * is never initialized at app startup; this object initializes ML Kit lazily via
 * [MlKit.initialize] only when the user actually runs Document Scan or on-device OCR, or when the
 * scanner they opened hands its result to a process started for that ([ScannerReturn]).
 */
internal object MlKitScanRuntime {
    private const val THUMB_MAX_PX = 320
    private const val THUMB_JPEG_QUALITY = 80

    @Volatile
    private var mlKitInitialized = false

    @Volatile
    private var koreanRecognizer: TextRecognizer? = null

    private fun ensureMlKitInitialized(context: Context) {
        if (mlKitInitialized) return
        synchronized(this) {
            if (mlKitInitialized) return
            try {
                MlKit.initialize(context.applicationContext)
            } catch (err: IllegalStateException) {
                // Treat an already-initialized MlKitContext as a safe no-op.
                if (err.message?.contains("already initialized", ignoreCase = true) != true) {
                    throw err
                }
            }
            mlKitInitialized = true
        }
    }

    /** Before the system makes ML Kit's own activity again. A failure shows there as before. */
    fun readyForScannerActivity(context: Context) {
        try {
            ensureMlKitInitialized(context)
        } catch (err: Exception) {
            android.util.Log.w(SCAN_LOG_TAG, "failed to initialize ML Kit for a scanner result", err)
        }
    }

    internal enum class OcrScript {
        KOREAN_LATIN,
    }

    /**
     * Selects the on-device ML Kit text recognizer script for the requested BCP-47 language hints.
     *
     * Currently only the Korean+Latin v2 module is shipped, so every hint resolves to
     * [OcrScript.KOREAN_LATIN]. When additional script modules are added later, dispatch here
     * from the normalized primary language subtag in priority order.
     */
    internal fun selectOcrScript(preferredLangs: List<String>): OcrScript {
        for (rawTag in preferredLangs) {
            val lang = rawTag.trim().lowercase(Locale.US).substringBefore('-').substringBefore('_')
            if (lang.isEmpty()) continue
            return OcrScript.KOREAN_LATIN
        }
        return OcrScript.KOREAN_LATIN
    }

    private fun getRecognizer(script: OcrScript): TextRecognizer = when (script) {
        OcrScript.KOREAN_LATIN -> getKoreanRecognizer()
    }

    private fun getKoreanRecognizer(): TextRecognizer {
        val existing = koreanRecognizer
        if (existing != null) return existing
        synchronized(this) {
            val again = koreanRecognizer
            if (again != null) return again
            val created = TextRecognition.getClient(KoreanTextRecognizerOptions.Builder().build())
            koreanRecognizer = created
            return created
        }
    }

    fun launchScanner(
        activity: Activity,
        destDir: String,
        startIndex: Int,
        invoke: Invoke,
    ) {
        try {
            ensureMlKitInitialized(activity.applicationContext)
        } catch (err: Exception) {
            invoke.rejectLogged(classifyMlKitError(err, "failed to initialize ML Kit"))
            return
        }

        val optionsBuilder = GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(true)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)

        val scanner = GmsDocumentScanning.getClient(optionsBuilder.build())
        scanner.getStartScanIntent(activity)
            .addOnSuccessListener { intentSender ->
                activity.runOnUiThread {
                    ScannerResults.launch(
                        context = activity.applicationContext,
                        request = IntentSenderRequest.Builder(intentSender).build(),
                        destDir = destDir,
                        startIndex = startIndex,
                        invoke = invoke,
                    )
                }
            }
            .addOnFailureListener { err ->
                invoke.rejectLogged(classifyMlKitError(err, "failed to launch document scanner"))
            }
    }

    /**
     * Copies the scanner's pages into [dir] and removes its own temporary copies. Each page gets
     * its name only once it is whole, so a folder left behind never holds half a picture.
     */
    fun savePages(
        context: Context,
        data: Intent,
        dir: File,
        startIndex: Int,
        onPage: () -> Unit,
    ): JSArray {
        val scanResult = GmsDocumentScanningResult.fromActivityResultIntent(data) ?: return JSArray()
        val saved = JSArray()
        try {
            scanResult.pages.orEmpty().forEachIndexed { offset, page ->
                val fileName = String.format(Locale.US, "page-%03d.jpg", startIndex + offset)
                val destFile = File(dir, fileName)
                val partial = File(dir, "$fileName.part")
                copyUriToFile(context, page.imageUri, partial)
                if (!partial.renameTo(destFile)) throw IllegalStateException("unable to name a page")
                ScanTempUriGuard.deleteIfOwnedTempUri(
                    page.imageUri,
                    context.cacheDir,
                    context.filesDir,
                    exclude = destFile,
                )
                val (width, height, thumbBase64) = readSizeAndThumb(destFile)
                saved.put(
                    JSObject().apply {
                        put("fileName", fileName)
                        put("width", width)
                        put("height", height)
                        put("thumbBase64", thumbBase64)
                    },
                )
                onPage()
            }
        } finally {
            ScanTempUriGuard.deleteIfOwnedTempUri(
                scanResult.pdf?.uri,
                context.cacheDir,
                context.filesDir,
            )
        }
        return saved
    }

    fun recognizeText(
        context: Context,
        ioExecutor: ExecutorService,
        imagePath: String,
        preferredLangs: List<String> = emptyList(),
        invoke: Invoke,
    ) {
        ioExecutor.execute {
            try {
                val file = File(imagePath)
                if (!file.isFile) {
                    invoke.rejectLogged("IO_ERROR: scan image file not found")
                    return@execute
                }
                ensureMlKitInitialized(context.applicationContext)
                val inputImage = InputImage.fromFilePath(context, Uri.fromFile(file))
                val rot = inputImage.rotationDegrees
                val displayW = if (rot == 90 || rot == 270) inputImage.height else inputImage.width
                val displayH = if (rot == 90 || rot == 270) inputImage.width else inputImage.height
                val recognizer = getRecognizer(selectOcrScript(preferredLangs))
                recognizer.process(inputImage)
                    .addOnSuccessListener { visionText ->
                        val lines = JSArray()
                        if (displayW > 0 && displayH > 0) {
                            val w = displayW.toDouble()
                            val h = displayH.toDouble()
                            for (block in visionText.textBlocks) {
                                for (line in block.lines) {
                                    val text = line.text.trim()
                                    val rect = line.boundingBox ?: continue
                                    if (text.isEmpty()) continue
                                    val x0 = (rect.left.toDouble() / w).coerceIn(0.0, 1.0)
                                    val x1 = (rect.right.toDouble() / w).coerceIn(0.0, 1.0)
                                    val y0 = (1.0 - rect.bottom.toDouble() / h).coerceIn(0.0, 1.0)
                                    val y1 = (1.0 - rect.top.toDouble() / h).coerceIn(0.0, 1.0)
                                    if (x1 <= x0 || y1 <= y0) continue
                                    val box = JSObject().apply {
                                        put("x0", x0)
                                        put("y0", y0)
                                        put("x1", x1)
                                        put("y1", y1)
                                    }
                                    val entry = JSObject().apply {
                                        put("text", text)
                                        put("box", box)
                                        val conf = line.confidence
                                        if (conf > 0f && conf <= 1f) {
                                            put("confidence", conf.toDouble())
                                        }
                                    }
                                    lines.put(entry)
                                }
                            }
                        }
                        invoke.resolve(JSObject().apply { put("lines", lines) })
                    }
                    .addOnFailureListener { err ->
                        invoke.rejectLogged(classifyMlKitError(err, "text recognition failed"))
                    }
            } catch (err: Exception) {
                invoke.rejectLogged(classifyMlKitError(err, "text recognition failed"))
            }
        }
    }

    private fun classifyMlKitError(err: Throwable, fallback: String): String {
        // the message alone loses the stack; keep it in logcat for field reports
        android.util.Log.w(SCAN_LOG_TAG, fallback, err)
        val msg = err.message ?: fallback
        val lower = msg.lowercase(Locale.US)
        if (err is MlKitException && err.errorCode == MlKitException.UNAVAILABLE) {
            return "OFFLINE_MODEL_REQUIRED: $msg"
        }
        if (
            lower.contains("waiting for the") ||
            lower.contains("module") && (lower.contains("download") || lower.contains("install") || lower.contains("unavailable")) ||
            lower.contains("network") ||
            lower.contains("offline")
        ) {
            return "OFFLINE_MODEL_REQUIRED: $msg"
        }
        if (lower.contains("not available") || lower.contains("unsupported") || lower.contains("ram")) {
            return "UNSUPPORTED: $msg"
        }
        return "INTERNAL_ERROR: $msg"
    }

    private fun copyUriToFile(context: Context, uri: Uri, destFile: File) {
        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(destFile).use { output ->
                input.copyTo(output)
            }
        } ?: throw IllegalStateException("unable to open scanned image URI")
    }

    private fun readSizeAndThumb(file: File): Triple<Int, Int, String> {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        val rawW = bounds.outWidth.coerceAtLeast(1)
        val rawH = bounds.outHeight.coerceAtLeast(1)
        val exifDegrees = readExifDegrees(file)
        val displayW = if (exifDegrees == 90 || exifDegrees == 270) rawH else rawW
        val displayH = if (exifDegrees == 90 || exifDegrees == 270) rawW else rawH

        val maxSide = max(rawW, rawH)
        var sampleSize = 1
        while (maxSide / (sampleSize * 2) >= THUMB_MAX_PX) {
            sampleSize *= 2
        }
        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        val decoded = BitmapFactory.decodeFile(file.absolutePath, decodeOpts)
            ?: return Triple(displayW, displayH, "")
        val oriented = if (exifDegrees != 0) {
            val matrix = Matrix().apply { postRotate(exifDegrees.toFloat()) }
            val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
            if (rotated !== decoded) decoded.recycle()
            rotated
        } else {
            decoded
        }
        val longest = max(oriented.width, oriented.height)
        val scaled = if (longest > THUMB_MAX_PX) {
            val ratio = THUMB_MAX_PX.toFloat() / longest.toFloat()
            val tw = (oriented.width * ratio).roundToInt().coerceAtLeast(1)
            val th = (oriented.height * ratio).roundToInt().coerceAtLeast(1)
            val resized = Bitmap.createScaledBitmap(oriented, tw, th, true)
            if (resized !== oriented) oriented.recycle()
            resized
        } else {
            oriented
        }
        val baos = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, THUMB_JPEG_QUALITY, baos)
        scaled.recycle()
        val thumbBase64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        return Triple(displayW, displayH, thumbBase64)
    }

    private fun readExifDegrees(file: File): Int {
        return try {
            val exif = ExifInterface(file.absolutePath)
            when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90
                ExifInterface.ORIENTATION_ROTATE_180 -> 180
                ExifInterface.ORIENTATION_ROTATE_270 -> 270
                else -> 0
            }
        } catch (_: Exception) {
            0
        }
    }
}
