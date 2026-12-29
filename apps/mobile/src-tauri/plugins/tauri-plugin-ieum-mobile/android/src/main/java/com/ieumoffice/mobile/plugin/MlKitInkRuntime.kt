package com.ieumoffice.mobile.plugin

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.work.Configuration
import androidx.work.WorkManager
import com.google.mlkit.common.MlKit
import com.google.mlkit.common.MlKitException
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.vision.digitalink.common.RecognitionCandidate
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognition
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModel
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModelIdentifier
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizer
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizerOptions
import com.google.mlkit.vision.digitalink.recognition.Ink
import com.google.mlkit.vision.digitalink.recognition.RecognitionContext
import com.google.mlkit.vision.digitalink.recognition.WritingArea
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CancellationException

/**
 * Google ML Kit's digital ink recognition. The app's manifest keeps ML Kit and WorkManager from
 * starting with the app; they start here, at the first use. Call it on the main thread, where it
 * answers too. ML Kit does its work on threads of its own.
 */
internal class MlKitInkRuntime(private val app: Context) {
    private val main = Handler(Looper.getMainLooper())

    private val models: RemoteModelManager by lazy {
        // ML Kit does not start without WorkManager, but would use it only for downloads that wait
        // until the phone is being charged. This app asks for none, so no work is left behind.
        once { WorkManager.initialize(app, Configuration.Builder().build()) }
        once { MlKit.initialize(app) }
        RemoteModelManager.getInstance()
    }

    /** By language. Each holds its model in memory. */
    private val recognizers = mutableMapOf<String, DigitalInkRecognizer>()
    private var running = 0
    private val rest = Runnable {
        recognizers.values.forEach { it.close() }
        recognizers.clear()
    }

    /** The scanner may have started ML Kit already. */
    private fun once(start: () -> Unit) {
        try {
            start()
        } catch (e: IllegalStateException) {
            if (e.message?.contains("already initialized", ignoreCase = true) != true) throw e
        }
    }

    private fun modelOf(tag: String): DigitalInkRecognitionModel? {
        val id = try {
            DigitalInkRecognitionModelIdentifier.fromLanguageTag(tag)
        } catch (_: MlKitException) {
            null
        }
        return id?.let { DigitalInkRecognitionModel.builder(it).build() }
    }

    /** Whether the model is on the phone. Null: ML Kit does not know the language. */
    fun has(tag: String, done: (Boolean?) -> Unit) {
        val model = modelOf(tag) ?: return done(null)
        models.isModelDownloaded(model).addOnCompleteListener { done(it.isSuccessful && it.result == true) }
    }

    /** [done] gets null, or what went wrong. */
    fun download(tag: String, wifiOnly: Boolean, done: (Exception?) -> Unit) {
        val model = modelOf(tag) ?: return done(IllegalArgumentException(tag))
        val conditions = DownloadConditions.Builder()
        if (wifiOnly) conditions.requireWifi()
        models.download(model, conditions.build()).addOnCompleteListener {
            done(if (it.isSuccessful) null else it.exception ?: CancellationException())
        }
    }

    fun remove(tag: String, done: (Exception?) -> Unit) {
        val model = modelOf(tag) ?: return done(IllegalArgumentException(tag))
        recognizers.remove(tag)?.close()
        models.deleteDownloadedModel(model).addOnCompleteListener {
            done(if (it.isSuccessful) null else it.exception ?: CancellationException())
        }
    }

    fun recognize(line: InkLineArgs, done: (JSONArray?, Exception?) -> Unit) {
        val model = modelOf(line.tag) ?: return done(null, IllegalArgumentException(line.tag))
        val recognizer = recognizers.getOrPut(line.tag) {
            DigitalInkRecognition.getClient(
                DigitalInkRecognizerOptions.builder(model).setMaxResultCount(MAX_CANDIDATES).build(),
            )
        }
        val context = RecognitionContext.builder().setPreContext(line.before)
        line.area?.let { context.setWritingArea(WritingArea(it.width, it.height)) }
        running++
        main.removeCallbacks(rest)
        recognizer.recognize(inkOf(line.strokes), context.build()).addOnCompleteListener { task ->
            running--
            if (running == 0) main.postDelayed(rest, REST_MS)
            if (task.isSuccessful) done(JSONArray(task.result.candidates.map(::describe)), null)
            else done(null, task.exception)
        }
    }

    private fun describe(candidate: RecognitionCandidate): JSONObject {
        val answer = JSONObject().put("text", candidate.text)
        // Only the models for shapes have scores.
        candidate.score?.let { answer.put("score", it.toDouble()) }
        return answer
    }

    private fun inkOf(strokes: Array<InkStrokeArgs>): Ink {
        val ink = Ink.builder()
        for (stroke in strokes) {
            val line = Ink.Stroke.builder()
            val times = stroke.t
            for (i in stroke.x.indices) {
                line.addPoint(
                    if (times == null) Ink.Point.create(stroke.x[i], stroke.y[i])
                    else Ink.Point.create(stroke.x[i], stroke.y[i], times[i]),
                )
            }
            ink.addStroke(line.build())
        }
        return ink.build()
    }

    private companion object {
        const val MAX_CANDIDATES = 5

        /** Lines are often read one after the other. */
        const val REST_MS = 60_000L
    }
}
