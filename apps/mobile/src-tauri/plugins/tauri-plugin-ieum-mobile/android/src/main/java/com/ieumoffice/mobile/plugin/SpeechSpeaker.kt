package com.ieumoffice.mobile.plugin

import android.app.ActivityManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Log
import app.tauri.plugin.JSObject
import com.ieumoffice.mobile.plugin.voice.VoiceRecorderService
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.MissingResourceException

/**
 * Reads aloud with the speech engine that is chosen in the phone's settings, one run of pieces at a
 * time (`src/speech.rs`).
 *
 * - The text must not leave the phone. Only voices are listed and used that the engine calls
 *   installed and free of the network. `setLanguage` is not used: it lets the engine pick the voice.
 * - TextToSpeech cannot pause. The web side knows the last word, and a new run goes on from there.
 * - The engine is another app and may take its time, so it is asked on a thread of its own. All that
 *   is private here runs on that thread.
 */
internal class SpeechSpeaker(private val app: Context, private val tell: (JSONObject) -> Unit) {
    private val worker = lazy { Handler(HandlerThread("ieum-speech").apply { start() }.looper) }
    private val hands by worker

    @Volatile
    private var inFront = false

    private var tts: TextToSpeech? = null
    private var starting: TextToSpeech? = null
    private var starts = 0
    private val waiting = mutableListOf<Waiting>()
    private var known = emptyMap<String, Voice>()
    private var using: String? = null

    /** Until when an engine that names no voice may only be waking up (uptime). */
    private var wakingUntil = 0L

    /** Who asked for the voices of an engine that is waking up. Each is answered once. */
    private val asking = mutableListOf<Asking>()

    /** The run that counts. Once it is over, nothing more of it is taken or told. */
    private var current = 0L
    private var over = true

    /** The pieces that the engine has and has not finished. */
    private val held = mutableListOf<Int>()

    private val audio = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val focus = lazy {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(SOUND)
            // Speech that only gets quieter cannot be followed.
            .setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener({ change -> focusChanged(change) }, hands)
            .build()
    }
    private var hasFocus = false

    /** A call or a message has the sound, and the system will say when it is over. */
    private var waitsForFocus = false

    private class Waiting(val refuse: (String) -> Unit, val use: (TextToSpeech) -> Unit)

    private class Asking(val answer: (JSObject) -> Unit, val refuse: (String) -> Unit)

    /** On the main thread. */
    fun front(on: Boolean) {
        inFront = on
        if (on || !worker.isInitialized()) return
        hands.post {
            halt("background")
            dropFocus()
            // Out there the person may choose another engine, or fetch a voice.
            letGo()
        }
    }

    fun voices(answer: (JSObject) -> Unit, refuse: (String) -> Unit) {
        hands.post { safely(refuse) { list(answer, refuse, again = true) } }
    }

    /** [answer] gets null, or why not. */
    fun speak(run: Long, pieces: Array<SpeechPieceArgs>, answer: (String?) -> Unit) {
        hands.post {
            safely(answer) {
                if (run < current) return@safely answer("LATE: a newer run came first")
                // The page has ended it, or was told why it ended. It must not hear another reason.
                if (run == current && over) return@safely answer(null)
                if (run > current) {
                    // Another reader may still be at it, and has to know.
                    halt("interrupted")
                    current = run
                    over = false
                }
                withEngine(answer) { engine ->
                    if (run != current || over) return@withEngine answer(null)
                    answer(silentBecause() ?: pieces.firstNotNullOfOrNull { give(engine, it) })
                }
            }
        }
    }

    fun stop(run: Long, answer: () -> Unit) {
        hands.post {
            if (run >= current) {
                current = run
                silence()
                dropFocus()
            }
            answer()
        }
    }

    // ---- the engine -----------------------------------------------------------------

    /** Hands [use] the engine, and starts it first if need be. That can take a second or two. */
    private fun withEngine(refuse: (String) -> Unit, use: (TextToSpeech) -> Unit) {
        val ready = tts
        if (ready != null) return use(ready)
        waiting += Waiting(refuse, use)
        if (starting != null) return
        val number = ++starts
        // It answers on the main thread, or from within the constructor, or never.
        starting = TextToSpeech(app) { status -> hands.post { started(number, status) } }
        hands.postDelayed({ started(number, TextToSpeech.ERROR) }, START_MS)
    }

    private fun started(number: Int, status: Int) {
        val engine = starting ?: return
        if (number != starts) return
        starting = null
        val all = waiting.toList()
        waiting.clear()
        if (status == TextToSpeech.SUCCESS) {
            engine.setAudioAttributes(SOUND)
            engine.setOnUtteranceProgressListener(progress)
            tts = engine
            wakingUntil = SystemClock.uptimeMillis() + WAKING_MS
            all.forEach { safely(it.refuse) { it.use(engine) } }
        } else {
            val why = if (engine.engines.isEmpty()) NO_ENGINE else "FAILED: the engine did not start"
            engine.shutdown()
            all.forEach { it.refuse(why) }
        }
    }

    private fun letGo() {
        (tts ?: starting)?.shutdown()
        tts = null
        starting = null
        known = emptyMap()
        using = null
        val all = waiting.map { it.refuse } + takeAsking().map { it.refuse }
        waiting.clear()
        all.forEach { it(NOT_IN_FRONT) }
    }

    private fun safely(refuse: (String) -> Unit, what: () -> Unit) {
        try {
            what()
        } catch (e: RuntimeException) {
            // Some phones' engines answer with nothing where Android expects something.
            Log.w(TAG, "the engine broke", e)
            refuse("FAILED: the engine broke")
        }
    }

    private fun list(answer: (JSObject) -> Unit, refuse: (String) -> Unit, again: Boolean) {
        if (!inFront) return refuse(NOT_IN_FRONT)
        withEngine({ why -> if (why == NO_ENGINE) answer(describe(null)) else refuse(why) }) { engine ->
            if (learn(engine)) {
                if (!waking()) return@withEngine answer(describe(engine))
                asking += Asking(answer, refuse)
                if (asking.size == 1) hands.postDelayed(askAgain, ASK_MS)
                return@withEngine
            }
            // The engine was ended while nothing was read, which nobody tells.
            startOver()
            if (again) list(answer, refuse, false) else refuse("FAILED: the engine does not answer")
        }
    }

    /**
     * An engine that was not running says it is ready before it knows its voices. Its list is not
     * empty then: Google's names hundreds, and none that can be used. It is given a moment from its
     * start, not from each question: a phone without a voice waits only once.
     */
    private fun waking() = known.isEmpty() && SystemClock.uptimeMillis() < wakingUntil

    private val askAgain = object : Runnable {
        override fun run() {
            val engine = tts ?: return
            if (!learn(engine)) {
                startOver()
            } else if (waking()) {
                hands.postDelayed(this, ASK_MS)
            } else {
                answerAsking(engine)
            }
        }
    }

    /** Lets the engine go, and asks a new one for those who still wait. */
    private fun startOver() {
        val all = takeAsking()
        letGo()
        all.forEach { safely(it.refuse) { list(it.answer, it.refuse, again = false) } }
    }

    private fun answerAsking(engine: TextToSpeech) {
        takeAsking().forEach { safely(it.refuse) { it.answer(describe(engine)) } }
    }

    private fun takeAsking(): List<Asking> {
        hands.removeCallbacks(askAgain)
        return asking.toList().also { asking.clear() }
    }

    /** Looks which voices can be used. False: the engine is gone. */
    private fun learn(engine: TextToSpeech): Boolean {
        val all = try {
            engine.voices
        } catch (_: RuntimeException) {
            null
        } ?: return false
        known = all.filter { voice ->
            !voice.isNetworkConnectionRequired &&
                voice.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true
        }.associateBy { it.name }
        if (known.isEmpty()) Log.i(TAG, "no voice to use among ${all.size}")
        return true
    }

    private fun describe(engine: TextToSpeech?): JSObject {
        val answer = JSObject()
            .put("engine", JSONObject.NULL)
            .put("voices", JSONArray())
            // Android 8 refuses a text of exactly this length.
            .put("maxText", TextToSpeech.getMaxSpeechInputLength() - 1)
        if (engine == null) return answer
        val id = engine.defaultEngine.orEmpty()
        val name = engine.engines.firstOrNull { it.name == id }?.label ?: id
        val usual = try {
            engine.defaultVoice?.name
        } catch (_: RuntimeException) {
            null
        }
        val voices = known.values.sortedBy { it.name }.map { voice ->
            JSONObject()
                .put("id", voice.name)
                .put("name", voice.name)
                .put("lang", tagOf(voice.locale))
                .put("quality", voice.quality)
                .put("preferred", voice.name == usual)
        }
        return answer
            .put("engine", JSONObject().put("id", id).put("name", name))
            .put("voices", JSONArray(voices))
    }

    /** Null, or why the engine did not take the piece. */
    private fun give(engine: TextToSpeech, piece: SpeechPieceArgs): String? {
        val voice = known[piece.voice] ?: return "NO_VOICE: it is not on the phone"
        // Setting it takes a turn in the engine's queue, which can be heard between two pieces.
        if (using != voice.name) {
            if (engine.setVoice(voice) != TextToSpeech.SUCCESS) return "NO_VOICE: the engine refused it"
            using = voice.name
        }
        engine.setSpeechRate(piece.rate)
        val taken = engine.speak(piece.text, TextToSpeech.QUEUE_ADD, ON_PHONE, "$current:${piece.n}")
        if (taken != TextToSpeech.SUCCESS) return "FAILED: the engine did not take the text"
        if (held.isEmpty()) {
            quiet = 0
            app.registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), null, hands)
            lookSoon()
        }
        held += piece.n
        return null
    }

    private val progress = object : UtteranceProgressListener() {
        override fun onStart(id: String?) {
            heard(id) { n -> tell(signal("start").put("n", n)) }
        }

        override fun onRangeStart(id: String?, start: Int, end: Int, frame: Int) {
            heard(id) { n -> tell(signal("range").put("n", n).put("start", start).put("end", end)) }
        }

        override fun onDone(id: String?) {
            heard(id) { n ->
                if (held.removeAll { it <= n } && held.isEmpty()) rest()
                tell(signal("done").put("n", n))
            }
        }

        // Not our own stop, after which the run is over: a screen reader empties the whole queue.
        override fun onStop(id: String?, interrupted: Boolean) {
            heard(id) {
                halt("interrupted")
                dropFocus()
            }
        }

        @Deprecated("Deprecated in Java")
        override fun onError(id: String?) {
            onError(id, TextToSpeech.ERROR)
        }

        override fun onError(id: String?, code: Int) {
            heard(id) {
                val missing = code == TextToSpeech.ERROR_NOT_INSTALLED_YET ||
                    code == TextToSpeech.ERROR_NETWORK || code == TextToSpeech.ERROR_NETWORK_TIMEOUT
                Log.w(TAG, "the engine failed: $code")
                halt(if (missing) "no-voice" else "failed")
                dropFocus()
            }
        }
    }

    /** The engine calls from several threads, and also about pieces of a run that is over. */
    private fun heard(id: String?, what: (Int) -> Unit) {
        val run = id?.substringBefore(':')?.toLongOrNull()
        val n = id?.substringAfter(':')?.toIntOrNull() ?: return
        hands.post {
            if (over || run != current) return@post
            quiet = 0
            what(n)
        }
    }

    // ---- when to be silent -------------------------------------------------------------

    private fun silentBecause(): String? = when {
        !inFront -> NOT_IN_FRONT
        recording() -> "RECORDING: a voice note is being recorded"
        !takeFocus() -> "BUSY: a call or another app has the sound"
        else -> null
    }

    private fun signal(type: String) = JSONObject().put("type", type).put("run", current)

    /** Ends the run and says why. */
    private fun halt(why: String) {
        if (over) return
        Log.i(TAG, "stopped: $why")
        silence()
        tell(signal("halt").put("why", why))
    }

    private fun silence() {
        over = true
        waitsForFocus = false
        if (held.isEmpty()) return
        held.clear()
        rest()
        tts?.stop()
    }

    /** The engine has nothing left to read. The sound is kept for a moment, as more may come. */
    private fun rest() {
        app.unregisterReceiver(noisy)
        lookSoon()
    }

    private fun lookSoon() {
        hands.removeCallbacks(look)
        hands.postDelayed(look, LOOK_MS)
    }

    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            halt("unplugged")
            dropFocus()
        }
    }

    /** How often in a row the engine was found idle with work to do. */
    private var quiet = 0

    /** What nobody tells: a recording has begun, the engine was ended, the page asks for no more. */
    private val look = object : Runnable {
        override fun run() {
            if (held.isEmpty()) {
                if (!waitsForFocus) dropFocus()
                return
            }
            quiet = if (tts?.isSpeaking == true) 0 else quiet + 1
            if (recording()) {
                halt("recording")
                dropFocus()
            } else if (quiet == IDLE_LOOKS) {
                halt("failed")
                dropFocus()
                letGo()
            } else {
                lookSoon()
            }
        }
    }

    private fun recording(): Boolean {
        // Deprecated because it lists only the app's own services by now, which is all it is for here.
        @Suppress("DEPRECATION")
        return app.getSystemService(ActivityManager::class.java)?.getRunningServices(Int.MAX_VALUE).orEmpty()
            .any { it.service.className == VoiceRecorderService::class.java.name && it.started }
    }

    private fun takeFocus(): Boolean {
        if (!hasFocus) {
            hasFocus = audio.requestAudioFocus(focus.value) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        }
        return hasFocus
    }

    private fun dropFocus() {
        hasFocus = false
        waitsForFocus = false
        if (focus.isInitialized()) audio.abandonAudioFocusRequest(focus.value)
    }

    private fun focusChanged(change: Int) {
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> {
                hasFocus = true
                if (waitsForFocus) {
                    waitsForFocus = false
                    tell(signal("again"))
                }
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                hasFocus = false
                if (!over) {
                    halt("interrupted")
                    // The request stays: it is how the end of the interruption is heard of.
                    waitsForFocus = true
                }
            }
            AudioManager.AUDIOFOCUS_LOSS -> {
                halt("interrupted")
                dropFocus()
            }
        }
    }

    // ---- languages -------------------------------------------------------------------

    /** Older engines name languages and regions with three letters. */
    private val shortLanguages by lazy {
        byLongName(Locale.getISOLanguages()) { Locale.forLanguageTag(it).isO3Language }
    }
    private val shortRegions by lazy {
        byLongName(Locale.getISOCountries()) { Locale.Builder().setRegion(it).build().isO3Country }
    }

    private fun byLongName(names: Array<String>, long: (String) -> String): Map<String, String> =
        names.mapNotNull { name ->
            try {
                long(name) to name
            } catch (_: MissingResourceException) {
                null
            }
        }.toMap()

    private fun tagOf(locale: Locale): String {
        val language = shortLanguages[locale.language] ?: locale.language
        val region = shortRegions[locale.country] ?: locale.country
        return if (region.isEmpty()) language else "$language-$region"
    }

    private companion object {
        const val TAG = "IeumSpeech"
        const val START_MS = 8_000L
        const val WAKING_MS = 3_000L
        const val ASK_MS = 300L
        const val LOOK_MS = 2_000L
        const val IDLE_LOOKS = 3

        const val NOT_IN_FRONT = "BACKGROUND: the app is not in front"
        const val NO_ENGINE = "NO_ENGINE: nothing on this phone reads aloud"

        val SOUND: AudioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()

        /** The voice decides since Android 5. Said once more, for engines that still listen to it. */
        @Suppress("DEPRECATION")
        val ON_PHONE = Bundle().apply {
            putBoolean(TextToSpeech.Engine.KEY_FEATURE_EMBEDDED_SYNTHESIS, true)
        }
    }
}
