package com.example.feedback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class AiListeningTest {

    @Before
    fun resetController() {
        AiListeningController.setRecording(false, 0L)
        AiListeningController.setUploading(false, 0f)
        AiListeningController.setPendingUploadCount(0)
        AiListeningController.clearStatus()
    }

    @Test
    fun rapidTapCounter_triggersOnSeventhRapidTap_andResets() {
        val counter = RapidTapCounter(requiredTaps = 7, maxIntervalMs = 650L)
        var t = 1000L

        for (i in 1..6) {
            val res = counter.onTap(t)
            assertEquals(i, res.count)
            assertFalse(res.triggered)
            assertEquals(7 - i, res.remaining)
            t += 200L
        }

        val triggerRes = counter.onTap(t)
        assertEquals(7, triggerRes.count)
        assertTrue(triggerRes.triggered)
        assertEquals(0, triggerRes.remaining)

        // Next tap starts fresh at 1
        val afterReset = counter.onTap(t + 100L)
        assertEquals(1, afterReset.count)
        assertFalse(afterReset.triggered)
    }

    @Test
    fun rapidTapCounter_resetsWhenGapExceedsMaxInterval() {
        val counter = RapidTapCounter(requiredTaps = 7, maxIntervalMs = 650L)

        assertEquals(1, counter.onTap(1000L).count)
        assertEquals(2, counter.onTap(1300L).count)
        assertEquals(3, counter.onTap(1600L).count)

        // Gap of 700ms (> 650ms) resets to 1
        val afterSlowGap = counter.onTap(2300L)
        assertEquals(1, afterSlowGap.count)
        assertFalse(afterSlowGap.triggered)
    }

    @Test
    fun controller_recordsTaps_throttlesMoves_andPrunesExpiredMarkers() {
        AiListeningController.setRecording(true, 1000L)

        // Initial tap at 1000ms
        AiListeningController.recordTouch(100f, 200f, isTap = true, nowMs = 1000L)
        assertEquals(1, AiListeningController.touchMarkers.value.size)

        // Move at 1040ms should be throttled (< 100ms since last move, wait: lastMoveRecordedAtMs=0 so first move succeeds)
        AiListeningController.recordTouch(110f, 210f, isTap = false, nowMs = 1040L)
        assertEquals(2, AiListeningController.touchMarkers.value.size)

        // Move at 1080ms (40ms after 1040ms) should be throttled
        AiListeningController.recordTouch(120f, 220f, isTap = false, nowMs = 1080L)
        assertEquals(2, AiListeningController.touchMarkers.value.size)

        // Move at 1150ms (110ms after 1040ms) should be recorded
        AiListeningController.recordTouch(130f, 230f, isTap = false, nowMs = 1150L)
        assertEquals(3, AiListeningController.touchMarkers.value.size)

        // Prune at 1750ms -> markers at 1000 and 1040 are > 650ms old; 1150 is 600ms old (kept)
        AiListeningController.pruneExpiredMarkers(nowMs = 1750L)
        val remaining = AiListeningController.touchMarkers.value
        assertEquals(1, remaining.size)
        assertEquals(130f, remaining.first().x)
    }

    @Test
    fun computeChunkRanges_handlesZeroSingleExactAndMultiChunkSizes() {
        val twoMb = 2L * 1024L * 1024L

        assertTrue(computeChunkRanges(0L, twoMb).isEmpty())

        val single = computeChunkRanges(500_000L, twoMb)
        assertEquals(listOf(0L..499_999L), single)

        val exact = computeChunkRanges(twoMb, twoMb)
        assertEquals(listOf(0L..(twoMb - 1L)), exact)

        val fiveAndHalfMb = (5.5 * 1024.0 * 1024.0).toLong()
        val multi = computeChunkRanges(fiveAndHalfMb, twoMb)
        assertEquals(3, multi.size)
        assertEquals(0L..(twoMb - 1L), multi[0])
        assertEquals(twoMb..(2L * twoMb - 1L), multi[1])
        assertEquals((2L * twoMb)..(fiveAndHalfMb - 1L), multi[2])
    }
}
