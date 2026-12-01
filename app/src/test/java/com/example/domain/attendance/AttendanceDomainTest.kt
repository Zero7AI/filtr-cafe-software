package com.example.domain.attendance

import com.example.data.entity.AttendanceLogEntity
import com.example.data.entity.StaffRosterEntity
import com.example.ui.FiltrTab
import com.example.ui.STAFF_ALLOWED_TABS
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import kotlin.math.cos

class AttendanceDomainTest {

    private val storeLat = 12.9716
    private val storeLng = 77.5946

    private fun offsetLat(baseLat: Double, northMeters: Double): Double {
        return baseLat + (northMeters / 111_320.0)
    }

    private fun offsetLng(baseLat: Double, baseLng: Double, eastMeters: Double): Double {
        return baseLng + (eastMeters / (111_320.0 * cos(Math.toRadians(baseLat))))
    }

    @Test
    fun `normalizeStaffKey and buildLogId normalize casing and punctuation`() {
        assertEquals("rohan_kumar", AttendanceCalculator.normalizeStaffKey("  Rohan   Kumar! "))
        assertEquals("staff", AttendanceCalculator.normalizeStaffKey("   "))
        assertEquals("2026-11-25_asha_nair", AttendanceCalculator.buildLogId("2026-11-25", " Asha Nair "))
    }

    @Test
    fun `haversine distance and geofence evaluate 50m and 100m accurately`() {
        val exactDistance = AttendanceCalculator.calculateDistanceMeters(storeLat, storeLng, storeLat, storeLng)
        assertEquals(0.0, exactDistance, 0.01)

        // ~50m north of store
        val lat50m = offsetLat(storeLat, 50.0)
        val dist50m = AttendanceCalculator.calculateDistanceMeters(storeLat, storeLng, lat50m, storeLng)
        assertEquals(50.0, dist50m, 1.0)

        val config50m = StoreGeofenceConfig(latitude = storeLat, longitude = storeLng, radiusMeters = 50.0)
        val inside45m = AttendanceCalculator.evaluateGeofence(offsetLat(storeLat, 45.0), storeLng, config50m)
        assertTrue(inside45m.isInside)
        assertTrue(inside45m.distanceMeters < 50.0)
        assertEquals(50.0, inside45m.allowedRadiusMeters, 0.001)

        val outside55mOn50m = AttendanceCalculator.evaluateGeofence(offsetLat(storeLat, 55.0), storeLng, config50m)
        assertFalse(outside55mOn50m.isInside)
        assertTrue(outside55mOn50m.distanceMeters > 50.0)

        // ~100m diagonal/east checks
        val config100m = StoreGeofenceConfig(latitude = storeLat, longitude = storeLng, radiusMeters = 100.0)
        val inside95m = AttendanceCalculator.evaluateGeofence(
            storeLat,
            offsetLng(storeLat, storeLng, 95.0),
            config100m
        )
        assertTrue(inside95m.isInside)
        assertEquals(95.0, inside95m.distanceMeters, 1.5)

        val outside110m = AttendanceCalculator.evaluateGeofence(
            storeLat,
            offsetLng(storeLat, storeLng, 110.0),
            config100m
        )
        assertFalse(outside110m.isInside)
        assertEquals(110.0, outside110m.distanceMeters, 1.5)
    }

    @Test
    fun `unconfigured store location rejects geofence even at origin`() {
        val unconfigured = StoreGeofenceConfig()
        assertFalse(unconfigured.isConfigured)
        val result = AttendanceCalculator.evaluateGeofence(0.0, 0.0, unconfigured)
        assertFalse(result.isInside)
    }

    @Test
    fun `worked duration calculates minutes and formats hours cleanly`() {
        val checkIn = 1_700_000_000_000L
        val checkOut9h15m = checkIn + ((9 * 60 + 15) * 60_000L)
        val checkOut8h = checkIn + (8 * 60 * 60_000L)
        val checkOut45m = checkIn + (45 * 60_000L)

        assertEquals(555, AttendanceCalculator.calculateWorkedMinutes(checkIn, checkOut9h15m))
        assertEquals("9h 15m", AttendanceCalculator.formatWorkedDuration(555))

        assertEquals(480, AttendanceCalculator.calculateWorkedMinutes(checkIn, checkOut8h))
        assertEquals("8h", AttendanceCalculator.formatWorkedDuration(480))

        assertEquals(45, AttendanceCalculator.calculateWorkedMinutes(checkIn, checkOut45m))
        assertEquals("45m", AttendanceCalculator.formatWorkedDuration(45))

        assertEquals(0, AttendanceCalculator.calculateWorkedMinutes(0L, checkOut45m))
        assertEquals(0, AttendanceCalculator.calculateWorkedMinutes(checkIn, checkIn))
        assertEquals(0, AttendanceCalculator.calculateWorkedMinutes(checkIn, checkIn - 60_000L))
        assertEquals("0m", AttendanceCalculator.formatWorkedDuration(-10))
    }

    @Test
    fun `monthly summary computes GREEN PRESENT ON_DUTY RED ABSENT and UPCOMING days`() {
        val logs = listOf(
            // Day 10: completed shift (8h = 480m) -> PRESENT (GREEN)
            AttendanceLogEntity(
                id = "2026-11-10_rohan",
                dateKey = "2026-11-10",
                monthKey = "2026-11",
                staffName = "Rohan",
                checkInTimestamp = 1_000_000L,
                checkOutTimestamp = 1_000_000L + 480 * 60_000L,
                workedMinutes = 480,
                updatedAt = 2_000_000L
            ),
            // Day 12: checked in only (today) -> ON_DUTY (counts as present)
            AttendanceLogEntity(
                id = "2026-11-12_rohan",
                dateKey = "2026-11-12",
                monthKey = "2026-11",
                staffName = "  rohan ",
                checkInTimestamp = 3_000_000L,
                checkOutTimestamp = 0L,
                workedMinutes = 0,
                updatedAt = 3_000_000L
            ),
            // Different staff member on day 11 should NOT count for Rohan
            AttendanceLogEntity(
                id = "2026-11-11_asha",
                dateKey = "2026-11-11",
                monthKey = "2026-11",
                staffName = "Asha",
                checkInTimestamp = 1_000_000L,
                checkOutTimestamp = 1_000_000L + 240 * 60_000L,
                workedMinutes = 240,
                updatedAt = 2_000_000L
            )
        )

        // Tracking started on 2026-11-10, today is 2026-11-12:
        // Days 1..9 -> NOT_JOINED, Day 10 -> PRESENT, Day 11 -> ABSENT (RED), Day 12 -> ON_DUTY, Days 13..30 -> UPCOMING
        val summary = AttendanceCalculator.buildMonthlySummary(
            monthKey = "2026-11",
            staffName = "Rohan",
            logs = logs,
            trackingStartDateKey = "2026-11-10",
            todayDateKey = "2026-11-12"
        )

        assertEquals(30, summary.days.size)
        assertEquals(DayAttendanceStatus.NOT_JOINED, summary.days[8].status) // Nov 9
        assertEquals(DayAttendanceStatus.PRESENT, summary.days[9].status)  // Nov 10
        assertEquals(DayAttendanceStatus.ABSENT, summary.days[10].status)  // Nov 11
        assertEquals(DayAttendanceStatus.ON_DUTY, summary.days[11].status) // Nov 12
        assertEquals(DayAttendanceStatus.UPCOMING, summary.days[12].status) // Nov 13

        assertEquals(2, summary.presentDays)
        assertEquals(1, summary.absentDays)
        assertEquals(1, summary.completedShifts)
        assertEquals(480, summary.totalWorkedMinutes)
        assertEquals(66, summary.attendancePercent) // (2 * 100) / 3
    }

    @Test
    fun `monthly summary for past month evaluates from day 1 and handles invalid monthKey`() {
        val pastSummary = AttendanceCalculator.buildMonthlySummary(
            monthKey = "2026-10",
            staffName = "Asha",
            logs = emptyList(),
            trackingStartDateKey = "2026-11-10",
            todayDateKey = "2026-11-12"
        )
        assertEquals(31, pastSummary.days.size)
        assertEquals(0, pastSummary.presentDays)
        assertEquals(31, pastSummary.absentDays)
        assertEquals(0, pastSummary.attendancePercent)
        assertTrue(pastSummary.days.all { it.status == DayAttendanceStatus.ABSENT })

        val invalidSummary = AttendanceCalculator.buildMonthlySummary(
            monthKey = "invalid",
            staffName = "Asha",
            logs = emptyList(),
            trackingStartDateKey = null,
            todayDateKey = "2026-11-12"
        )
        assertTrue(invalidSummary.days.isEmpty())
        assertEquals(0, invalidSummary.attendancePercent)
    }

    @Test
    fun `weeklyOffDayOfWeek marks unpunched Sundays as WEEKLY_OFF and punched Sundays as PRESENT`() {
        // In Nov 2026, Sundays are Nov 1, 8, 15, 22, 29.
        val logs = listOf(
            // Nov 15 (Sunday): worked 6h -> should still mark PRESENT (GREEN), not WEEKLY_OFF
            AttendanceLogEntity(
                id = "2026-11-15_rohan",
                dateKey = "2026-11-15",
                monthKey = "2026-11",
                staffName = "Rohan",
                checkInTimestamp = 1_000_000L,
                checkOutTimestamp = 1_000_000L + 360 * 60_000L,
                workedMinutes = 360,
                updatedAt = 2_000_000L
            )
        )

        val summary = AttendanceCalculator.buildMonthlySummary(
            monthKey = "2026-11",
            staffName = "Rohan",
            logs = logs,
            trackingStartDateKey = "2026-11-02",
            todayDateKey = "2026-11-16",
            weeklyOffDayOfWeek = Calendar.SUNDAY
        )

        assertEquals(DayAttendanceStatus.NOT_JOINED, summary.days[0].status)  // Nov 1 (Sunday before join)
        assertEquals(DayAttendanceStatus.ABSENT, summary.days[1].status)      // Nov 2 (Mon)
        assertEquals(DayAttendanceStatus.WEEKLY_OFF, summary.days[7].status)  // Nov 8 (Sunday unpunched)
        assertEquals(DayAttendanceStatus.PRESENT, summary.days[14].status)    // Nov 15 (Sunday worked)
        assertEquals(DayAttendanceStatus.ABSENT, summary.days[15].status)     // Nov 16 (Mon)
        assertEquals(DayAttendanceStatus.UPCOMING, summary.days[21].status)   // Nov 22 (Future Sunday)

        // Evaluated days from Nov 2..16 = 15 days; Nov 8 is WEEKLY_OFF (excluded), Nov 15 is PRESENT -> 13 ABSENT
        assertEquals(1, summary.presentDays)
        assertEquals(13, summary.absentDays)
        assertEquals(1, summary.completedShifts)
        assertEquals(360, summary.totalWorkedMinutes)
        assertEquals(7, summary.attendancePercent) // (1 * 100) / 14
    }

    @Test
    fun `attendance tab is included in staff allowed tabs`() {
        assertTrue(FiltrTab.ATTENDANCE in STAFF_ALLOWED_TABS)
    }

    @Test
    fun `staff selector excludes placeholder names and drives strictly from active roster when configured`() {
        // Before roster is populated: exclude placeholders like "Barista 1" / "Barista 2"
        val initialNames = AttendanceCalculator.resolveSelectableStaffNames(
            roster = emptyList(),
            onDutyNormalizedKeys = emptySet(),
            fallbackDeviceNames = listOf("Barista 1", "Barista 2", "Abhijeet"),
            fallbackLogNames = listOf("Staff 1"),
            loggedInOperatorName = "Abhijeet"
        )
        assertEquals(listOf("Abhijeet"), initialNames)

        // Once Admin adds real staff to Roster: only active roster members appear, On-Duty sorted first
        val roster = listOf(
            StaffRosterEntity(id = "somesh", name = "Somesh", isActive = true),
            StaffRosterEntity(id = "kanha", name = "Kanha", isActive = true),
            StaffRosterEntity(id = "former", name = "Former Staff", isActive = false)
        )
        val resolved = AttendanceCalculator.resolveSelectableStaffNames(
            roster = roster,
            onDutyNormalizedKeys = setOf(AttendanceCalculator.normalizeStaffKey("Somesh")),
            fallbackDeviceNames = listOf("Abhijeet", "Barista 1"),
            loggedInOperatorName = "Abhijeet"
        )
        assertEquals(listOf("Somesh", "Kanha"), resolved)
    }

    @Test
    fun `overnight open check-in across month boundary remains active and check-outable past midnight`() {
        assertEquals("2026-11-30", AttendanceCalculator.previousDateKey("2026-12-01"))
        assertEquals("2026-11", AttendanceCalculator.previousMonthKey("2026-12"))
        assertEquals("2025-12", AttendanceCalculator.previousMonthKey("2026-01"))

        val nov28OldOpen = AttendanceLogEntity(
            id = "2026-11-28_kanha",
            dateKey = "2026-11-28",
            monthKey = "2026-11",
            staffName = "KANHA",
            checkInTimestamp = 1_795_850_000_000L,
            checkOutTimestamp = 0L,
            updatedAt = 1_795_850_000_000L
        )
        val nov30Open = AttendanceLogEntity(
            id = "2026-11-30_kanha",
            dateKey = "2026-11-30",
            monthKey = "2026-11",
            staffName = "KANHA",
            checkInTimestamp = 1_796_020_000_000L, // Nov 30 afternoon
            checkOutTimestamp = 0L,
            updatedAt = 1_796_020_000_000L
        )
        val afterMidnightDec1Ms = 1_796_063_800_000L // ~12 hours later on Dec 1 00:06

        val activeShift = AttendanceCalculator.findActiveShiftLog(
            logs = listOf(nov28OldOpen, nov30Open),
            todayDateKey = "2026-12-01",
            staffName = "Kanha",
            nowMs = afterMidnightDec1Ms
        )
        assertEquals("2026-11-30_kanha", activeShift?.id)

        val openForOut = AttendanceCalculator.findOpenCheckInForCheckOut(
            logs = listOf(nov28OldOpen, nov30Open),
            todayDateKey = "2026-12-01",
            staffName = "Kanha",
            nowMs = afterMidnightDec1Ms
        )
        assertEquals("2026-11-30_kanha", openForOut?.id)

        // Once Nov 30 check-out finishes, findActiveShiftLog returns null on Dec 1 (ready for morning Check-In)
        val nov30Closed = nov30Open.copy(checkOutTimestamp = afterMidnightDec1Ms, workedMinutes = 730)
        val afterCheckOut = AttendanceCalculator.findActiveShiftLog(
            logs = listOf(nov28OldOpen, nov30Closed),
            todayDateKey = "2026-12-01",
            staffName = "Kanha",
            nowMs = afterMidnightDec1Ms + 60_000L
        )
        assertEquals(null, afterCheckOut)
    }

    @Test
    fun `missed check-out from yesterday does not block next morning check-in after 5am IST`() {
        val nov30CheckIn = AttendanceCalculator.parseManualDateAndTimeToIstMs("2026-11-30", "11:56 AM")!!
        val dec1Morning10Am = AttendanceCalculator.parseManualDateAndTimeToIstMs("2026-12-01", "10:00")!!

        val nov30Open = AttendanceLogEntity(
            id = "2026-11-30_kanha",
            dateKey = "2026-11-30",
            monthKey = "2026-11",
            staffName = "KANHA",
            checkInTimestamp = nov30CheckIn,
            checkOutTimestamp = 0L,
            updatedAt = nov30CheckIn
        )

        // At 10:00 AM Dec 1 IST, overnight window (< 5 AM IST) is closed -> active shift is null so Check-In is unblocked
        val activeAt10Am = AttendanceCalculator.findActiveShiftLog(
            logs = listOf(nov30Open),
            todayDateKey = "2026-12-01",
            staffName = "KANHA",
            nowMs = dec1Morning10Am
        )
        assertEquals(null, activeAt10Am)

        // Missed check-out helper surfaces yesterday's open shift cleanly for display
        val missed = AttendanceCalculator.findMissedCheckOutFromYesterday(
            logs = listOf(nov30Open),
            todayDateKey = "2026-12-01",
            staffName = "KANHA",
            nowMs = dec1Morning10Am
        )
        assertEquals("2026-11-30_kanha", missed?.id)
    }

    @Test
    fun `manual IST time parser accepts 12h and 24h formats and rejects invalid input cleanly`() {
        val ms24 = AttendanceCalculator.parseManualDateAndTimeToIstMs("2026-12-01", "14:30")
        val ms12 = AttendanceCalculator.parseManualDateAndTimeToIstMs("2026-12-01", "2:30 PM")
        assertTrue(ms24 != null && ms24 == ms12)
        assertEquals("02:30 PM", AttendanceCalculator.formatIstTime12h(ms24!!))
        assertEquals("14:30", AttendanceCalculator.formatIstHm24(ms24))

        val msOvernight = AttendanceCalculator.parseManualDateAndTimeToIstMs("2026-12-01", "12:45 AM", nextDay = true)
        assertTrue(msOvernight != null && msOvernight > ms24)
        assertEquals("2026-12-02", AttendanceCalculator.formatIstDateKey(msOvernight!!))

        // Invalid formats MUST return null instead of substituting System.currentTimeMillis()
        assertEquals(null, AttendanceCalculator.parseManualDateAndTimeToIstMs("2026-12-01", ""))
        assertEquals(null, AttendanceCalculator.parseManualDateAndTimeToIstMs("2026-12-01", "25:99"))
        assertEquals(null, AttendanceCalculator.parseManualDateAndTimeToIstMs("2026-12-01", "14"))
        assertEquals(null, AttendanceCalculator.parseManualDateAndTimeToIstMs("bad-date", "10:00"))

        // Generic shop phone labels must be rejected as real staff names
        assertFalse(AttendanceCalculator.isRealStaffName("FILTR SHOP PHONE"))
        assertFalse(AttendanceCalculator.isRealStaffName("Shop Phone"))
        assertTrue(AttendanceCalculator.isRealStaffName("KANHA"))
    }
}
