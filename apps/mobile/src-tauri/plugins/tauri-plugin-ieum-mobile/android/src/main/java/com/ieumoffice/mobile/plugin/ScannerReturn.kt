package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.app.Application
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.app.AppComponentFactory

/**
 * Readies ML Kit when the system brings back its scanner activity in a new process.
 *
 * The scanner itself belongs to Google Play services, but its result goes through
 * [SCANNER_ACTIVITY], which runs in this app and asks for ML Kit in its constructor. If the app
 * was stopped while the scanner was in front, the system starts a new process with exactly that
 * activity, before any code of ours that starts ML Kit: the app ended there and every scanned
 * page was lost.
 *
 * ML Kit still never starts with the app (decision 0194). The scanner activity exists only after
 * the person accepted the notice and pressed scan, so these are the moments it may start here:
 * - Android 9 and later: right before that very activity is made ([ScanComponentFactory]).
 * - Android 8 has no such moment. There [ScannerReturnProvider] runs at process start and looks
 *   for the launch [ScannerResults] wrote down before it opened the scanner.
 */
internal object ScannerReturn {
    /** Not a class reference: this name is compared for every activity the app makes. */
    const val SCANNER_ACTIVITY =
        "com.google.mlkit.vision.documentscanner.internal.GmsDocumentScanningDelegateActivity"

    fun needsMlKit(activityClass: String): Boolean = activityClass == SCANNER_ACTIVITY

    fun startsWithProcess(sdk: Int, scanOpen: () -> Boolean): Boolean =
        sdk < Build.VERSION_CODES.P && scanOpen()
}

/** Named in the manifest in place of the androidx factory it extends. */
@RequiresApi(Build.VERSION_CODES.P)
class ScanComponentFactory : AppComponentFactory() {
    private var app: Application? = null

    override fun instantiateApplicationCompat(cl: ClassLoader, className: String): Application =
        super.instantiateApplicationCompat(cl, className).also { app = it }

    override fun instantiateActivityCompat(
        cl: ClassLoader,
        className: String,
        intent: Intent?,
    ): Activity {
        // The application is attached and created by the time any activity is made.
        if (ScannerReturn.needsMlKit(className)) app?.let(MlKitScanRuntime::readyForScannerActivity)
        return super.instantiateActivityCompat(cl, className, intent)
    }
}

/** Holds no data; the system makes providers before the first activity of a process. */
class ScannerReturnProvider : ContentProvider() {
    override fun onCreate(): Boolean {
        val app = context?.applicationContext ?: return false
        if (ScannerReturn.startsWithProcess(Build.VERSION.SDK_INT) { ScannerResults.isOpen(app) }) {
            MlKitScanRuntime.readyForScannerActivity(app)
        }
        return false
    }

    override fun getType(uri: Uri): String? = null

    override fun query(
        uri: Uri,
        projection: Array<String>?,
        selection: String?,
        selectionArgs: Array<String>?,
        sortOrder: String?,
    ): Cursor? = null

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?): Int = 0

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0
}
