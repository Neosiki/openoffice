package com.ieumoffice.mobile.plugin.voice

import android.app.Activity
import android.content.ComponentName
import android.content.pm.PackageManager
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors

@InvokeArg
class PrepareArgs {
    lateinit var folder: String
}

@InvokeArg
class PlayArgs {
    lateinit var data: String

    /** JSON text (`Stretch` in `voice/src/sounds.rs`). */
    lateinit var what: String
    lateinit var to: String
}

/**
 * Sound files from elsewhere, for the app's Rust (`src/sounds.rs`), which names the places. Answers
 * are the text of [VoiceSoundsService] in `text`.
 */
@TauriPlugin
class IeumSoundsPlugin(activity: Activity) : Plugin(activity) {
    private val app = activity.applicationContext
    private val link = SoundsLink(app)

    // Opening a file takes minutes and must not hold up the player.
    private val opening = Executors.newSingleThreadExecutor()
    private val playing = Executors.newSingleThreadExecutor()
    private val asking = Executors.newSingleThreadExecutor()

    /** Whether this build has voice notes. */
    private val available: Boolean by lazy {
        try {
            app.packageManager.getServiceInfo(ComponentName(app, VoiceSoundsService::class.java), 0)
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }

    private fun answer(invoke: Invoke, question: (IVoiceSounds) -> String) {
        // A file that ended the process is a broken one.
        val text = link.ask(question) ?: """{"why":"damaged"}"""
        invoke.resolve(JSObject().put("text", text))
    }

    @Command
    fun prepare(invoke: Invoke) {
        if (!available) return invoke.reject("not-available")
        val folder = invoke.parseArgs(PrepareArgs::class.java).folder
        opening.execute { answer(invoke) { it.prepare(folder) } }
    }

    @Command
    fun play(invoke: Invoke) {
        if (!available) return invoke.reject("not-available")
        val args = invoke.parseArgs(PlayArgs::class.java)
        playing.execute { answer(invoke) { it.play(args.data, args.what, args.to) } }
    }

    @Command
    fun progress(invoke: Invoke) {
        asking.execute {
            val text = link.askAlongside { it.progress() } ?: """{"done":0,"whole":0}"""
            invoke.resolve(JSObject().put("text", text))
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        asking.execute {
            link.askAlongside { it.stop() }
            invoke.resolve()
        }
    }
}
