package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import org.json.JSONObject

@InvokeArg
class SpeechPieceArgs {
    var n: Int = 0
    var text: String = ""
    var voice: String = ""
    var rate: Float = 1f
}

@InvokeArg
class SpeakArgs {
    var run: Long = 0
    var pieces: Array<SpeechPieceArgs> = emptyArray()
}

@InvokeArg
class StopSpeakingArgs {
    var run: Long = 0
}

/** Reading aloud: the door between the web side (`src/speech.rs`) and [SpeechSpeaker]. */
@TauriPlugin
class IeumSpeechPlugin(private val activity: Activity) : Plugin(activity) {
    private val main = Handler(Looper.getMainLooper())
    private val shown = PageInFront<Activity, WebView>()
    private val speaker = SpeechSpeaker(activity.applicationContext, ::tell)

    override fun load(webView: WebView) {
        super.load(webView)
        shown.loaded(webView)
        // A cold start brings the activity to the front before the plugins are there to hear it.
        val visible = (activity as? LifecycleOwner)?.lifecycle?.currentState
            ?.isAtLeast(Lifecycle.State.STARTED) == true
        if (visible) speaker.front(true)
    }

    override fun onResume(activity: AppCompatActivity) {
        super.onResume(activity)
        shown.resumed(activity)
        activity.whenPageIsThere { shown.found(activity, it) }
        speaker.front(true)
    }

    override fun onStop(activity: AppCompatActivity) {
        super.onStop(activity)
        if (shown.isLast(activity)) speaker.front(false)
    }

    override fun onDestroy(activity: AppCompatActivity) {
        super.onDestroy(activity)
        shown.destroyed(activity)
    }

    @Command
    fun voices(invoke: Invoke) {
        speaker.voices({ invoke.resolve(it) }, { invoke.reject(it) })
    }

    @Command
    fun speak(invoke: Invoke) {
        val args = invoke.parseArgs(SpeakArgs::class.java)
        speaker.speak(args.run, args.pieces) { why ->
            if (why == null) invoke.resolve() else invoke.reject(why)
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        val args = invoke.parseArgs(StopSpeakingArgs::class.java)
        speaker.stop(args.run) { invoke.resolve() }
    }

    /** [signal] holds numbers and fixed words, never text, so it can stand in a script as it is. */
    private fun tell(signal: JSONObject) {
        main.post {
            try {
                shown.page?.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('ieum:speech',{detail:$signal}));", null,
                )
            } catch (_: RuntimeException) {
                // The web view is going away.
            }
        }
    }
}
