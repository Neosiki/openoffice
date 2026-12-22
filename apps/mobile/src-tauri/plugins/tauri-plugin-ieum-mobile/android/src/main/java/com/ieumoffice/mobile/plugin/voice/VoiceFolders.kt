package com.ieumoffice.mobile.plugin.voice

import android.content.Context
import java.io.File

/** Session folders. Only an id ever crosses a border, never a path. */
internal object VoiceFolders {
    private val ID = Regex("[A-Za-z0-9-]{1,64}")

    fun isId(session: String?): Boolean = session != null && ID.matches(session)

    /** `voice/sessions/<id>` in the app's private data, the place `app_data_dir()` names in Rust. */
    fun of(context: Context, session: String): File {
        require(isId(session)) { "not a session id" }
        return File(context.dataDir, "voice/sessions/$session")
    }
}
