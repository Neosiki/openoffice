package com.ieumoffice.mobile.plugin.voice

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.RemoteException
import android.util.Log
import org.json.JSONObject

/**
 * The app's end of writing down, which happens in another process and goes on without this one. Lives
 * on the main thread.
 */
internal class HearLink(private val context: Context, private val changed: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val ends = HearEnds(context)
    private var hearing: IVoiceHearing? = null

    /** What the service did when it was last heard of, to know what its death has ended. */
    private var last: JSONObject? = null

    /** When the service was last attached to (wall clock), to find its end among the system's. */
    private var since = 0L

    /** Whether the app is on the screen. */
    private var inFront = false

    private val watcher = object : IVoiceWatcher.Stub() {
        override fun told(line: String) {
            main.post {
                report()
                changed()
            }
        }
    }

    private val connection: ServiceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val connected = IVoiceHearing.Stub.asInterface(service) ?: return
            hearing = connected
            since = System.currentTimeMillis()
            // It may have begun just before the app was left.
            ask { connected.front(inFront) }
            ask { connected.watch(watcher) }
            report()
            changed()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            hearing = null
            // This binding does not hear of the next one once the service has ended.
            context.unbindService(this)
            connect()
            died()
            changed()
        }
    }

    /** Attaches as soon as the service runs. Never starts it. */
    fun connect() {
        context.bindService(Intent(context, VoiceHearService::class.java), connection, 0)
    }

    /** [job] null fetches the models only. [done] gets null, or the word that says why not. */
    fun begin(job: String?, wifiOnly: Boolean?, language: String?, done: (String?) -> Unit) {
        val answer = Handler(Looper.getMainLooper()) { message: Message ->
            // The start said where the app was when it was asked for, which may be over.
            ask { it.front(inFront) }
            done(message.data.getString(VoiceHearService.REFUSAL))
            changed()
            true
        }
        val intent = VoiceHearService.begin(context, job, wifiOnly, language, inFront, Messenger(answer))
        try {
            if (inFront) context.startService(intent) else context.startForegroundService(intent)
        } catch (e: RuntimeException) {
            // ForegroundServiceStartNotAllowedException
            Log.w(LOG_TAG, "could not start writing down: ${e.javaClass.simpleName}")
            done("not-in-front")
        }
    }

    /** What happens now, or null when nothing does. */
    fun report(): JSONObject? =
        ask { JSONObject(it.report()) }?.takeIf { it.has("waiting") }.also { last = it }

    fun takeEnds(): List<JSONObject> = ends.take()

    fun front(inFront: Boolean) {
        this.inFront = inFront
        ask { it.front(inFront) }
    }

    fun stop(session: String) {
        ask { it.stop(session) }
    }

    /** Null: the service does not run, and whoever asks can do it. */
    fun removeModels(): Boolean? = ask { it.removeModels() }

    /**
     * The service ended. When it had something to do, its process was killed, by the engine or for its
     * memory. It is not begun again by itself: that could go on for ever.
     */
    private fun died() {
        val before = last ?: return
        last = null
        val waiting = before.getJSONArray("waiting")
        val notes = listOfNotNull(before.optJSONObject("current")) +
            (0 until waiting.length()).map(waiting::getJSONObject)
        val told = ends.peek()
        // The system may have wanted the memory, which the person can do something about. The main
        // thread does not wait for the system to note it down.
        val why = if (ProcessEnds.why(context, HEARING, since) == ProcessEnds.Why.MEMORY) "memory" else "died"
        for (note in notes) {
            // It had its text before, and nobody waits for the rest.
            if (note.optBoolean("quiet")) continue
            val session = note.getString("session")
            val redo = note.optBoolean("redo")
            if (told.any { it.optString("session") == session && it.optBoolean("redo") == redo }) continue
            ends.put(
                JSONObject().put("type", "ended").put("session", session).put("redo", redo)
                    .put("why", why),
            )
        }
    }

    private fun <T : Any> ask(question: (IVoiceHearing) -> T): T? = try {
        hearing?.let(question)
    } catch (_: RemoteException) {
        // Its process is gone; the connection says so next.
        null
    }

    private companion object {
        const val LOG_TAG = "IeumVoice"
        const val HEARING = ":hearing"
    }
}
