package com.ieumoffice.mobile.plugin

import java.lang.ref.WeakReference

/**
 * The page a plugin tells things to, while the system makes screens anew (CurrentScreen.kt). A screen
 * is an activity and its page the web view in it. Main thread only.
 *
 * Mostly the old screen is gone before the new one is in front. Where the new one was opened beside
 * it, the old one can still report its stop and its end after that: those are not the end of the page.
 */
internal class PageInFront<Screen : Any, Page : Any> {
    var page: Page? = null
        private set
    private var isLoaded = false
    private var front: WeakReference<Screen>? = null

    /** The first page, which Tauri tells of. Of the later ones it says nothing. */
    fun loaded(page: Page) {
        isLoaded = true
        this.page = page
    }

    fun resumed(screen: Screen) {
        front = WeakReference(screen)
    }

    /** [screen] has this page now. It may have left again while the page was being made. */
    fun found(screen: Screen, page: Page) {
        if (isLoaded && front?.get() === screen) this.page = page
    }

    /** Whether nothing of the app is in front once [screen] leaves. The first one may never have told that it came. */
    fun isLast(screen: Screen): Boolean = front?.get().let { it == null || it === screen }

    fun destroyed(screen: Screen) {
        if (isLast(screen)) page = null
    }
}
