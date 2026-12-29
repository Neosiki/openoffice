package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.webkit.WebView
import app.tauri.plugin.PluginManager

/**
 * The main screen in use. The system can make it anew while the app runs (text size, display
 * size); Tauri makes each plugin once, with the [first] one, and never tells it of the next.
 */
internal fun currentActivity(first: Activity): Activity = PluginManager.activity ?: first

/** Calls [found] with the page of this screen, now or as soon as the screen gets one. Main thread only. */
internal fun Activity.whenPageIsThere(found: (WebView) -> Unit) {
    val content = findViewById<View>(android.R.id.content) ?: return
    pageIn(content)?.let(found) ?: content.viewTreeObserver.addOnGlobalLayoutListener(
        object : ViewTreeObserver.OnGlobalLayoutListener {
            override fun onGlobalLayout() {
                val page = pageIn(content) ?: return
                content.viewTreeObserver.removeOnGlobalLayoutListener(this)
                found(page)
            }
        },
    )
}

private fun pageIn(view: View): WebView? = when (view) {
    is WebView -> view
    is ViewGroup -> (0 until view.childCount).firstNotNullOfOrNull { pageIn(view.getChildAt(it)) }
    else -> null
}
