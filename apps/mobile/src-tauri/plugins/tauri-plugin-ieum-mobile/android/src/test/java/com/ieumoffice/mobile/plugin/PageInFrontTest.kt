package com.ieumoffice.mobile.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PageInFrontTest {
    private class Screen

    private val shown = PageInFront<Screen, String>()
    private val old = Screen()
    private val new = Screen()

    private fun comes(screen: Screen, page: String) {
        shown.resumed(screen)
        shown.found(screen, page)
    }

    @Test
    fun aScreenMadeAnewBringsItsPage() {
        shown.loaded("old")
        comes(old, "old")
        assertTrue(shown.isLast(old))
        shown.destroyed(old)
        assertNull(shown.page)
        comes(new, "new")
        assertEquals("new", shown.page)
    }

    @Test
    fun anOldScreenThatEndsLateTakesNothingAway() {
        shown.loaded("old")
        comes(old, "old")
        comes(new, "new")
        assertFalse(shown.isLast(old))
        shown.destroyed(old)
        assertEquals("new", shown.page)
        assertTrue(shown.isLast(new))
    }

    @Test
    fun theFirstScreenMayComeBeforeThePluginsAreThere() {
        shown.loaded("old")
        assertTrue(shown.isLast(old))
        shown.destroyed(old)
        assertNull(shown.page)
    }

    @Test
    fun nothingIsTakenBeforeTheFirstPageIsLoaded() {
        comes(old, "early")
        assertNull(shown.page)
        shown.loaded("old")
        assertEquals("old", shown.page)
    }

    @Test
    fun aPageThatIsReadyTooLateIsNotTaken() {
        shown.loaded("old")
        shown.resumed(old)
        shown.resumed(new)
        shown.found(new, "new")
        shown.found(old, "old again")
        assertEquals("new", shown.page)
    }
}
