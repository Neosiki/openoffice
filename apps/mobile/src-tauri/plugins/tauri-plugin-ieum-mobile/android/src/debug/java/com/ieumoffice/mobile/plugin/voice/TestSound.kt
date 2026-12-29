package com.ieumoffice.mobile.plugin.voice

import android.content.Context
import java.io.File
import kotlin.math.PI
import kotlin.math.sin

/**
 * A known sound in the microphone's place, so that a test can tell which part of it is missing
 * from the note. Debug builds only, and only while `voice/test-sound` lies in the app's data. The
 * microphone is still opened and read, so timing, calls and other apps act as they always do.
 *
 * Where the system gives zeros because another app has the microphone, there is no tone either. A
 * phone does not always say so of a microphone that was opened meanwhile (Galaxy S21, Android 15),
 * so the zeros themselves count, but only once the microphone has given anything else: an emulator
 * without a sound card gives nothing but zeros.
 *
 * The value of a sample depends only on when it was captured: a tone that climbs from 400 to 2000 Hz
 * every ten seconds. `scripts/voice-test-sound.mjs` reads the times back from a note.
 */
internal class TestSound private constructor(private val rate: Int) {
    private var next = -1L

    /** [endMs]: when the last sample was captured. Counts by itself after the first piece. */
    fun replace(piece: ShortArray, count: Int, endMs: Long, silenced: Boolean) {
        if (next < 0) next = endMs * rate / 1000 - count
        val isZero = (0 until count).all { piece[it] == 0.toShort() }
        if (!isZero) hasHeard = true
        val isTaken = silenced || (isZero && hasHeard)
        for (i in 0 until count) piece[i] = if (isTaken) 0 else value(next + i)
        next += count
    }

    private fun value(sample: Long): Short {
        val t = (sample % (PERIOD_S * rate)).toDouble() / rate
        val turns = LOW * t + (HIGH - LOW) * t * t / (2 * PERIOD_S)
        return (sin(2 * PI * turns) * 12_000).toInt().toShort()
    }

    companion object {
        private const val PERIOD_S = 10L
        private const val LOW = 400.0
        private const val HIGH = 2_000.0

        /** A microphone of this process has given real sound. */
        @Volatile private var hasHeard = false

        fun open(context: Context, rate: Int): TestSound? =
            if (File(context.dataDir, "voice/test-sound").exists()) TestSound(rate) else null
    }
}
