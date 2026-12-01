package com.example.domain.attendance

import com.example.data.entity.AttendanceLogEntity
import com.example.data.entity.StaffRosterEntity
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

data class StoreGeofenceConfig(
    val latitude: Double = 0.0,
    val longitude: Double = 0.0,
    val radiusMeters: Double = 100.0,
    val storeLabel: String = "FILTR Coffee",
    val updatedAt: Long = 0L
) {
    val isConfigured: Boolean
        get() = latitude != 0.0 || longitude != 0.0
}

data class GeofenceCheckResult(
    val isInside: Boolean,
    val distanceMeters: Double,
    val allowedRadiusMeters: Double
)

enum class DayAttendanceStatus {
    PRESENT,
    ON_DUTY,
    ABSENT,
    WEEKLY_OFF,
    NOT_JOINED,
    UPCOMING
}

data class AttendanceCalendarDay(
    val dateKey: String,
    val dayOfMonth: Int,
    val status: DayAttendanceStatus,
    val log: AttendanceLogEntity?
)

data class MonthlyAttendanceSummary(
    val monthKey: String,
    val staffName: String,
    val days: List<AttendanceCalendarDay>,
    val presentDays: Int,
    val absentDays: Int,
    val completedShifts: Int,
    val totalWorkedMinutes: Int,
    val attendancePercent: Int
)

data class TeamRollCallRow(
    val member: StaffRosterEntity,
    val todayLog: AttendanceLogEntity?,
    val todayStatus: DayAttendanceStatus,
    val monthlySummary: MonthlyAttendanceSummary
)

data class StaffBonusRecord(
    val id: String,
    val festivalName: String,
    val amount: Double,
    val dateKey: String,
    val note: String = "",
    val createdAt: Long = 0L
)

data class StaffMemberProfile(
    val staffId: String,
    val monthlySalary: Double = 0.0,
    val phone: String = "",
    val aadhaarLast4: String = "",
    val aadhaarPhotoFileName: String = "",
    val aadhaarPhotoUrl: String = "",
    val emergencyContact: String = "",
    val personalNotes: String = "",
    val bonuses: List<StaffBonusRecord> = emptyList(),
    val updatedAt: Long = 0L
)

data class MonthlyPayrollSummary(
    val monthKey: String,
    val monthlySalary: Double,
    val daysInMonth: Int,
    val perDaySalary: Double,
    val presentDays: Int,
    val weeklyOffDays: Int,
    val leaveDays: Int,
    val paidDaysTillDate: Int,
    val earnedTillDate: Double,
    val leaveDeductionAmount: Double,
    val bonusThisMonth: Double,
    val totalBonusesAllTime: Double,
    val netPayableTillDate: Double
)

fun formatDayOfWeekShort(dayOfWeek: Int): String = AttendanceCalculator.formatDayOfWeekShort(dayOfWeek)

object AttendanceCalculator {

    private const val EARTH_RADIUS_METERS = 6_371_000.0
    const val MAX_OVERNIGHT_SHIFT_MS = 18L * 60L * 60L * 1000L
    const val OVERNIGHT_CUTOFF_HOUR_IST = 5
    val IST_TIME_ZONE: TimeZone = TimeZone.getTimeZone("Asia/Kolkata")
    private val NON_ALNUM_REGEX = Regex("[^a-z0-9]+")
    private val DATE_KEY_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")

    fun formatIstDateKey(timestampMs: Long = System.currentTimeMillis()): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        sdf.timeZone = IST_TIME_ZONE
        return sdf.format(Date(timestampMs))
    }

    fun formatIstTime12h(timestampMs: Long): String {
        if (timestampMs <= 0L) return "—"
        val sdf = SimpleDateFormat("hh:mm a", Locale.US)
        sdf.timeZone = IST_TIME_ZONE
        return sdf.format(Date(timestampMs))
    }

    fun formatIstHm24(timestampMs: Long): String {
        if (timestampMs <= 0L) return ""
        val sdf = SimpleDateFormat("HH:mm", Locale.US)
        sdf.timeZone = IST_TIME_ZONE
        return sdf.format(Date(timestampMs))
    }

    fun resolveIstHourOfDay(timestampMs: Long): Int {
        val cal = Calendar.getInstance(IST_TIME_ZONE, Locale.US)
        cal.timeInMillis = timestampMs
        return cal.get(Calendar.HOUR_OF_DAY)
    }

    /**
     * Parses a manual time entry (supports both 24h "14:30"/"9:00" and 12h "2:30 PM"/"9 am")
     * paired with [dateKey] ("yyyy-MM-dd") strictly in Asia/Kolkata (IST).
     * Returns null on invalid input instead of silently substituting the current clock time.
     */
    fun parseManualDateAndTimeToIstMs(
        dateKey: String,
        timeInput: String,
        nextDay: Boolean = false
    ): Long? {
        val cleanDate = dateKey.trim()
        if (!DATE_KEY_REGEX.matches(cleanDate)) return null
        val dateParts = cleanDate.split("-")
        val year = dateParts.getOrNull(0)?.toIntOrNull() ?: return null
        val month = dateParts.getOrNull(1)?.toIntOrNull()?.takeIf { it in 1..12 } ?: return null
        val day = dateParts.getOrNull(2)?.toIntOrNull()?.takeIf { it in 1..31 } ?: return null

        val normalized = timeInput.trim()
            .replace(Regex("(\\d)\\.(\\d{2})"), "$1:$2")
            .replace(Regex("\\s+"), " ")
        if (normalized.isBlank()) return null

        val amPmMatch = Regex("^(\\d{1,2})(?::(\\d{2}))?\\s*([aApP][mM])?$").matchEntire(normalized)
            ?: return null
        val rawHour = amPmMatch.groupValues[1].toIntOrNull() ?: return null
        val minute = amPmMatch.groupValues[2].takeIf { it.isNotEmpty() }?.toIntOrNull() ?: 0
        val meridium = amPmMatch.groupValues[3].uppercase(Locale.US)

        if (minute !in 0..59) return null
        val hour24 = if (meridium.isNotEmpty()) {
            if (rawHour !in 1..12) return null
            when {
                meridium == "AM" && rawHour == 12 -> 0
                meridium == "PM" && rawHour in 1..11 -> rawHour + 12
                else -> rawHour
            }
        } else {
            if (rawHour !in 0..23) return null
            // Require explicit ':' when no AM/PM suffix is provided (reject bare "14")
            if (!normalized.contains(":")) return null
            rawHour
        }

        val cal = GregorianCalendar(IST_TIME_ZONE, Locale.US).apply {
            isLenient = false
            set(year, month - 1, day, hour24, minute, 0)
            set(Calendar.MILLISECOND, 0)
            if (nextDay) {
                add(Calendar.DAY_OF_MONTH, 1)
            }
        }
        return try {
            cal.timeInMillis
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Yesterday's unclosed shift stays check-outable only during early-morning closing hours
     * (< 05:00 AM IST and <= 18 hours since check-in) so a missed check-out never blocks
     * the staff member from checking in on the next business day.
     */
    fun isWithinOvernightWindow(
        checkInTimestamp: Long,
        nowMs: Long = System.currentTimeMillis()
    ): Boolean {
        if (checkInTimestamp <= 0L || nowMs < checkInTimestamp) return false
        if ((nowMs - checkInTimestamp) > MAX_OVERNIGHT_SHIFT_MS) return false
        return resolveIstHourOfDay(nowMs) < OVERNIGHT_CUTOFF_HOUR_IST
    }

    fun normalizeStaffKey(staffName: String): String {
        val normalized = staffName
            .trim()
            .lowercase(Locale.US)
            .replace(NON_ALNUM_REGEX, "_")
            .trim('_')
        return normalized.ifBlank { "staff" }
    }

    fun buildLogId(dateKey: String, staffName: String): String {
        return "${dateKey}_${normalizeStaffKey(staffName)}"
    }

    fun previousDateKey(dateKey: String): String {
        val parts = dateKey.trim().split("-")
        val y = parts.getOrNull(0)?.toIntOrNull() ?: return dateKey
        val m = parts.getOrNull(1)?.toIntOrNull() ?: return dateKey
        val d = parts.getOrNull(2)?.toIntOrNull() ?: return dateKey
        val cal = GregorianCalendar(y, m - 1, d)
        cal.add(Calendar.DAY_OF_MONTH, -1)
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        )
    }

    fun previousMonthKey(monthKey: String): String {
        val parts = monthKey.trim().split("-")
        val y = parts.getOrNull(0)?.toIntOrNull() ?: return monthKey
        val m = parts.getOrNull(1)?.toIntOrNull() ?: return monthKey
        val cal = GregorianCalendar(y, m - 1, 1)
        cal.add(Calendar.MONTH, -1)
        return String.format(
            Locale.US,
            "%04d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1
        )
    }

    fun isOpenCheckInLog(
        log: AttendanceLogEntity,
        dateKey: String,
        nowMs: Long = System.currentTimeMillis()
    ): Boolean {
        if (log.checkInTimestamp <= 0L || log.checkOutTimestamp > 0L) return false
        if (log.dateKey == dateKey) return true
        val yesterdayKey = previousDateKey(dateKey)
        return log.dateKey == yesterdayKey && isWithinOvernightWindow(log.checkInTimestamp, nowMs)
    }

    /**
     * Resolves the staff member's active shift log for display & Check-In/Out state:
     * 1. Returns today's log if one already exists (open or completed).
     * 2. Otherwise carries over an open (un-checked-out) check-in from yesterday only
     *    during early-morning closing hours (< 05:00 AM IST within 18 hours) so post-midnight
     *    closing staff can still tap Check-Out without locking out the next day's morning shift.
     */
    fun findActiveShiftLog(
        logs: List<AttendanceLogEntity>,
        todayDateKey: String,
        staffName: String,
        nowMs: Long = System.currentTimeMillis()
    ): AttendanceLogEntity? {
        val targetKey = normalizeStaffKey(staffName)
        val staffLogs = logs.filter { normalizeStaffKey(it.staffName) == targetKey }
        val todayLog = staffLogs
            .filter { it.dateKey == todayDateKey }
            .maxByOrNull { it.updatedAt }
        if (todayLog != null) return todayLog

        val yesterdayKey = previousDateKey(todayDateKey)
        return staffLogs
            .filter {
                it.dateKey == yesterdayKey &&
                    it.checkInTimestamp > 0L &&
                    it.checkOutTimestamp == 0L &&
                    isWithinOvernightWindow(it.checkInTimestamp, nowMs)
            }
            .maxByOrNull { it.checkInTimestamp }
    }

    /**
     * Returns yesterday's unclosed shift once the overnight closing window has passed,
     * so UI can surface a non-blocking "Missed Check-Out yesterday" reminder while still
     * letting the employee Check In cleanly today.
     */
    fun findMissedCheckOutFromYesterday(
        logs: List<AttendanceLogEntity>,
        todayDateKey: String,
        staffName: String,
        nowMs: Long = System.currentTimeMillis()
    ): AttendanceLogEntity? {
        val targetKey = normalizeStaffKey(staffName)
        val yesterdayKey = previousDateKey(todayDateKey)
        return logs
            .filter {
                normalizeStaffKey(it.staffName) == targetKey &&
                    it.dateKey == yesterdayKey &&
                    it.checkInTimestamp > 0L &&
                    it.checkOutTimestamp == 0L &&
                    !isWithinOvernightWindow(it.checkInTimestamp, nowMs)
            }
            .maxByOrNull { it.checkInTimestamp }
    }

    /**
     * Finds the open check-in log to close during Check-Out: prefers today's open shift,
     * falling back to yesterday's open overnight shift before 05:00 AM IST.
     */
    fun findOpenCheckInForCheckOut(
        logs: List<AttendanceLogEntity>,
        todayDateKey: String,
        staffName: String,
        nowMs: Long = System.currentTimeMillis()
    ): AttendanceLogEntity? {
        val targetKey = normalizeStaffKey(staffName)
        val openStaffLogs = logs.filter {
            normalizeStaffKey(it.staffName) == targetKey &&
                it.checkInTimestamp > 0L &&
                it.checkOutTimestamp == 0L
        }
        val todayOpen = openStaffLogs
            .filter { it.dateKey == todayDateKey }
            .maxByOrNull { it.updatedAt }
        if (todayOpen != null) return todayOpen

        val yesterdayKey = previousDateKey(todayDateKey)
        return openStaffLogs
            .filter {
                it.dateKey == yesterdayKey &&
                    isWithinOvernightWindow(it.checkInTimestamp, nowMs)
            }
            .maxByOrNull { it.checkInTimestamp }
    }

    fun calculateDistanceMeters(
        lat1: Double,
        lng1: Double,
        lat2: Double,
        lng2: Double
    ): Double {
        val dLat = Math.toRadians(lat2 - lat1)
        val dLng = Math.toRadians(lng2 - lng1)
        val radLat1 = Math.toRadians(lat1)
        val radLat2 = Math.toRadians(lat2)

        val a = sin(dLat / 2.0).pow(2) +
            cos(radLat1) * cos(radLat2) * sin(dLng / 2.0).pow(2)
        val clampedA = min(1.0, a.coerceAtLeast(0.0))
        val c = 2.0 * atan2(sqrt(clampedA), sqrt(1.0 - clampedA))
        return EARTH_RADIUS_METERS * c
    }

    fun evaluateGeofence(
        userLat: Double,
        userLng: Double,
        config: StoreGeofenceConfig
    ): GeofenceCheckResult {
        val distanceMeters = calculateDistanceMeters(
            lat1 = userLat,
            lng1 = userLng,
            lat2 = config.latitude,
            lng2 = config.longitude
        )
        val allowedRadiusMeters = config.radiusMeters.coerceAtLeast(0.0)
        val isInside = config.isConfigured && distanceMeters <= allowedRadiusMeters
        return GeofenceCheckResult(
            isInside = isInside,
            distanceMeters = distanceMeters,
            allowedRadiusMeters = allowedRadiusMeters
        )
    }

    fun calculateWorkedMinutes(checkInMs: Long, checkOutMs: Long): Int {
        if (checkInMs <= 0L || checkOutMs <= checkInMs) return 0
        return ((checkOutMs - checkInMs) / 60_000L).toInt()
    }

    fun formatWorkedDuration(minutes: Int): String {
        val safeMinutes = minutes.coerceAtLeast(0)
        val hours = safeMinutes / 60
        val mins = safeMinutes % 60
        return when {
            hours > 0 && mins > 0 -> "${hours}h ${mins}m"
            hours > 0 -> "${hours}h"
            else -> "${mins}m"
        }
    }

    fun formatDayOfWeekShort(dayOfWeek: Int): String = when (dayOfWeek) {
        Calendar.SUNDAY -> "Sun"
        Calendar.MONDAY -> "Mon"
        Calendar.TUESDAY -> "Tue"
        Calendar.WEDNESDAY -> "Wed"
        Calendar.THURSDAY -> "Thu"
        Calendar.FRIDAY -> "Fri"
        Calendar.SATURDAY -> "Sat"
        else -> "None"
    }

    fun buildMonthlySummary(
        monthKey: String,
        staffName: String,
        logs: List<AttendanceLogEntity>,
        trackingStartDateKey: String?,
        todayDateKey: String,
        weeklyOffDayOfWeek: Int = 0
    ): MonthlyAttendanceSummary {
        val parts = monthKey.split("-")
        val year = parts.getOrNull(0)?.toIntOrNull()
        val month = parts.getOrNull(1)?.toIntOrNull()
        if (year == null || month == null || month !in 1..12) {
            return MonthlyAttendanceSummary(
                monthKey = monthKey,
                staffName = staffName,
                days = emptyList(),
                presentDays = 0,
                absentDays = 0,
                completedShifts = 0,
                totalWorkedMinutes = 0,
                attendancePercent = 0
            )
        }

        val calendar = GregorianCalendar(year, month - 1, 1)
        val daysInMonth = calendar.getActualMaximum(Calendar.DAY_OF_MONTH)

        val targetStaffKey = normalizeStaffKey(staffName)
        val logsByDate = logs
            .filter { log ->
                log.monthKey == monthKey &&
                    normalizeStaffKey(log.staffName) == targetStaffKey
            }
            .groupBy { it.dateKey }
            .mapValues { (_, dayLogs) ->
                dayLogs.maxByOrNull { it.updatedAt } ?: dayLogs.first()
            }

        val monthStartDateKey = String.format(Locale.US, "%04d-%02d-01", year, month)
        val todayMonthKey = if (todayDateKey.length >= 7) todayDateKey.substring(0, 7) else ""
        val effectiveStartDateKey = when {
            trackingStartDateKey.isNullOrBlank() -> monthStartDateKey
            monthKey < todayMonthKey -> monthStartDateKey
            else -> maxOf(monthStartDateKey, trackingStartDateKey)
        }

        var presentDays = 0
        var absentDays = 0
        var completedShifts = 0
        var totalWorkedMinutes = 0

        val calendarDays = (1..daysInMonth).map { day ->
            val dateKey = String.format(Locale.US, "%04d-%02d-%02d", year, month, day)
            val log = logsByDate[dateKey]
            val dayCal = GregorianCalendar(year, month - 1, day)

            val status = when {
                dateKey > todayDateKey -> DayAttendanceStatus.UPCOMING
                log != null && log.checkOutTimestamp > 0L -> {
                    presentDays++
                    completedShifts++
                    val worked = if (log.workedMinutes > 0) {
                        log.workedMinutes
                    } else {
                        calculateWorkedMinutes(log.checkInTimestamp, log.checkOutTimestamp)
                    }
                    totalWorkedMinutes += worked
                    DayAttendanceStatus.PRESENT
                }
                log != null && log.checkInTimestamp > 0L -> {
                    presentDays++
                    DayAttendanceStatus.ON_DUTY
                }
                dateKey < effectiveStartDateKey -> DayAttendanceStatus.NOT_JOINED
                weeklyOffDayOfWeek in Calendar.SUNDAY..Calendar.SATURDAY &&
                    dayCal.get(Calendar.DAY_OF_WEEK) == weeklyOffDayOfWeek -> DayAttendanceStatus.WEEKLY_OFF
                else -> {
                    absentDays++
                    DayAttendanceStatus.ABSENT
                }
            }

            AttendanceCalendarDay(
                dateKey = dateKey,
                dayOfMonth = day,
                status = status,
                log = log
            )
        }

        val totalEvaluated = presentDays + absentDays
        val attendancePercent = if (totalEvaluated == 0) {
            0
        } else {
            (presentDays * 100) / totalEvaluated
        }

        return MonthlyAttendanceSummary(
            monthKey = monthKey,
            staffName = staffName,
            days = calendarDays,
            presentDays = presentDays,
            absentDays = absentDays,
            completedShifts = completedShifts,
            totalWorkedMinutes = totalWorkedMinutes,
            attendancePercent = attendancePercent
        )
    }

    private val PLACEHOLDER_STAFF_NAMES: Set<String> = setOf(
        "barista 1",
        "barista 2",
        "staff 1",
        "staff 2",
        "unassigned device",
        "staff",
        "barista",
        "filtr shop phone",
        "shop phone",
        "pos terminal",
        "billing tablet",
        "kitchen tablet",
        "kitchen staff"
    )

    fun isRealStaffName(name: String): Boolean {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return false
        return trimmed.lowercase(Locale.US) !in PLACEHOLDER_STAFF_NAMES
    }

    /**
     * Resolves the canonical selectable staff list shared across Attendance Check-In and KDS.
     * - Never includes accounting placeholder labels like "Barista 1" / "Barista 2".
     * - Once active members exist in the Staff Roster, only those active roster members appear.
     * - Staff who are currently Checked In (On Duty today) are sorted first.
     */
    fun resolveSelectableStaffNames(
        roster: List<StaffRosterEntity>,
        onDutyNormalizedKeys: Set<String> = emptySet(),
        fallbackDeviceNames: List<String> = emptyList(),
        fallbackLogNames: List<String> = emptyList(),
        loggedInOperatorName: String = ""
    ): List<String> {
        val activeRosterNames = roster
            .asSequence()
            .filter { it.isActive && isRealStaffName(it.name) }
            .map { it.name.trim() }
            .toList()

        val candidates = if (activeRosterNames.isNotEmpty()) {
            activeRosterNames
        } else {
            (fallbackDeviceNames + fallbackLogNames + listOf(loggedInOperatorName))
                .asSequence()
                .map { it.trim() }
                .filter { isRealStaffName(it) }
                .toList()
        }

        val sorted = candidates
            .distinctBy { normalizeStaffKey(it) }
            .sortedWith(
                compareByDescending<String> { normalizeStaffKey(it) in onDutyNormalizedKeys }
                    .thenBy(String.CASE_INSENSITIVE_ORDER) { it }
            )

        return sorted.ifEmpty {
            listOf(loggedInOperatorName.trim().takeIf { isRealStaffName(it) } ?: "Staff")
        }
    }

    fun computeMonthlyPayroll(
        monthKey: String,
        summary: MonthlyAttendanceSummary,
        profile: StaffMemberProfile?
    ): MonthlyPayrollSummary {
        val parts = monthKey.split("-")
        val year = parts.getOrNull(0)?.toIntOrNull() ?: 2026
        val month = (parts.getOrNull(1)?.toIntOrNull() ?: 1).coerceIn(1, 12)
        val cal = GregorianCalendar(year, month - 1, 1)
        val daysInMonth = cal.getActualMaximum(Calendar.DAY_OF_MONTH).coerceAtLeast(1)

        val monthlySalary = (profile?.monthlySalary ?: 0.0).coerceAtLeast(0.0)
        val perDay = kotlin.math.round((monthlySalary / daysInMonth.toDouble()) * 100.0) / 100.0
        val weeklyOffDays = summary.days.count { it.status == DayAttendanceStatus.WEEKLY_OFF }
        val leaveDays = summary.absentDays
        val paidDaysTillDate = summary.presentDays + weeklyOffDays
        val earnedTillDate = kotlin.math.round((paidDaysTillDate * perDay) * 100.0) / 100.0
        val leaveDeduction = kotlin.math.round((leaveDays * perDay) * 100.0) / 100.0
        val bonuses = profile?.bonuses.orEmpty()
        val bonusMonth = kotlin.math.round(
            bonuses.filter { it.dateKey.startsWith(monthKey) }.sumOf { it.amount.coerceAtLeast(0.0) } * 100.0
        ) / 100.0
        val bonusAllTime = kotlin.math.round(bonuses.sumOf { it.amount.coerceAtLeast(0.0) } * 100.0) / 100.0
        val netPayable = kotlin.math.round((earnedTillDate + bonusMonth) * 100.0) / 100.0

        return MonthlyPayrollSummary(
            monthKey = monthKey,
            monthlySalary = monthlySalary,
            daysInMonth = daysInMonth,
            perDaySalary = perDay,
            presentDays = summary.presentDays,
            weeklyOffDays = weeklyOffDays,
            leaveDays = leaveDays,
            paidDaysTillDate = paidDaysTillDate,
            earnedTillDate = earnedTillDate,
            leaveDeductionAmount = leaveDeduction,
            bonusThisMonth = bonusMonth,
            totalBonusesAllTime = bonusAllTime,
            netPayableTillDate = netPayable
        )
    }
}
