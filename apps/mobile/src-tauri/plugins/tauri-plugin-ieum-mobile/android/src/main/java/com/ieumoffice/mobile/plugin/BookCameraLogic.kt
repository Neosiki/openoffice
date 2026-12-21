package com.ieumoffice.mobile.plugin

import android.graphics.ImageFormat
import android.os.StatFs
import androidx.camera.core.ImageProxy
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

internal data class NormalizedPoint(val x: Float, val y: Float)

internal data class NormalizedQuad(
    val topLeft: NormalizedPoint,
    val topRight: NormalizedPoint,
    val bottomRight: NormalizedPoint,
    val bottomLeft: NormalizedPoint,
)

internal data class NormalizedSpine(val topX: Double, val bottomX: Double)

internal data class LivePreviewResult(
    val pages: List<NormalizedQuad>,
    val spine: NormalizedSpine?,
    val detectedLayout: String,
    val confidence: Double,
    val stability: Double,
    val sceneChange: Double,
    val guidance: String,
    val frameStateJson: String?,
)

internal data class LayoutClassificationResult(
    val layout: String,
    val spine: NormalizedSpine?,
)

internal data class CaptureSlot(
    val index: Int,
    val tempJpeg: File,
    val finalJpeg: File,
    val tempMeta: File,
    val finalMeta: File,
)

internal data class RgbFrame(
    val bytes: ByteArray,
    val width: Int,
    val height: Int,
)

/**
 * JSON envelope parsers for [ScanEngineNative] responses.
 */
internal object ScanEngineJson {
    private fun parsePoint(obj: JSONObject?): NormalizedPoint? {
        if (obj == null) return null
        val x = obj.optDouble("x", Double.NaN)
        val y = obj.optDouble("y", Double.NaN)
        if (!x.isFinite() || !y.isFinite()) return null
        return NormalizedPoint(x.toFloat().coerceIn(0f, 1f), y.toFloat().coerceIn(0f, 1f))
    }

    private fun parseQuad(obj: JSONObject?): NormalizedQuad? {
        if (obj == null) return null
        val tl = parsePoint(obj.optJSONObject("topLeft")) ?: return null
        val tr = parsePoint(obj.optJSONObject("topRight")) ?: return null
        val br = parsePoint(obj.optJSONObject("bottomRight")) ?: return null
        val bl = parsePoint(obj.optJSONObject("bottomLeft")) ?: return null
        return NormalizedQuad(tl, tr, br, bl)
    }

    private fun parseSpine(obj: JSONObject?): NormalizedSpine? {
        if (obj == null) return null
        val topX = obj.optDouble("topX", Double.NaN)
        val bottomX = obj.optDouble("bottomX", Double.NaN)
        if (!topX.isFinite() || !bottomX.isFinite()) return null
        if (topX <= 0.0 || topX >= 1.0 || bottomX <= 0.0 || bottomX >= 1.0) return null
        return NormalizedSpine(topX, bottomX)
    }

    fun parseLivePreview(envelopeJson: String): LivePreviewResult? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            val data = env.optJSONObject("data") ?: return null
            val pagesArr = data.optJSONArray("pages")
            val pages = ArrayList<NormalizedQuad>(2)
            if (pagesArr != null) {
                for (i in 0 until pagesArr.length()) {
                    parseQuad(pagesArr.optJSONObject(i))?.let { pages.add(it) }
                }
            }
            val spine = parseSpine(data.optJSONObject("spine"))
            val detectedLayout = when (data.optString("detectedLayout", "spread")) {
                BookCameraSettingsState.LAYOUT_SINGLE -> BookCameraSettingsState.LAYOUT_SINGLE
                else -> BookCameraSettingsState.LAYOUT_SPREAD
            }
            val confidence = data.optDouble("confidence", 0.0)
            val stability = data.optDouble("stability", 0.0)
            val sceneChange = data.optDouble("sceneChange", 0.0)
            val guidance = data.optString("guidance", "no-page")
            val frameState = data.optJSONObject("frameState")?.toString()
            LivePreviewResult(
                pages = pages,
                spine = spine,
                detectedLayout = detectedLayout,
                confidence = if (confidence.isFinite()) confidence else 0.0,
                stability = if (stability.isFinite()) stability else 0.0,
                sceneChange = if (sceneChange.isFinite()) sceneChange else 0.0,
                guidance = guidance,
                frameStateJson = frameState,
            )
        } catch (_: Exception) {
            null
        }
    }

    fun parseClassifyLayout(envelopeJson: String): LayoutClassificationResult? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            val data = env.optJSONObject("data") ?: return null
            val layout = when (data.optString("layout", "")) {
                BookCameraSettingsState.LAYOUT_SINGLE -> BookCameraSettingsState.LAYOUT_SINGLE
                BookCameraSettingsState.LAYOUT_SPREAD -> BookCameraSettingsState.LAYOUT_SPREAD
                else -> return null
            }
            val spine = parseSpine(data.optJSONObject("spine"))
            LayoutClassificationResult(layout = layout, spine = spine)
        } catch (_: Exception) {
            null
        }
    }

    fun parseFingerprintDataJson(envelopeJson: String): String? {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return null
            env.optJSONObject("data")?.toString()
        } catch (_: Exception) {
            null
        }
    }

    fun parseIsPossibleDuplicate(envelopeJson: String): Boolean {
        return try {
            val env = JSONObject(envelopeJson)
            if (!env.optBoolean("ok", false)) return false
            val data = env.optJSONObject("data") ?: return false
            data.optBoolean("isPossibleDuplicate", false)
        } catch (_: Exception) {
            false
        }
    }
}

/**
 * State machine for page-turn auto-capture (spec section 5.3).
 *
 * - First capture fires as soon as page boundaries are detected and held steady.
 * - Subsequent captures wait for a noticeable scene change (turning the page)
 *   followed by renewed boundary detection and stability.
 */
internal class PageTurnTrigger {
    private enum class State {
        AWAITING_FIRST_STABLE,
        WAITING_FOR_TURN,
        TURN_DETECTED,
    }

    companion object {
        private const val REQUIRED_STABLE_FRAMES = 3
        private const val MIN_STABILITY = 0.78
        private const val TURN_SCENE_CHANGE_THRESHOLD = 0.12
        private const val CAPTURE_COOLDOWN_MS = 1200L
    }

    private var state: State = State.AWAITING_FIRST_STABLE
    private var stableFrames: Int = 0
    private var cooldownUntilMs: Long = 0L

    fun isWaitingForTurn(): Boolean = state == State.WAITING_FOR_TURN

    fun reset() {
        state = State.AWAITING_FIRST_STABLE
        stableFrames = 0
        cooldownUntilMs = 0L
    }

    fun onManualCapture(nowMs: Long) {
        state = State.WAITING_FOR_TURN
        stableFrames = 0
        cooldownUntilMs = nowMs + CAPTURE_COOLDOWN_MS
    }

    fun onFrame(result: LivePreviewResult, nowMs: Long): Boolean {
        if (nowMs < cooldownUntilMs) {
            stableFrames = 0
            return false
        }
        val hasPage = result.pages.isNotEmpty()
        val isSteady = hasPage && result.guidance == "ready" && result.stability >= MIN_STABILITY

        when (state) {
            State.AWAITING_FIRST_STABLE -> {
                if (isSteady) {
                    stableFrames += 1
                    if (stableFrames >= REQUIRED_STABLE_FRAMES) {
                        state = State.WAITING_FOR_TURN
                        stableFrames = 0
                        cooldownUntilMs = nowMs + CAPTURE_COOLDOWN_MS
                        return true
                    }
                } else {
                    stableFrames = 0
                }
            }

            State.WAITING_FOR_TURN -> {
                if (!hasPage || result.sceneChange >= TURN_SCENE_CHANGE_THRESHOLD) {
                    state = State.TURN_DETECTED
                    stableFrames = 0
                }
            }

            State.TURN_DETECTED -> {
                if (isSteady) {
                    stableFrames += 1
                    if (stableFrames >= REQUIRED_STABLE_FRAMES) {
                        state = State.WAITING_FOR_TURN
                        stableFrames = 0
                        cooldownUntilMs = nowMs + CAPTURE_COOLDOWN_MS
                        return true
                    }
                } else if (!hasPage || result.sceneChange >= TURN_SCENE_CHANGE_THRESHOLD) {
                    stableFrames = 0
                } else {
                    stableFrames = 0
                }
            }
        }
        return false
    }
}

/**
 * Checks remaining disk space before each capture (spec sections 5.3, 11, 14).
 */
internal object StorageGuard {
    // Tunable minimum free space headroom to safely store a full-resolution JPEG + metadata.
    const val MIN_FREE_BYTES_FOR_CAPTURE: Long = 40L * 1024L * 1024L

    fun availableBytesFor(targetDir: File): Long {
        var dir: File? = targetDir
        while (dir != null && !dir.exists()) {
            dir = dir.parentFile
        }
        if (dir == null) return 0L
        return try {
            StatFs(dir.absolutePath).availableBytes
        } catch (_: Exception) {
            Long.MAX_VALUE
        }
    }

    fun hasEnoughStorage(targetDir: File): Boolean =
        availableBytesFor(targetDir) >= MIN_FREE_BYTES_FOR_CAPTURE
}

/**
 * Serializes sidecar metadata matching `draft_store.rs`'s `IncomingSidecarMeta` (`<stem>.meta.json`).
 */
internal object CaptureMetadataBuilder {
    const val SETTINGS_FORMAT_VERSION = 1

    fun buildSidecarJson(
        resolvedLayout: String,
        split: NormalizedSpine?,
        fingerRemoval: Boolean,
        spreadOrder: String,
        possibleDuplicate: Boolean,
    ): String {
        val layout = when (resolvedLayout) {
            BookCameraSettingsState.LAYOUT_SINGLE -> BookCameraSettingsState.LAYOUT_SINGLE
            else -> BookCameraSettingsState.LAYOUT_SPREAD
        }
        val order = BookCameraSettingsState.normalizeSpreadOrder(spreadOrder)
        val settingsObj = JSONObject().apply {
            put("formatVersion", SETTINGS_FORMAT_VERSION)
            put("kind", "book")
            put("layout", layout)
            if (layout == BookCameraSettingsState.LAYOUT_SPREAD && split != null &&
                split.topX.isFinite() && split.bottomX.isFinite() &&
                split.topX > 0.0 && split.topX < 1.0 &&
                split.bottomX > 0.0 && split.bottomX < 1.0
            ) {
                put(
                    "split",
                    JSONObject().apply {
                        put("topX", split.topX)
                        put("bottomX", split.bottomX)
                    },
                )
            } else {
                put("split", JSONObject.NULL)
            }
            put("finger", fingerRemoval)
            put("order", order)
        }
        return JSONObject().apply {
            put("origin", "book-camera")
            put("settings", settingsObj)
            put("possibleDuplicate", possibleDuplicate)
        }.toString()
    }
}

/**
 * Writes each captured original and its `.meta.json` sidecar atomically into `incoming/`.
 *
 * Crash safety (spec section 11):
 * 1. CameraX writes JPEG into `.shot-NNNN.jpg.tmp` (ignored & swept by `ingest_incoming` if
 *    the process dies mid-write).
 * 2. Metadata is written and fsynced to `.shot-NNNN.meta.json.tmp` and renamed to
 *    `shot-NNNN.meta.json` first (orphaned sidecars without a paired image are cleaned by Rust).
 * 3. `.shot-NNNN.jpg.tmp` is renamed to `shot-NNNN.jpg` last, making the capture atomically visible.
 */
internal class AtomicCaptureWriter(private val incomingDir: File) {
    private var nextIndex: Int = scanStartingIndex(incomingDir)

    @Synchronized
    fun allocateSlot(): CaptureSlot {
        if (!incomingDir.exists()) {
            incomingDir.mkdirs()
        }
        val index = nextIndex
        nextIndex += 1
        val stem = String.format(Locale.US, "shot-%04d", index)
        return CaptureSlot(
            index = index,
            tempJpeg = File(incomingDir, ".$stem.jpg.tmp"),
            finalJpeg = File(incomingDir, "$stem.jpg"),
            tempMeta = File(incomingDir, ".$stem.meta.json.tmp"),
            finalMeta = File(incomingDir, "$stem.meta.json"),
        )
    }

    fun commit(slot: CaptureSlot, sidecarMetaJson: String): Boolean {
        return try {
            FileOutputStream(slot.tempMeta).use { out ->
                out.write(sidecarMetaJson.toByteArray(Charsets.UTF_8))
                out.flush()
                out.fd.sync()
            }
            if (!renameOrCopy(slot.tempMeta, slot.finalMeta)) {
                cleanupTemp(slot)
                return false
            }
            if (!renameOrCopy(slot.tempJpeg, slot.finalJpeg)) {
                slot.finalMeta.delete()
                cleanupTemp(slot)
                return false
            }
            true
        } catch (_: Exception) {
            slot.finalMeta.delete()
            cleanupTemp(slot)
            false
        }
    }

    fun cleanupTemp(slot: CaptureSlot) {
        slot.tempJpeg.delete()
        slot.tempMeta.delete()
    }

    private fun renameOrCopy(src: File, dest: File): Boolean {
        if (src.renameTo(dest)) return true
        return try {
            src.inputStream().use { input ->
                FileOutputStream(dest).use { output ->
                    input.copyTo(output)
                    output.flush()
                    output.fd.sync()
                }
            }
            src.delete()
            true
        } catch (_: Exception) {
            dest.delete()
            false
        }
    }

    companion object {
        private val SHOT_PATTERN = Regex("^shot-(\\d+)\\.(jpg|jpeg|png)$", RegexOption.IGNORE_CASE)

        private fun scanStartingIndex(dir: File): Int {
            val files = dir.listFiles() ?: return 1
            var highest = 0
            for (file in files) {
                val match = SHOT_PATTERN.matchEntire(file.name) ?: continue
                val n = match.groupValues[1].toIntOrNull() ?: continue
                if (n > highest) highest = n
            }
            return highest + 1
        }
    }
}

/**
 * Converts a CameraX YUV_420_888 [ImageProxy] directly into a downscaled upright
 * packed 8-bit RGB buffer for [ScanEngineNative.detectLivePreviewRgb].
 */
internal object ImageProxyRgbConverter {
    private const val MAX_PREVIEW_LONG_SIDE = 320

    fun toUprightRgb(image: ImageProxy): RgbFrame? {
        if (image.format != ImageFormat.YUV_420_888 || image.planes.size < 3) return null
        val srcW = image.width
        val srcH = image.height
        if (srcW <= 0 || srcH <= 0) return null

        val longest = max(srcW, srcH)
        val scale = if (longest > MAX_PREVIEW_LONG_SIDE) {
            MAX_PREVIEW_LONG_SIDE.toFloat() / longest.toFloat()
        } else {
            1f
        }
        val sampledW = (srcW * scale).roundToInt().coerceAtLeast(16)
        val sampledH = (srcH * scale).roundToInt().coerceAtLeast(16)
        val rotation = ((image.imageInfo.rotationDegrees % 360) + 360) % 360
        val outW = if (rotation == 90 || rotation == 270) sampledH else sampledW
        val outH = if (rotation == 90 || rotation == 270) sampledW else sampledH

        val yPlane = image.planes[0]
        val uPlane = image.planes[1]
        val vPlane = image.planes[2]
        val yBuf = yPlane.buffer
        val uBuf = uPlane.buffer
        val vBuf = vPlane.buffer
        val yRowStride = yPlane.rowStride
        val yPixelStride = yPlane.pixelStride
        val uRowStride = uPlane.rowStride
        val uPixelStride = uPlane.pixelStride
        val vRowStride = vPlane.rowStride
        val vPixelStride = vPlane.pixelStride

        val out = ByteArray(outW * outH * 3)
        val xStep = srcW.toFloat() / sampledW.toFloat()
        val yStep = srcH.toFloat() / sampledH.toFloat()

        for (sy in 0 until sampledH) {
            val srcY = (sy * yStep).toInt().coerceIn(0, srcH - 1)
            val uvRow = srcY shr 1
            val yRowOffset = srcY * yRowStride
            val uRowOffset = uvRow * uRowStride
            val vRowOffset = uvRow * vRowStride

            for (sx in 0 until sampledW) {
                val srcX = (sx * xStep).toInt().coerceIn(0, srcW - 1)
                val uvCol = srcX shr 1

                val yVal = (yBuf.get(yRowOffset + srcX * yPixelStride).toInt() and 0xFF)
                val uVal = (uBuf.get(uRowOffset + uvCol * uPixelStride).toInt() and 0xFF) - 128
                val vVal = (vBuf.get(vRowOffset + uvCol * vPixelStride).toInt() and 0xFF) - 128

                // Standard integer BT.601 YUV -> RGB conversion.
                val r = (yVal + ((1436 * vVal) shr 10)).coerceIn(0, 255)
                val g = (yVal - ((352 * uVal + 731 * vVal) shr 10)).coerceIn(0, 255)
                val b = (yVal + ((1815 * uVal) shr 10)).coerceIn(0, 255)

                val dx: Int
                val dy: Int
                when (rotation) {
                    90 -> {
                        dx = sampledH - 1 - sy
                        dy = sx
                    }
                    180 -> {
                        dx = sampledW - 1 - sx
                        dy = sampledH - 1 - sy
                    }
                    270 -> {
                        dx = sy
                        dy = sampledW - 1 - sx
                    }
                    else -> {
                        dx = sx
                        dy = sy
                    }
                }
                val dstIdx = (dy * outW + dx) * 3
                out[dstIdx] = r.toByte()
                out[dstIdx + 1] = g.toByte()
                out[dstIdx + 2] = b.toByte()
            }
        }
        return RgbFrame(out, outW, outH)
    }
}
