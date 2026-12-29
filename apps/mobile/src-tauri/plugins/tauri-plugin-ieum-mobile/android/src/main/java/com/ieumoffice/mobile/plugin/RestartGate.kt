package com.ieumoffice.mobile.plugin

/**
 * Decides when the app may end itself to start over after its renderer is gone.
 *
 * Coming back from the document scanner, the system hands over the result right before the
 * activity resumes, and the pages are then copied in the background. Ending the process at that
 * moment would lose every page not copied yet. So a restart waits until the app is in front
 * (only then may it open itself again) and the scan is settled. Both waits end by themselves:
 * a result that does not come, or a copy that stops making progress, does not keep a dead page
 * on the screen.
 *
 * No Android class is used here, so the order of events runs in a plain JVM test.
 */
internal class RestartGate(
    private val clock: () -> Long,
    /** Runs the action after so many milliseconds. */
    private val later: (Long, () -> Unit) -> Unit,
    private val restart: () -> Unit,
) {
    private enum class Scan { NONE, OPEN, SAVING }

    private var scan = Scan.NONE
    private var inFront = false
    private var wanted = false
    private var done = false

    /** The last sign that the scan moves on, or since when the app is in front to see it. */
    private var alive = 0L

    /** The scanner is about to open; its result is still to come. */
    fun scanOpened() = step { scan = Scan.OPEN }

    /** The result is here and its pages are being copied. */
    fun savingStarted() = step { scan = Scan.SAVING }

    fun pageSaved() = step { }

    /** Pages kept, scan cancelled or failed: nothing is left to lose. */
    fun scanSettled() = step { scan = Scan.NONE }

    /** The renderer is gone. */
    fun request() = step { wanted = true }

    fun front(now: Boolean) = step { inFront = now }

    private fun step(change: () -> Unit) {
        val run = synchronized(this) {
            change()
            alive = clock()
            due()
        }
        if (run) restart()
    }

    private fun check() {
        if (synchronized(this) { due() }) restart()
    }

    /** True once, when it is time. Otherwise looks again when the current wait would be over. */
    private fun due(): Boolean {
        if (!wanted || !inFront || done) return false
        val patience = when (scan) {
            Scan.NONE -> 0L
            Scan.OPEN -> RESULT_WAIT_MS
            Scan.SAVING -> STALL_MS
        }
        val left = alive + patience - clock()
        if (left <= 0) {
            done = true
            return true
        }
        later(left, ::check)
        return false
    }

    internal companion object {
        /** The app is in front again, so the scanner has closed: its result is here or lost. */
        const val RESULT_WAIT_MS = 3_000L

        /** Longest time one page may take. */
        const val STALL_MS = 20_000L
    }
}
