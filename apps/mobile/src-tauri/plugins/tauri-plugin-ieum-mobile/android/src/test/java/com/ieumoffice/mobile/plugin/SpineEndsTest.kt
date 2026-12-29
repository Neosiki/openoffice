package com.ieumoffice.mobile.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SpineEndsTest {
    private fun quad(vararg p: Float) = NormalizedQuad(
        NormalizedPoint(p[0], p[1]),
        NormalizedPoint(p[2], p[3]),
        NormalizedPoint(p[4], p[5]),
        NormalizedPoint(p[6], p[7]),
    )

    @Test
    fun `one frame around both pages - the line ends on its slanted edges`() {
        val ends = spineEnds(
            listOf(quad(0f, 0.2f, 1f, 0.4f, 1f, 0.8f, 0f, 0.6f)),
            NormalizedSpine(0.5, 0.25),
        )!!
        assertEquals(0.3f, ends.first.y, 1e-4f)
        assertEquals(0.5f, ends.first.x, 1e-4f)
        assertEquals(0.65f, ends.second.y, 1e-4f)
        assertEquals(0.25f, ends.second.x, 1e-4f)
    }

    @Test
    fun `two frames - the edge under the line counts, not the highest corner`() {
        val left = quad(0.1f, 0.1f, 0.5f, 0.3f, 0.5f, 0.7f, 0.1f, 0.9f)
        val right = quad(0.5f, 0.3f, 0.9f, 0.1f, 0.9f, 0.9f, 0.5f, 0.7f)
        val ends = spineEnds(listOf(left, right), NormalizedSpine(0.5, 0.5))!!
        assertEquals(0.3f, ends.first.y, 1e-4f)
        assertEquals(0.7f, ends.second.y, 1e-4f)
    }

    @Test
    fun `a line in the gap between two frames takes the nearer corner`() {
        val left = quad(0.1f, 0.1f, 0.45f, 0.2f, 0.45f, 0.8f, 0.1f, 0.9f)
        val right = quad(0.6f, 0.3f, 0.9f, 0.1f, 0.9f, 0.9f, 0.6f, 0.7f)
        val ends = spineEnds(listOf(left, right), NormalizedSpine(0.5, 0.5))!!
        assertEquals(0.2f, ends.first.y, 1e-4f)
        assertEquals(0.8f, ends.second.y, 1e-4f)
    }

    @Test
    fun `no frame - no line`() {
        assertNull(spineEnds(emptyList(), NormalizedSpine(0.5, 0.5)))
    }
}
