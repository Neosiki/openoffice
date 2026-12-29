package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray

@InvokeArg
class InkModelArgs {
    /** The engine's name for a language. */
    var tag: String = ""
    var wifiOnly: Boolean = false
}

@InvokeArg
class InkStrokeArgs {
    var x: FloatArray = FloatArray(0)
    var y: FloatArray = FloatArray(0)
    var t: LongArray? = null
}

@InvokeArg
class InkAreaArgs {
    var width: Float = 0f
    var height: Float = 0f
}

@InvokeArg
class InkLineArgs {
    var tag: String = ""
    var strokes: Array<InkStrokeArgs> = emptyArray()
    var area: InkAreaArgs? = null
    var before: String = ""
}

/**
 * Handwriting to text (`src/handwriting.rs`) with ML Kit, which is kept in [MlKitInkRuntime]. It is
 * not touched before a person asks for a model or a reading; [state] answers from what was written
 * down. Everything here runs on the main thread.
 */
@TauriPlugin
class IeumHandwritingPlugin(activity: Activity) : Plugin(activity) {
    private val app = activity.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private val shown = PageInFront<Activity, WebView>()
    private val runtime by lazy { MlKitInkRuntime(app) }

    /** Which models are on the phone. ML Kit has the last word whenever it is asked anyway. */
    private val record by lazy { app.getSharedPreferences("ieum_handwriting", Context.MODE_PRIVATE) }

    /** Who waits for which model. */
    private val waiting = mutableMapOf<String, MutableList<Invoke>>()

    override fun load(webView: WebView) {
        super.load(webView)
        shown.loaded(webView)
    }

    override fun onResume(activity: AppCompatActivity) {
        super.onResume(activity)
        shown.resumed(activity)
        activity.whenPageIsThere { shown.found(activity, it) }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        super.onDestroy(activity)
        shown.destroyed(activity)
    }

    @Command
    fun state(invoke: Invoke) {
        invoke.resolve(
            JSObject()
                .put("engine", "mlkit")
                .put("ready", JSONArray(models()))
                .put("downloading", JSONArray(waiting.keys)),
        )
    }

    @Command
    fun download(invoke: Invoke) {
        val args = invoke.parseArgs(InkModelArgs::class.java)
        // The first question to ML Kit after the app is installed takes it some twenty seconds: what
        // can be told without it is told at once. A model that the record knows of may be there, and
        // one that others wait for is on its way.
        if (args.tag !in models() && args.tag !in waiting) {
            val why = noNetwork(args.wifiOnly) ?: noRoom()
            if (why != null) return invoke.reject(why)
        }
        ifThere(args.tag, invoke, yes = { invoke.resolve() }, no = { fetch(args, invoke) })
    }

    @Command
    fun remove(invoke: Invoke) {
        val tag = invoke.parseArgs(InkModelArgs::class.java).tag
        if (tag !in models()) return invoke.resolve()
        runtime.remove(tag) { error ->
            if (error == null) {
                note(tag, false)
                invoke.resolve()
            } else {
                refuse(invoke, "FAILED: the model could not be deleted", error)
            }
        }
    }

    @Command
    fun recognize(invoke: Invoke) {
        val line = invoke.parseArgs(InkLineArgs::class.java)
        val read = {
            runtime.recognize(line) { candidates, error ->
                if (candidates != null) invoke.resolve(JSObject().put("candidates", candidates))
                else refuse(invoke, "FAILED: the line could not be read", error)
            }
        }
        ifThere(line.tag, invoke, yes = read, no = { invoke.reject("NO_MODEL: it is not on the phone") })
    }

    /** Asks ML Kit itself: a record that was restored on another phone comes without the models. */
    private fun ifThere(tag: String, invoke: Invoke, yes: () -> Unit, no: () -> Unit) {
        runtime.has(tag) { there ->
            if (there == null) return@has invoke.reject("NOT_AVAILABLE: ML Kit does not know $tag")
            note(tag, there)
            try {
                if (there) yes() else no()
            } catch (e: RuntimeException) {
                refuse(invoke, "FAILED: ML Kit broke", e)
            }
        }
    }

    private fun refuse(invoke: Invoke, why: String, error: Exception?) {
        Log.w(TAG, why, error)
        invoke.reject(why)
    }

    // ---- models ---------------------------------------------------------------------

    private fun fetch(args: InkModelArgs, invoke: Invoke) {
        val others = waiting[args.tag]
        if (others != null) {
            others += invoke
            return
        }
        val why = noNetwork(args.wifiOnly) ?: noRoom()
        if (why != null) return invoke.reject(why)
        val all = mutableListOf(invoke)
        runtime.download(args.tag, args.wifiOnly) { error ->
            if (error == null) {
                note(args.tag, true)
                end(args.tag, null)
            } else {
                // ML Kit does not say what it was.
                Log.w(TAG, "the model did not come", error)
                end(args.tag, noNetwork(args.wifiOnly) ?: noRoom() ?: "FAILED: the model did not come")
            }
        }
        waiting[args.tag] = all
        watch(args, all)
    }

    /**
     * ML Kit waits for a network for as long as it takes, and tells nobody. A person is told after a
     * while; should the model come later all the same, [note] says so.
     */
    private fun watch(args: InkModelArgs, all: List<Invoke>) {
        val begun = SystemClock.elapsedRealtime()
        var connected = begun
        val look = object : Runnable {
            override fun run() {
                if (waiting[args.tag] !== all) return
                val now = SystemClock.elapsedRealtime()
                val why = noNetwork(args.wifiOnly)
                if (why == null) connected = now
                if (why != null && now - connected > NETWORK_PATIENCE_MS) {
                    end(args.tag, why)
                } else if (now - begun > PATIENCE_MS) {
                    end(args.tag, "FAILED: the model takes too long")
                } else {
                    main.postDelayed(this, LOOK_MS)
                }
            }
        }
        main.postDelayed(look, LOOK_MS)
    }

    private fun end(tag: String, why: String?) {
        val all = waiting.remove(tag) ?: return
        all.forEach { if (why == null) it.resolve() else it.reject(why) }
        changed()
    }

    /** The same demands as ML Kit makes: Wi-Fi or a cable, and not paid by the amount. */
    private fun noNetwork(wifiOnly: Boolean): String? {
        val manager = app.getSystemService(ConnectivityManager::class.java)
        val network = manager?.getNetworkCapabilities(manager.activeNetwork)
            ?: return "OFFLINE: there is no network"
        val fixed = network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            network.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        val free = network.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
        return if (wifiOnly && !(fixed && free)) "NO_WIFI: only Wi-Fi was allowed" else null
    }

    private fun noRoom(): String? =
        if (app.filesDir.usableSpace < ROOM_BYTES) "NO_SPACE: too little room for a model" else null

    private fun models(): Set<String> = record.getStringSet(MODELS, null).orEmpty()

    private fun note(tag: String, there: Boolean) {
        val before = models()
        val after = if (there) before + tag else before - tag
        if (after == before) return
        record.edit().putStringSet(MODELS, after).apply()
        changed()
    }

    private fun changed() {
        try {
            shown.page?.evaluateJavascript("window.dispatchEvent(new CustomEvent('ieum:handwriting'));", null)
        } catch (_: RuntimeException) {
            // The web view is going away. The next page asks by itself.
        }
    }

    private companion object {
        const val TAG = "IeumHandwriting"
        const val MODELS = "models"

        const val LOOK_MS = 3_000L
        const val NETWORK_PATIENCE_MS = 20_000L
        const val PATIENCE_MS = 10 * 60_000L

        /** A model is at most 17 MB to fetch and 26 MB unpacked. */
        const val ROOM_BYTES = 60L * 1024 * 1024
    }
}
