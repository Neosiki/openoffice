package com.ieumoffice.mobile.plugin

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RestartGateTest {
    private var now = 0L
    private val waits = mutableListOf<Pair<Long, () -> Unit>>()
    private val log = mutableListOf<String>()
    private val gate = RestartGate(
        clock = { now },
        later = { ms, action -> waits += (now + ms) to action },
        restart = { log += "restart@$now" },
    )

    private fun pass(ms: Long) {
        val until = now + ms
        while (true) {
            val next = waits.filter { it.first <= until }.minByOrNull { it.first } ?: break
            waits.remove(next)
            now = maxOf(now, next.first)
            next.second()
        }
        now = until
    }

    /** The reported order: renderer gone behind the scanner, result, resume, slow copy. */
    @Test
    fun allPagesAreCopiedBeforeTheRestart() {
        gate.front(true)
        gate.scanOpened()
        gate.front(false)
        gate.request()
        pass(120_000)
        gate.savingStarted()
        gate.front(true)
        repeat(30) {
            pass(900)
            log += "page"
            gate.pageSaved()
        }
        assertEquals(List(30) { "page" }, log)
        gate.scanSettled()
        assertEquals("restart@${120_000 + 27_000}", log.last())
        pass(300_000)
        assertEquals(31, log.size)
    }

    @Test
    fun aRendererThatDiesInFrontDuringTheCopyWaitsToo() {
        gate.front(true)
        gate.savingStarted()
        gate.pageSaved()
        gate.request()
        pass(10_000)
        gate.pageSaved()
        pass(15_000)
        assertTrue(log.isEmpty())
        gate.scanSettled()
        assertEquals(listOf("restart@25000"), log)
    }

    @Test
    fun aResultThatComesAfterTheResumeIsStillKept() {
        gate.scanOpened()
        gate.request()
        gate.front(true)
        pass(RestartGate.RESULT_WAIT_MS - 1)
        gate.savingStarted()
        pass(5_000)
        assertTrue(log.isEmpty())
        gate.scanSettled()
        assertEquals(1, log.size)
    }

    @Test
    fun aResultThatNeverComesDoesNotKeepADeadPageOnTheScreen() {
        gate.scanOpened()
        gate.request()
        pass(3_600_000)
        assertTrue("the scanner is still in front", log.isEmpty())
        gate.front(true)
        pass(RestartGate.RESULT_WAIT_MS)
        assertEquals(listOf("restart@3603000"), log)
    }

    @Test
    fun aCopyThatStopsMovingEndsTheWait() {
        gate.front(true)
        gate.savingStarted()
        gate.request()
        repeat(10) {
            pass(RestartGate.STALL_MS - 1)
            gate.pageSaved()
        }
        assertTrue("slow is not stuck", log.isEmpty())
        pass(RestartGate.STALL_MS)
        assertEquals(1, log.size)
    }

    @Test
    fun leavingWhileItCopiesPutsTheRestartOffUntilTheReturn() {
        gate.front(true)
        gate.savingStarted()
        gate.request()
        gate.front(false)
        gate.scanSettled()
        pass(600_000)
        assertTrue(log.isEmpty())
        gate.front(true)
        assertEquals(listOf("restart@600000"), log)
    }

    @Test
    fun aCopyHeldUpInTheBackgroundGetsItsTimeAgain() {
        gate.savingStarted()
        gate.request()
        pass(3_600_000)
        gate.front(true)
        pass(RestartGate.STALL_MS - 1)
        assertTrue(log.isEmpty())
        gate.scanSettled()
        assertEquals(1, log.size)
    }

    @Test
    fun withoutAScanItRestartsAtOnceInFrontAndNeverUnasked() {
        gate.front(true)
        gate.scanOpened()
        gate.savingStarted()
        gate.scanSettled()
        pass(600_000)
        assertTrue("nothing asked for a restart", log.isEmpty())
        gate.request()
        assertEquals(1, log.size)
        gate.request()
        assertEquals(1, log.size)
    }

    /** With real threads, as on the device: a copying thread, the main thread and a timer. */
    @Test
    fun theLastPageIsThereWhenTheProcessWouldEnd() {
        val timer = Executors.newSingleThreadScheduledExecutor()
        val copying = Executors.newSingleThreadExecutor()
        try {
            repeat(50) {
                val copied = AtomicInteger()
                val seen = AtomicInteger(-1)
                val ended = CountDownLatch(1)
                val real = RestartGate(
                    clock = { System.nanoTime() / 1_000_000 },
                    later = { ms, run -> timer.schedule(run, ms, TimeUnit.MILLISECONDS) },
                    restart = {
                        seen.set(copied.get())
                        ended.countDown()
                    },
                )
                real.scanOpened()
                real.request()
                real.savingStarted()
                copying.execute {
                    repeat(12) {
                        Thread.sleep(1)
                        copied.incrementAndGet()
                        real.pageSaved()
                    }
                    real.scanSettled()
                }
                real.front(true)
                assertTrue(ended.await(5, TimeUnit.SECONDS))
                assertEquals(12, seen.get())
            }
        } finally {
            timer.shutdownNow()
            copying.shutdownNow()
        }
    }
}
