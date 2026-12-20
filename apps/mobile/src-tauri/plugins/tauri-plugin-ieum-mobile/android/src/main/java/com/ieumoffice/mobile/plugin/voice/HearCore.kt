package com.ieumoffice.mobile.plugin.voice

/**
 * Writing down in Rust (`hear/src/android.rs`): the line of notes, the engine and the models' files.
 * Only the `:hearing` process writes down; the app's process looks at the models and nothing more.
 */
internal object HearCore {
    init {
        System.loadLibrary("ieum_voice_hear")
    }

    /** Whether this processor can run the engine. It would end the process where it cannot. */
    @JvmStatic
    external fun canHear(): Boolean

    /** Before anything below. [voice] is the folder `voice` in the app's data. */
    @JvmStatic
    external fun open(voice: String)

    /** Puts a note into the line: null, or the word that says why not. */
    @JvmStatic
    external fun hear(job: String): String?

    /** Ends one note, or all when [session] is empty. [why] comes back in the line `ended`. */
    @JvmStatic
    external fun stop(session: String, why: String)

    /** "pause", "let-go", or "" to go on. */
    @JvmStatic
    external fun rest(how: String)

    /** The next line, "" when nothing happened in time. */
    @JvmStatic
    external fun next(waitMs: Long): String

    /** What is being written down, and `models`: which files are missing and where they go. */
    @JvmStatic
    external fun now(): String

    /** Checks a fetched model and takes it into use. False: it was not the right file and is gone. */
    @JvmStatic
    external fun accept(file: String): Boolean

    @JvmStatic
    external fun removeModels(): Boolean
}
