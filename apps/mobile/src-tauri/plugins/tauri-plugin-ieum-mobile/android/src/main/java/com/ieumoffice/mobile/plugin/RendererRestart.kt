package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import java.lang.ref.WeakReference

/**
 * Starts the app again when the WebView's renderer process is gone.
 *
 * Without an answer the system ends the whole app. The dead page cannot be revived, so the app
 * starts over in a new process, the way it starts after any crash: documents come back from
 * their recovery copies, scans from their drafts. Called from the `onRenderProcessGone` that
 * `apps/mobile/.cargo/config.toml` puts into the generated RustWebViewClient.
 */
object RendererRestart {
    private const val TAG = "IeumRenderer"
    private const val PREFS_NAME = "ieum_renderer_restart"
    private const val KEY_TIMES = "times"

    /** After this many restarts within [WINDOW_MS] the system ends the app instead. */
    internal const val MAX_RESTARTS = 2
    internal const val WINDOW_MS = 60_000L

    private val main = Handler(Looper.getMainLooper())

    /** The activity whose page is dead. */
    private var dead = WeakReference<Activity>(null)

    /** [ScannerResults] tells it about a scan, so a restart never cuts off the copying. */
    internal val gate = RestartGate(
        clock = SystemClock::elapsedRealtime,
        later = { ms, action -> main.postDelayed(action, ms) },
        restart = { main.post { dead.get()?.let(::restart) } },
    )

    /** False hands the case to the system. */
    @JvmStatic
    fun onGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        val activity = activityOf(view.context)
        val front = (activity as? LifecycleOwner)?.lifecycle?.currentState
            ?.isAtLeast(Lifecycle.State.RESUMED) == true
        log(view.context, detail, front)
        if (activity == null) return false
        val recent = recentRestarts(activity)
        if (recent.size >= MAX_RESTARTS) {
            Log.e(TAG, "renderer gone ${recent.size + 1} times within a minute, giving up")
            return false
        }
        dead = WeakReference(activity)
        followFront(activity)
        gate.front(front)
        gate.request()
        return true
    }

    /** Pure rule, newest last. */
    internal fun stillRecent(times: List<Long>, now: Long): List<Long> =
        times.filter { it in (now - WINDOW_MS)..now }

    private fun log(context: Context, detail: RenderProcessGoneDetail, front: Boolean) {
        val memory = ActivityManager.MemoryInfo()
        (context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager)
            ?.getMemoryInfo(memory)
        val cause = if (detail.didCrash()) "crashed" else "killed by the system"
        Log.e(
            TAG,
            "renderer $cause, priority=${detail.rendererPriorityAtExit()} front=$front " +
                "availMb=${memory.availMem shr 20} totalMb=${memory.totalMem shr 20} " +
                "low=${memory.lowMemory} webview=${WebView.getCurrentWebViewPackage()?.versionName}",
        )
    }

    /** Something else (the document scanner, a file picker) may be in front and still answer. */
    private fun followFront(activity: Activity) {
        activity.application.registerActivityLifecycleCallbacks(
            object : Application.ActivityLifecycleCallbacks {
                override fun onActivityResumed(resumed: Activity) {
                    if (resumed === activity) gate.front(true)
                }

                override fun onActivityPaused(paused: Activity) {
                    if (paused === activity) gate.front(false)
                }

                override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit
                override fun onActivityStarted(activity: Activity) = Unit
                override fun onActivityStopped(activity: Activity) = Unit
                override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
                override fun onActivityDestroyed(activity: Activity) = Unit
            },
        )
    }

    private fun restart(activity: Activity) {
        val now = System.currentTimeMillis()
        val times = recentRestarts(activity) + now
        prefs(activity).edit().putString(KEY_TIMES, times.joinToString(",")).commit()
        val home = activity.packageManager.getLaunchIntentForPackage(activity.packageName)?.component
        if (home != null) activity.startActivity(Intent.makeRestartActivityTask(home))
        Runtime.getRuntime().exit(0)
    }

    private fun recentRestarts(context: Context): List<Long> {
        val times = prefs(context).getString(KEY_TIMES, null).orEmpty()
            .split(',').mapNotNull { it.toLongOrNull() }
        return stillRecent(times, System.currentTimeMillis())
    }

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun activityOf(context: Context?): Activity? {
        var at = context
        while (at is ContextWrapper) {
            if (at is Activity) return at
            at = at.baseContext
        }
        return null
    }
}
