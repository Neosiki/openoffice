package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import android.os.Process
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.io.File
import java.util.concurrent.Executors

/**
 * Receives the document scanner's pages, also when the app was stopped while the scanner was in
 * front.
 *
 * The system hands a result to whoever registered under the same key, in this process or a later
 * one, so the key is fixed and every main activity registers it. Where the pages go is written
 * down before the scanner opens. Pages nobody waits for any more stay in that folder, and the
 * Rust side (`commands/scan/received.rs`) puts them into a scan draft.
 *
 * No ML Kit class is touched before a result arrives.
 */
internal object ScannerResults {
    private const val RESULT_KEY = "ieum_doc_scan"
    private const val PREFS_NAME = "ieum_scan_launch"
    private const val KEY_DIR = "dir"
    private const val KEY_START_INDEX = "start_index"

    /** File names shared with received.rs. */
    private const val RECEIVING_FILE = "receiving"
    private const val RECEIVED_FILE = "received"

    private val ioExecutor = Executors.newSingleThreadExecutor()

    // Main thread only.
    private var watching = false
    private var launcher: ActivityResultLauncher<IntentSenderRequest>? = null
    private var waiting: Invoke? = null

    /** Called once the plugin runs; later activities of the same process register themselves. */
    fun attach(activity: Activity) {
        activity.runOnUiThread {
            if (watching) return@runOnUiThread
            watching = true
            val mainActivity = activity.javaClass
            activity.application.registerActivityLifecycleCallbacks(
                object : Application.ActivityLifecycleCallbacks {
                    override fun onActivityCreated(created: Activity, state: Bundle?) {
                        if (created.javaClass == mainActivity) register(created)
                    }

                    override fun onActivityResumed(resumed: Activity) {
                        if (resumed.javaClass == mainActivity) forgetAbandoned(resumed)
                    }

                    override fun onActivityStarted(activity: Activity) = Unit
                    override fun onActivityPaused(activity: Activity) = Unit
                    override fun onActivityStopped(activity: Activity) = Unit
                    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
                    override fun onActivityDestroyed(activity: Activity) = Unit
                },
            )
            register(activity)
            val state = (activity as? LifecycleOwner)?.lifecycle?.currentState
            if (state?.isAtLeast(Lifecycle.State.RESUMED) == true) forgetAbandoned(activity)
        }
    }

    /** A scan was opened and has not answered yet, maybe to a process that is gone. */
    fun isOpen(context: Context): Boolean = prefs(context).contains(KEY_DIR)

    /**
     * Results come before the activity resumes. In front again without one, and with nobody
     * waiting, the scanner was closed together with the app: the launch must not start ML Kit
     * with a later process.
     */
    private fun forgetAbandoned(context: Context) {
        if (waiting == null && isOpen(context)) prefs(context).edit().clear().apply()
    }

    /** A result that already arrived is delivered from inside this call. */
    private fun register(activity: Activity) {
        val host = activity as? ComponentActivity ?: return
        val context = activity.applicationContext
        launcher = host.activityResultRegistry.register(
            RESULT_KEY,
            ActivityResultContracts.StartIntentSenderForResult(),
        ) { result -> onResult(context, result) }
    }

    /** Main thread only. */
    fun launch(
        context: Context,
        request: IntentSenderRequest,
        destDir: String,
        startIndex: Int,
        invoke: Invoke,
    ) {
        val open = launcher
        if (open == null) {
            invoke.rejectLogged("INTERNAL_ERROR: the scanner result is not registered")
            return
        }
        waiting?.rejectLogged("USER_CANCELLED: replaced by another scan")
        waiting = invoke
        // Written before the scanner opens: from then on the app may be stopped at any time.
        prefs(context).edit()
            .putString(KEY_DIR, destDir)
            .putInt(KEY_START_INDEX, startIndex)
            .commit()
        RendererRestart.gate.scanOpened()
        try {
            open.launch(request)
        } catch (err: Exception) {
            RendererRestart.gate.scanSettled()
            waiting = null
            prefs(context).edit().clear().apply()
            invoke.rejectLogged("INTERNAL_ERROR: ${err.message ?: "failed to start scanner"}")
        }
    }

    /** Comes right before the activity resumes; [RestartGate] has to know of the copy by then. */
    private fun onResult(context: Context, result: ActivityResult) {
        val gate = RendererRestart.gate
        gate.savingStarted()
        val invoke = waiting
        waiting = null
        val saved = prefs(context)
        val dir = saved.getString(KEY_DIR, null)?.let(::File)
        val startIndex = saved.getInt(KEY_START_INDEX, 1).coerceAtLeast(1)
        saved.edit().clear().apply()
        if (dir == null || (invoke == null && !dir.isDirectory)) {
            gate.scanSettled()
            invoke?.rejectLogged("IO_ERROR: the scan folder is gone")
            return
        }
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            mark(dir, RECEIVED_FILE)
            gate.scanSettled()
            invoke?.rejectLogged("USER_CANCELLED: document scanner cancelled")
            return
        }
        if (invoke == null) {
            android.util.Log.w(SCAN_LOG_TAG, "scanner result for a stopped app, keeping its pages")
        }
        ioExecutor.execute {
            try {
                if (invoke != null) dir.mkdirs()
                mark(dir, RECEIVING_FILE, Process.myPid().toString())
                val pages = MlKitScanRuntime.savePages(context, data, dir, startIndex, gate::pageSaved)
                mark(dir, RECEIVED_FILE)
                if (pages.length() == 0) {
                    invoke?.rejectLogged("USER_CANCELLED: no pages scanned")
                } else {
                    invoke?.resolve(JSObject().apply { put("pages", pages) })
                }
            } catch (err: Exception) {
                // What was finished before the failure is still good.
                mark(dir, RECEIVED_FILE)
                val message = "IO_ERROR: ${err.message ?: "failed to save scan pages"}"
                if (invoke != null) invoke.rejectLogged(message)
                else android.util.Log.w(SCAN_LOG_TAG, message, err)
            } finally {
                gate.scanSettled()
            }
        }
    }

    private fun mark(dir: File, name: String, text: String = "") {
        try {
            if (dir.isDirectory) File(dir, name).writeText(text)
        } catch (err: Exception) {
            android.util.Log.w(SCAN_LOG_TAG, "could not mark the scan folder", err)
        }
    }

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
}
