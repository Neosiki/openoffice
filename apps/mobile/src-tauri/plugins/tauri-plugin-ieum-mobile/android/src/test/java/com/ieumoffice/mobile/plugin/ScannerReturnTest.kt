package com.ieumoffice.mobile.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScannerReturnTest {
    /** An ML Kit update that renames its activity would bring the lost scans back silently. */
    @Test
    fun theNameIsStillTheActivityMlKitUses() {
        val found = Class.forName(ScannerReturn.SCANNER_ACTIVITY, false, javaClass.classLoader)
        assertEquals(ScannerReturn.SCANNER_ACTIVITY, found.name)
    }

    @Test
    fun onlyTheScannerActivityStartsMlKit() {
        assertTrue(ScannerReturn.needsMlKit(ScannerReturn.SCANNER_ACTIVITY))
        assertFalse(ScannerReturn.needsMlKit("com.ieumoffice.mobile.MainActivity"))
        assertFalse(ScannerReturn.needsMlKit("com.ieumoffice.mobile.plugin.BookCameraActivity"))
    }

    @Test
    fun aProcessStartsMlKitOnlyOnAndroid8WithAScanOpen() {
        assertTrue(ScannerReturn.startsWithProcess(26) { true })
        assertTrue(ScannerReturn.startsWithProcess(27) { true })
        assertFalse(ScannerReturn.startsWithProcess(26) { false })
        assertFalse(ScannerReturn.startsWithProcess(28) { true })
        assertFalse(ScannerReturn.startsWithProcess(36) { true })
    }
}
