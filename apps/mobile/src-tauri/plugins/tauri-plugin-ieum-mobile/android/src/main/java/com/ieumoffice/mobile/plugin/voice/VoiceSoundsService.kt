package com.ieumoffice.mobile.plugin.voice

import android.app.Service
import android.content.Intent
import android.os.IBinder

/**
 * Opens sound files that came from elsewhere, and gives the player stretches of them. It runs in
 * `:hearing`, away from the app and from the recorder, and lives only while the app is bound to it.
 */
class VoiceSoundsService : Service() {
    override fun onBind(intent: Intent?): IBinder = object : IVoiceSounds.Stub() {
        override fun prepare(folder: String): String = SoundsCore.prepare(folder)
        override fun progress(): String = SoundsCore.progress()
        override fun stop() = SoundsCore.stop()
        override fun play(data: String, what: String, to: String): String =
            SoundsCore.play(data, what, to)
    }

    override fun onDestroy() {
        // Nobody waits for it any more, and the process may live on for a note that is written down.
        SoundsCore.stop()
        SoundsCore.close()
        super.onDestroy()
    }
}
