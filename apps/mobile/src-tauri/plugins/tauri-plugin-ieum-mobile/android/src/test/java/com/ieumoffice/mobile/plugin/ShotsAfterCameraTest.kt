package com.ieumoffice.mobile.plugin

import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class ShotsAfterCameraTest {
    @get:Rule
    val folder = TemporaryFolder()

    private fun shots(vararg names: String): File = folder.root.also { root ->
        for (name in names) File(root, name).writeText("x")
    }

    @Test
    fun aCameraClosedWithoutAnAnswerLeavesWhatIsOnTheDisk() {
        val dir = shots("shot-0001.jpg", "shot-0001.meta.json", "shot-0002.jpg", ".shot-0003.jpg.tmp")
        assertEquals(2, shotsAfterCamera(null, dir))
    }

    @Test
    fun whatTheCameraSaidCounts() {
        assertEquals(0, shotsAfterCamera(0, shots("shot-0001.jpg")))
        assertEquals(5, shotsAfterCamera(5, folder.root))
        assertEquals(0, shotsAfterCamera(-1, folder.root))
    }

    @Test
    fun nothingWasShot() {
        assertEquals(0, shotsAfterCamera(null, folder.root))
        assertEquals(0, shotsAfterCamera(null, File(folder.root, "none")))
    }
}
