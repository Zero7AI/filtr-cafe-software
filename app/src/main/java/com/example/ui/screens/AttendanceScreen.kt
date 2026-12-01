package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Login
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.LocationOff
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.entity.AttendanceLogEntity
import com.example.data.entity.StaffRosterEntity
import com.example.domain.attendance.AttendanceCalculator
import com.example.domain.attendance.AttendanceCalendarDay
import com.example.domain.attendance.DayAttendanceStatus
import com.example.domain.attendance.GeofenceCheckResult
import com.example.domain.attendance.MonthlyAttendanceSummary
import com.example.domain.attendance.StaffMemberProfile
import com.example.domain.attendance.StoreGeofenceConfig
import com.example.domain.attendance.TeamRollCallRow
import com.example.domain.attendance.formatDayOfWeekShort
import com.example.domain.kds.KdsBaristaColorPalette
import com.example.util.LocationSample
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.GregorianCalendar
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

internal val AttendanceBg = Color(0xFFF8FAFC)
internal val AttendanceInk = Color(0xFF09090B)
internal val AttendanceMuted = Color(0xFF64748B)
internal val AttendanceBorder = Color(0xFFE2E8F0)
internal val AttendanceGreen = Color(0xFF16A34A)
internal val AttendanceGreenBg = Color(0xFFDCFCE7)
internal val AttendanceRed = Color(0xFFDC2626)
internal val AttendanceRedBg = Color(0xFFFEE2E2)
internal val AttendanceAmber = Color(0xFFD97706)
internal val AttendanceAmberBg = Color(0xFFFEF3C7)
internal val AttendanceOff = Color(0xFF0284C7)
internal val AttendanceOffBg = Color(0xFFE0F2FE)
internal val AttendanceNeutralBg = Color(0xFFF1F5F9)

private enum class ManagerAttendanceTab(val label: String) {
    ROLL_CALL("Roll Call"),
    CALENDAR("Calendar"),
    ROSTER_GPS("Roster & GPS")
}

/**
 * Unified mobile-first Staff & Manager attendance screen backed by geofenced GPS verification.
 */
@Composable
fun AttendanceScreen(
    isManager: Boolean,
    currentStaffName: String,
    storeConfig: StoreGeofenceConfig,
    hasLocationPermission: Boolean,
    isFetchingLocation: Boolean,
    currentLocation: LocationSample?,
    geofenceResult: GeofenceCheckResult?,
    locationError: String?,
    selectedMonthKey: String,
    availableStaffNames: List<String>,
    selectedManagerStaffName: String,
    personalSummary: MonthlyAttendanceSummary,
    managerSummary: MonthlyAttendanceSummary,
    todayPersonalLog: AttendanceLogEntity?,
    onRequestLocationPermission: () -> Unit,
    onRefreshLocationAndSync: () -> Unit,
    onCheckIn: () -> Unit,
    onCheckOut: () -> Unit,
    onSelectMonth: (String) -> Unit,
    onSelectManagerStaff: (String) -> Unit,
    onSetStoreLocationHere: () -> Unit,
    onChangeRadiusMeters: (Double) -> Unit,
    staffRoster: List<StaffRosterEntity> = emptyList(),
    teamRollCall: List<TeamRollCallRow> = emptyList(),
    onDutyStaffKeys: Set<String> = emptySet(),
    selectedCheckInStaffName: String = currentStaffName,
    onSelectCheckInStaff: (String) -> Unit = {},
    onSaveStaffRosterMember: (
        existingId: String?,
        name: String,
        roleTitle: String,
        shiftLabel: String,
        weeklyOffDayOfWeek: Int,
        joinedDateKey: String,
        isActive: Boolean
    ) -> Unit = { _, _, _, _, _, _, _ -> },
    onSaveStaffRosterMemberWithColor: ((
        existingId: String?,
        name: String,
        roleTitle: String,
        shiftLabel: String,
        weeklyOffDayOfWeek: Int,
        joinedDateKey: String,
        isActive: Boolean,
        colorHex: String
    ) -> Unit)? = null,
    onAdminSaveManualAttendance: ((
        dateKey: String,
        staffName: String,
        checkInTimestamp: Long,
        checkOutTimestamp: Long,
        notes: String
    ) -> Unit)? = null,
    staffProfiles: Map<String, StaffMemberProfile> = emptyMap(),
    onSaveStaffProfile: (staffId: String, salary: Double, phone: String, aadhaarLast4: String, notes: String) -> Unit = { _, _, _, _, _ -> },
    onUploadStaffAadhaar: (staffId: String, jpegBytes: ByteArray) -> Unit = { _, _ -> },
    onAddStaffBonus: (staffId: String, festival: String, amount: Double, dateKey: String, note: String) -> Unit = { _, _, _, _, _ -> },
    onDeleteStaffBonus: (staffId: String, bonusId: String) -> Unit = { _, _ -> },
    yesterdayMissedCheckOutLog: AttendanceLogEntity? = null,
    onSyncAttendanceToSheets: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    // Admin mode NEVER shows personal Check-In / Check-Out or "My Attendance"; staff mode ONLY has check-in/out.
    val effectiveManagerView = isManager

    var selectedStaffDateKey by remember(selectedMonthKey) { mutableStateOf<String?>(null) }
    var selectedManagerDateKey by remember(selectedMonthKey, selectedManagerStaffName) {
        mutableStateOf<String?>(null)
    }
    var editingAttendanceTarget by remember { mutableStateOf<Pair<String, AttendanceCalendarDay?>?>(null) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(AttendanceBg)
    ) {
        AttendanceHeaderCard(
            isManager = isManager,
            currentStaffName = currentStaffName,
            isFetchingLocation = isFetchingLocation,
            onRefreshLocationAndSync = onRefreshLocationAndSync
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (!effectiveManagerView) {
                StaffAttendanceView(
                    storeConfig = storeConfig,
                    hasLocationPermission = hasLocationPermission,
                    isFetchingLocation = isFetchingLocation,
                    currentLocation = currentLocation,
                    geofenceResult = geofenceResult,
                    locationError = locationError,
                    selectedMonthKey = selectedMonthKey,
                    availableStaffNames = availableStaffNames,
                    onDutyStaffKeys = onDutyStaffKeys,
                    staffRosterEmpty = staffRoster.none { it.isActive },
                    selectedCheckInStaffName = selectedCheckInStaffName,
                    personalSummary = personalSummary,
                    todayPersonalLog = todayPersonalLog,
                    yesterdayMissedCheckOutLog = yesterdayMissedCheckOutLog,
                    selectedDateKey = selectedStaffDateKey,
                    onSelectDateKey = { selectedStaffDateKey = it },
                    onSelectCheckInStaff = onSelectCheckInStaff,
                    onRequestLocationPermission = onRequestLocationPermission,
                    onRefreshLocationAndSync = onRefreshLocationAndSync,
                    onCheckIn = onCheckIn,
                    onCheckOut = onCheckOut,
                    onSelectMonth = onSelectMonth
                )
            } else {
                ManagerStaffDirectoryAndPayrollView(
                    storeConfig = storeConfig,
                    hasLocationPermission = hasLocationPermission,
                    isFetchingLocation = isFetchingLocation,
                    locationError = locationError,
                    selectedMonthKey = selectedMonthKey,
                    selectedManagerStaffName = selectedManagerStaffName,
                    managerSummary = managerSummary,
                    staffRoster = staffRoster,
                    teamRollCall = teamRollCall,
                    staffProfiles = staffProfiles,
                    selectedDateKey = selectedManagerDateKey,
                    onSelectDateKey = { selectedManagerDateKey = it },
                    onRequestLocationPermission = onRequestLocationPermission,
                    onSelectMonth = onSelectMonth,
                    onSelectManagerStaff = onSelectManagerStaff,
                    onSetStoreLocationHere = onSetStoreLocationHere,
                    onChangeRadiusMeters = onChangeRadiusMeters,
                    onSaveStaffRosterMember = { existingId, name, roleTitle, shiftLabel, weeklyOffDayOfWeek, joinedDateKey, isActive, colorHex ->
                        if (onSaveStaffRosterMemberWithColor != null) {
                            onSaveStaffRosterMemberWithColor(
                                existingId,
                                name,
                                roleTitle,
                                shiftLabel,
                                weeklyOffDayOfWeek,
                                joinedDateKey,
                                isActive,
                                colorHex
                            )
                        } else {
                            onSaveStaffRosterMember(
                                existingId,
                                name,
                                roleTitle,
                                shiftLabel,
                                weeklyOffDayOfWeek,
                                joinedDateKey,
                                isActive
                            )
                        }
                    },
                    onOpenManualAttendanceEdit = if (onAdminSaveManualAttendance != null) {
                        { staffName, day -> editingAttendanceTarget = staffName to day }
                    } else null,
                    onSaveStaffProfile = onSaveStaffProfile,
                    onUploadStaffAadhaar = onUploadStaffAadhaar,
                    onAddStaffBonus = onAddStaffBonus,
                    onDeleteStaffBonus = onDeleteStaffBonus,
                    onSyncAttendanceToSheets = onSyncAttendanceToSheets
                )
            }

            Spacer(modifier = Modifier.height(16.dp))
        }
    }

    editingAttendanceTarget?.let { (targetStaffName, targetDay) ->
        if (onAdminSaveManualAttendance != null) {
            val defaultDate = targetDay?.dateKey
                ?: AttendanceCalculator.formatIstDateKey()
            AdminManualAttendanceDialog(
                staffName = targetStaffName,
                initialDateKey = defaultDate,
                existingLog = targetDay?.log,
                onDismiss = { editingAttendanceTarget = null },
                onSave = { dateKey, checkInMs, checkOutMs, notes ->
                    onAdminSaveManualAttendance(dateKey, targetStaffName, checkInMs, checkOutMs, notes)
                    editingAttendanceTarget = null
                }
            )
        }
    }
}

@Composable
private fun AttendanceHeaderCard(
    isManager: Boolean,
    currentStaffName: String,
    isFetchingLocation: Boolean,
    onRefreshLocationAndSync: () -> Unit
) {
    Surface(
        color = Color.White,
        shadowElevation = 2.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (isManager) "FILTR COFFEE • STAFF DIRECTORY & PAYROLL" else "FILTR COFFEE • ATTENDANCE",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.8.sp,
                        color = AttendanceMuted
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = if (isManager) "Team Performance & Payroll" else currentStaffName.ifBlank { "Staff Member" },
                        fontSize = 20.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AttendanceInk,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                OutlinedButton(
                    onClick = onRefreshLocationAndSync,
                    enabled = !isFetchingLocation,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, AttendanceBorder),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                    modifier = Modifier.height(44.dp)
                ) {
                    if (isFetchingLocation) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = AttendanceInk
                        )
                    } else {
                        Icon(
                            imageVector = Icons.Filled.Refresh,
                            contentDescription = "Refresh sync",
                            tint = AttendanceInk,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = if (isFetchingLocation) "Syncing" else "Refresh",
                        color = AttendanceInk,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }
    }
}

@Composable
private fun StaffAttendanceView(
    storeConfig: StoreGeofenceConfig,
    hasLocationPermission: Boolean,
    isFetchingLocation: Boolean,
    currentLocation: LocationSample?,
    geofenceResult: GeofenceCheckResult?,
    locationError: String?,
    selectedMonthKey: String,
    availableStaffNames: List<String>,
    onDutyStaffKeys: Set<String> = emptySet(),
    staffRosterEmpty: Boolean = false,
    selectedCheckInStaffName: String,
    personalSummary: MonthlyAttendanceSummary,
    todayPersonalLog: AttendanceLogEntity?,
    yesterdayMissedCheckOutLog: AttendanceLogEntity? = null,
    selectedDateKey: String?,
    onSelectDateKey: (String) -> Unit,
    onSelectCheckInStaff: (String) -> Unit,
    onRequestLocationPermission: () -> Unit,
    onRefreshLocationAndSync: () -> Unit,
    onCheckIn: () -> Unit,
    onCheckOut: () -> Unit,
    onSelectMonth: (String) -> Unit
) {
    GeofenceStatusCard(
        storeConfig = storeConfig,
        hasLocationPermission = hasLocationPermission,
        isFetchingLocation = isFetchingLocation,
        currentLocation = currentLocation,
        geofenceResult = geofenceResult,
        locationError = locationError,
        onRequestLocationPermission = onRequestLocationPermission,
        onRefreshLocationAndSync = onRefreshLocationAndSync
    )

    CheckInOutCard(
        hasLocationPermission = hasLocationPermission,
        isFetchingLocation = isFetchingLocation,
        geofenceResult = geofenceResult,
        todayPersonalLog = todayPersonalLog,
        yesterdayMissedCheckOutLog = yesterdayMissedCheckOutLog,
        availableStaffNames = availableStaffNames,
        onDutyStaffKeys = onDutyStaffKeys,
        staffRosterEmpty = staffRosterEmpty,
        selectedCheckInStaffName = selectedCheckInStaffName,
        onSelectCheckInStaff = onSelectCheckInStaff,
        onRequestLocationPermission = onRequestLocationPermission,
        onRefreshLocationAndSync = onRefreshLocationAndSync,
        onCheckIn = onCheckIn,
        onCheckOut = onCheckOut
    )

    MonthlyKpiStrip(summary = personalSummary)

    MonthlyCalendarAndDetailSection(
        monthKey = selectedMonthKey,
        summary = personalSummary,
        selectedDateKey = selectedDateKey,
        onSelectMonth = onSelectMonth,
        onSelectDateKey = onSelectDateKey
    )
}

@Composable
private fun GeofenceStatusCard(
    storeConfig: StoreGeofenceConfig,
    hasLocationPermission: Boolean,
    isFetchingLocation: Boolean,
    currentLocation: LocationSample?,
    geofenceResult: GeofenceCheckResult?,
    locationError: String?,
    onRequestLocationPermission: () -> Unit,
    onRefreshLocationAndSync: () -> Unit
) {
    val cardBg: Color
    val cardBorder: Color
    when {
        !hasLocationPermission -> {
            cardBg = Color.White
            cardBorder = AttendanceBorder
        }
        !storeConfig.isConfigured -> {
            cardBg = AttendanceAmberBg.copy(alpha = 0.45f)
            cardBorder = AttendanceAmber
        }
        geofenceResult?.isInside == true -> {
            cardBg = Color.White
            cardBorder = AttendanceGreen
        }
        geofenceResult != null -> {
            cardBg = Color.White
            cardBorder = AttendanceRed
        }
        else -> {
            cardBg = Color.White
            cardBorder = AttendanceBorder
        }
    }

    Surface(
        color = cardBg,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.5.dp, cardBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(
                    imageVector = if (hasLocationPermission) Icons.Filled.LocationOn else Icons.Filled.LocationOff,
                    contentDescription = null,
                    tint = when {
                        !hasLocationPermission -> AttendanceRed
                        !storeConfig.isConfigured -> AttendanceAmber
                        geofenceResult?.isInside == true -> AttendanceGreen
                        geofenceResult != null -> AttendanceRed
                        else -> AttendanceMuted
                    },
                    modifier = Modifier.size(20.dp)
                )
                Text(
                    text = "Store Geofence Status",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    color = AttendanceInk
                )
            }

            when {
                !hasLocationPermission -> {
                    Text(
                        text = "Location permission is required to verify you are at ${storeConfig.storeLabel} before checking in or out.",
                        fontSize = 13.sp,
                        color = AttendanceMuted
                    )
                    Button(
                        onClick = onRequestLocationPermission,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = AttendanceInk,
                            contentColor = Color.White
                        ),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.MyLocation,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "Allow Location Access",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                !storeConfig.isConfigured -> {
                    Row(
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Warning,
                            contentDescription = null,
                            tint = AttendanceAmber,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = "Store GPS coordinates are not set yet. Please ask an Admin / Manager to set the FILTR store location in Manager View.",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = AttendanceInk
                        )
                    }
                }

                geofenceResult != null -> {
                    val distanceMeters = geofenceResult.distanceMeters.roundToInt()
                    val limitMeters = geofenceResult.allowedRadiusMeters.roundToInt()
                    val isInside = geofenceResult.isInside
                    val pillText = if (isInside) {
                        "Inside FILTR Zone (${distanceMeters}m away • limit ${limitMeters}m)"
                    } else {
                        "Outside FILTR Zone (${distanceMeters}m away — need within ${limitMeters}m)"
                    }

                    Surface(
                        color = if (isInside) AttendanceGreenBg else AttendanceRedBg,
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, if (isInside) AttendanceGreen else AttendanceRed),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(10.dp)
                                    .clip(CircleShape)
                                    .background(if (isInside) AttendanceGreen else AttendanceRed)
                            )
                            Text(
                                text = pillText,
                                color = if (isInside) AttendanceGreen else AttendanceRed,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }

                    if (currentLocation != null) {
                        Text(
                            text = String.format(
                                Locale.US,
                                "GPS accuracy ±%dm • Updated %s",
                                currentLocation.accuracyMeters.roundToInt(),
                                formatTime(currentLocation.capturedAtMs)
                            ),
                            fontSize = 12.sp,
                            color = AttendanceMuted
                        )
                    }
                }

                isFetchingLocation -> {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = AttendanceInk
                        )
                        Text(
                            text = "Fetching current GPS coordinates…",
                            fontSize = 13.sp,
                            color = AttendanceMuted
                        )
                    }
                }

                else -> {
                    Text(
                        text = "GPS fix not acquired yet. Tap Refresh to verify your distance from ${storeConfig.storeLabel}.",
                        fontSize = 13.sp,
                        color = AttendanceMuted
                    )
                    OutlinedButton(
                        onClick = onRefreshLocationAndSync,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        Text(
                            text = "Check GPS Now",
                            color = AttendanceInk,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }

            if (!locationError.isNullOrBlank()) {
                Surface(
                    color = AttendanceRedBg,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = locationError,
                        color = AttendanceRed,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun CheckInOutCard(
    hasLocationPermission: Boolean,
    isFetchingLocation: Boolean,
    geofenceResult: GeofenceCheckResult?,
    todayPersonalLog: AttendanceLogEntity?,
    yesterdayMissedCheckOutLog: AttendanceLogEntity? = null,
    availableStaffNames: List<String>,
    onDutyStaffKeys: Set<String> = emptySet(),
    staffRosterEmpty: Boolean = false,
    selectedCheckInStaffName: String,
    onSelectCheckInStaff: (String) -> Unit,
    onRequestLocationPermission: () -> Unit,
    onRefreshLocationAndSync: () -> Unit,
    onCheckIn: () -> Unit,
    onCheckOut: () -> Unit
) {
    val todayDateStr = remember(todayPersonalLog) {
        AttendanceCalculator.formatIstDateKey()
    }
    val isClockedInOpen = (todayPersonalLog?.checkInTimestamp ?: 0L) > 0L &&
        todayPersonalLog?.checkOutTimestamp == 0L
    val isShiftCompleted = (todayPersonalLog?.checkInTimestamp ?: 0L) > 0L &&
        (todayPersonalLog?.checkOutTimestamp ?: 0L) > 0L
    val isOvernightOpen = isClockedInOpen && todayPersonalLog?.dateKey != todayDateStr
    val isKnownOutside = geofenceResult != null && !geofenceResult.isInside
    val canTapCheckIn = !isClockedInOpen && !isShiftCompleted && !isFetchingLocation && !isKnownOutside
    val canTapCheckOut = isClockedInOpen && !isFetchingLocation && !isKnownOutside

    val shiftStatusLabel: String
    val shiftStatusColor: Color
    val shiftStatusBg: Color
    when {
        !isClockedInOpen && !isShiftCompleted -> {
            shiftStatusLabel = "Not Checked In"
            shiftStatusColor = AttendanceMuted
            shiftStatusBg = AttendanceNeutralBg
        }
        isClockedInOpen -> {
            shiftStatusLabel = if (isOvernightOpen) "On Duty (Overnight)" else "On Duty"
            shiftStatusColor = AttendanceGreen
            shiftStatusBg = AttendanceGreenBg
        }
        else -> {
            shiftStatusLabel = "Shift Completed"
            shiftStatusColor = AttendanceGreen
            shiftStatusBg = AttendanceGreenBg
        }
    }

    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Filled.Schedule,
                        contentDescription = null,
                        tint = AttendanceInk,
                        modifier = Modifier.size(20.dp)
                    )
                    Text(
                        text = "Today's Shift",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = AttendanceInk
                    )
                }

                Surface(
                    color = shiftStatusBg,
                    shape = RoundedCornerShape(999.dp)
                ) {
                    Text(
                        text = shiftStatusLabel,
                        color = shiftStatusColor,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                    )
                }
            }

            if (todayPersonalLog != null) {
                val workedMinutes = resolveWorkedMinutes(todayPersonalLog)
                val workedText = if (todayPersonalLog.checkOutTimestamp > 0L) {
                    AttendanceCalculator.formatWorkedDuration(workedMinutes)
                } else {
                    "In progress"
                }

                Surface(
                    color = AttendanceBg,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, AttendanceBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        ShiftMetricColumn(
                            label = if (isOvernightOpen) "Check-In (${todayPersonalLog.dateKey.takeLast(5)})" else "Check-In",
                            value = formatTime(todayPersonalLog.checkInTimestamp),
                            modifier = Modifier.weight(1f)
                        )
                        ShiftMetricColumn(
                            label = "Check-Out",
                            value = formatTime(todayPersonalLog.checkOutTimestamp),
                            modifier = Modifier.weight(1f)
                        )
                        ShiftMetricColumn(
                            label = "Worked",
                            value = workedText,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            } else {
                Text(
                    text = "No shift punch recorded for today yet. Tap CHECK IN below when starting work.",
                    fontSize = 13.sp,
                    color = AttendanceMuted
                )
            }

            if (yesterdayMissedCheckOutLog != null && !isClockedInOpen) {
                Surface(
                    color = AttendanceAmberBg,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, AttendanceAmber.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "Yesterday (${yesterdayMissedCheckOutLog.dateKey} • In ${formatTime(yesterdayMissedCheckOutLog.checkInTimestamp)}) missed Check-Out. You can Check In for today now; ask Admin to update yesterday's Out time.",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        color = AttendanceInk,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
                    )
                }
            }

            if (availableStaffNames.size > 1 || staffRosterEmpty) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = if (staffRosterEmpty) {
                            "Checking in as (add full team in Manager View → Roster & GPS):"
                        } else {
                            "Checking in as:"
                        },
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AttendanceMuted
                    )
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        items(availableStaffNames) { staffName ->
                            val isSelected = staffName.equals(selectedCheckInStaffName, ignoreCase = true)
                            val isOnDuty = AttendanceCalculator.normalizeStaffKey(staffName) in onDutyStaffKeys
                            FilterChip(
                                selected = isSelected,
                                onClick = { onSelectCheckInStaff(staffName) },
                                label = {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                                    ) {
                                        if (isOnDuty) {
                                            Box(
                                                modifier = Modifier
                                                    .size(7.dp)
                                                    .clip(CircleShape)
                                                    .background(if (isSelected) Color(0xFF86EFAC) else AttendanceGreen)
                                            )
                                        }
                                        Text(
                                            text = staffName,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            maxLines = 1
                                        )
                                    }
                                },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = AttendanceInk,
                                    selectedLabelColor = Color.White,
                                    containerColor = AttendanceNeutralBg,
                                    labelColor = AttendanceInk
                                ),
                                border = FilterChipDefaults.filterChipBorder(
                                    enabled = true,
                                    selected = isSelected,
                                    borderColor = AttendanceBorder,
                                    selectedBorderColor = AttendanceInk
                                ),
                                modifier = Modifier.height(36.dp)
                            )
                        }
                    }
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (isClockedInOpen) {
                    Button(
                        onClick = {
                            if (!hasLocationPermission) onRequestLocationPermission() else onCheckOut()
                        },
                        enabled = canTapCheckOut,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = AttendanceRed,
                            contentColor = Color.White,
                            disabledContainerColor = AttendanceNeutralBg,
                            disabledContentColor = AttendanceMuted
                        ),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(56.dp)
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.Logout,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = when {
                                isFetchingLocation -> "CHECKING GPS…"
                                !hasLocationPermission -> "ALLOW GPS & CHECK OUT"
                                else -> "CHECK OUT (END SHIFT)"
                            },
                            fontSize = 15.sp,
                            fontWeight = FontWeight.ExtraBold,
                            letterSpacing = 0.4.sp
                        )
                    }
                    if (isKnownOutside && geofenceResult != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Outside store (${geofenceResult.distanceMeters.roundToInt()}m away • limit ${geofenceResult.allowedRadiusMeters.roundToInt()}m)",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AttendanceRed,
                                modifier = Modifier.weight(1f)
                            )
                            TextButton(onClick = onRefreshLocationAndSync) {
                                Text("Refresh GPS", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                } else if (!isShiftCompleted) {
                    Button(
                        onClick = {
                            if (!hasLocationPermission) onRequestLocationPermission() else onCheckIn()
                        },
                        enabled = canTapCheckIn,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = AttendanceGreen,
                            contentColor = Color.White,
                            disabledContainerColor = AttendanceNeutralBg,
                            disabledContentColor = AttendanceMuted
                        ),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(56.dp)
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.Login,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = when {
                                isFetchingLocation -> "CHECKING GPS…"
                                !hasLocationPermission -> "ALLOW GPS & CHECK IN"
                                else -> "CHECK IN"
                            },
                            fontSize = 16.sp,
                            fontWeight = FontWeight.ExtraBold,
                            letterSpacing = 0.5.sp
                        )
                    }
                    if (isKnownOutside && geofenceResult != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Move inside FILTR Coffee zone (${geofenceResult.distanceMeters.roundToInt()}m away) to Check In",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AttendanceRed,
                                modifier = Modifier.weight(1f)
                            )
                            TextButton(onClick = onRefreshLocationAndSync) {
                                Text("Refresh GPS", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                } else {
                    Surface(
                        color = AttendanceGreenBg,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, AttendanceGreen.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center
                        ) {
                            Icon(
                                imageVector = Icons.Filled.CheckCircle,
                                contentDescription = null,
                                tint = AttendanceGreen,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "Today's shift checked out cleanly",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = AttendanceGreen
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ShiftMetricColumn(
    label: String,
    value: String,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.Start
    ) {
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = FontWeight.Medium,
            color = AttendanceMuted
        )
        Spacer(modifier = Modifier.height(2.dp))
        Text(
            text = value,
            fontSize = 14.sp,
            fontWeight = FontWeight.Bold,
            color = AttendanceInk
        )
    }
}

@Composable
internal fun MonthlyKpiStrip(summary: MonthlyAttendanceSummary) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            KpiCard(
                label = "Present Days",
                value = summary.presentDays.toString(),
                accentColor = AttendanceGreen,
                fillColor = AttendanceGreenBg.copy(alpha = 0.45f),
                modifier = Modifier.weight(1f)
            )
            KpiCard(
                label = "Absent Days",
                value = summary.absentDays.toString(),
                accentColor = AttendanceRed,
                fillColor = AttendanceRedBg.copy(alpha = 0.45f),
                modifier = Modifier.weight(1f)
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            KpiCard(
                label = "Attendance %",
                value = "${summary.attendancePercent}%",
                accentColor = AttendanceInk,
                fillColor = Color.White,
                modifier = Modifier.weight(1f)
            )
            KpiCard(
                label = "Total Hours",
                value = AttendanceCalculator.formatWorkedDuration(summary.totalWorkedMinutes),
                accentColor = AttendanceInk,
                fillColor = Color.White,
                modifier = Modifier.weight(1f)
            )
        }
    }
}

@Composable
private fun KpiCard(
    label: String,
    value: String,
    accentColor: Color,
    fillColor: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        color = fillColor,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(
            width = 1.dp,
            color = if (fillColor == Color.White) AttendanceBorder else accentColor.copy(alpha = 0.45f)
        ),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp)
        ) {
            Text(
                text = label,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = AttendanceMuted
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = value,
                fontSize = 22.sp,
                fontWeight = FontWeight.ExtraBold,
                color = accentColor
            )
        }
    }
}

@Composable
internal fun MonthlyCalendarAndDetailSection(
    monthKey: String,
    summary: MonthlyAttendanceSummary,
    selectedDateKey: String?,
    onSelectMonth: (String) -> Unit,
    onSelectDateKey: (String) -> Unit,
    onEditSelectedDay: ((AttendanceCalendarDay) -> Unit)? = null
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Month < yyyy-MM > switcher
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(
                        imageVector = Icons.Filled.CalendarMonth,
                        contentDescription = null,
                        tint = AttendanceInk,
                        modifier = Modifier.size(18.dp)
                    )
                    Text(
                        text = "Monthly Calendar",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = AttendanceInk
                    )
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    IconButton(
                        onClick = { onSelectMonth(shiftMonthKey(monthKey, -1)) },
                        modifier = Modifier.size(40.dp)
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                            contentDescription = "Previous month",
                            tint = AttendanceInk
                        )
                    }
                    Surface(
                        color = AttendanceNeutralBg,
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text(
                            text = monthKey,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = AttendanceInk,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                    IconButton(
                        onClick = { onSelectMonth(shiftMonthKey(monthKey, 1)) },
                        modifier = Modifier.size(40.dp)
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                            contentDescription = "Next month",
                            tint = AttendanceInk
                        )
                    }
                }
            }

            // Legend
            @OptIn(ExperimentalLayoutApi::class)
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                CalendarLegendItem(label = "Present / On Duty", color = AttendanceGreen)
                CalendarLegendItem(label = "Absent", color = AttendanceRed)
                CalendarLegendItem(label = "Off", color = AttendanceOff)
                CalendarLegendItem(label = "Upcoming", color = AttendanceMuted)
            }

            // Weekday headers
            val weekdays = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                weekdays.forEach { dayName ->
                    Text(
                        text = dayName,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = AttendanceMuted,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.weight(1f)
                    )
                }
            }

            // 7-column calendar grid using GregorianCalendar offset
            val firstDayOffset = remember(monthKey) { calculateFirstWeekdayOffset(monthKey) }
            val gridCells = remember(summary.days, firstDayOffset) {
                buildList<AttendanceCalendarDay?> {
                    repeat(firstDayOffset) { add(null) }
                    addAll(summary.days)
                    val remainder = size % 7
                    if (remainder != 0) {
                        repeat(7 - remainder) { add(null) }
                    }
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                gridCells.chunked(7).forEach { weekRow ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        weekRow.forEach { day ->
                            if (day == null) {
                                Spacer(
                                    modifier = Modifier
                                        .weight(1f)
                                        .height(46.dp)
                                )
                            } else {
                                CalendarDayCell(
                                    day = day,
                                    isSelected = day.dateKey == selectedDateKey,
                                    onClick = { onSelectDateKey(day.dateKey) },
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }
            }

            val selectedDay = summary.days.firstOrNull { it.dateKey == selectedDateKey }
            if (selectedDay != null) {
                HorizontalDivider(color = AttendanceBorder)
                AttendanceDayDetailCard(
                    day = selectedDay,
                    onEditClick = if (onEditSelectedDay != null) {
                        { onEditSelectedDay(selectedDay) }
                    } else null
                )
            } else {
                Text(
                    text = "Tap any day above to view check-in, check-out, and hours worked.",
                    fontSize = 12.sp,
                    color = AttendanceMuted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }
}

@Composable
private fun CalendarLegendItem(
    label: String,
    color: Color
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp)
    ) {
        Box(
            modifier = Modifier
                .size(10.dp)
                .clip(CircleShape)
                .background(color)
        )
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = FontWeight.Medium,
            color = AttendanceMuted
        )
    }
}

private data class StatusVisuals(
    val label: String,
    val color: Color,
    val bgColor: Color,
    val borderColor: Color
)

private fun resolveDayStatusVisuals(status: DayAttendanceStatus): StatusVisuals = when (status) {
    DayAttendanceStatus.PRESENT -> StatusVisuals(
        label = "Present",
        color = AttendanceGreen,
        bgColor = AttendanceGreenBg,
        borderColor = AttendanceGreen
    )
    DayAttendanceStatus.ON_DUTY -> StatusVisuals(
        label = "On Duty",
        color = AttendanceGreen,
        bgColor = AttendanceGreenBg,
        borderColor = AttendanceGreen
    )
    DayAttendanceStatus.ABSENT -> StatusVisuals(
        label = "Absent",
        color = AttendanceRed,
        bgColor = AttendanceRedBg,
        borderColor = AttendanceRed
    )
    DayAttendanceStatus.WEEKLY_OFF -> StatusVisuals(
        label = "Weekly Off",
        color = AttendanceOff,
        bgColor = AttendanceOffBg,
        borderColor = AttendanceOff
    )
    DayAttendanceStatus.NOT_JOINED -> StatusVisuals(
        label = "Before Start",
        color = AttendanceMuted,
        bgColor = AttendanceNeutralBg,
        borderColor = AttendanceBorder
    )
    DayAttendanceStatus.UPCOMING -> StatusVisuals(
        label = "Upcoming",
        color = AttendanceMuted,
        bgColor = AttendanceNeutralBg,
        borderColor = AttendanceBorder
    )
}

@Composable
private fun CalendarDayCell(
    day: AttendanceCalendarDay,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val visuals = resolveDayStatusVisuals(day.status)
    val isSubtleNeutral = day.status == DayAttendanceStatus.UPCOMING ||
        day.status == DayAttendanceStatus.NOT_JOINED
    val textColor = if (day.status == DayAttendanceStatus.NOT_JOINED) {
        AttendanceMuted.copy(alpha = 0.72f)
    } else {
        visuals.color
    }

    val finalBorderColor = if (isSelected) AttendanceInk else visuals.borderColor
    val finalBorderWidth = when {
        isSelected -> 2.5.dp
        isSubtleNeutral -> 1.dp
        else -> 1.5.dp
    }

    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .height(46.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(visuals.bgColor)
            .border(finalBorderWidth, finalBorderColor, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = day.dayOfMonth.toString(),
                fontSize = 14.sp,
                fontWeight = if (isSubtleNeutral) FontWeight.Medium else FontWeight.ExtraBold,
                color = textColor
            )
            if (day.status == DayAttendanceStatus.ON_DUTY) {
                Box(
                    modifier = Modifier
                        .size(5.dp)
                        .clip(CircleShape)
                        .background(AttendanceGreen)
                )
            }
        }
    }
}

@Composable
private fun AttendanceDayDetailCard(
    day: AttendanceCalendarDay,
    onEditClick: (() -> Unit)? = null
) {
    val visuals = resolveDayStatusVisuals(day.status)

    Surface(
        color = AttendanceBg,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = day.dateKey,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    color = AttendanceInk
                )
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Surface(
                        color = visuals.bgColor,
                        shape = RoundedCornerShape(999.dp)
                    ) {
                        Text(
                            text = visuals.label,
                            color = visuals.color,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                    if (onEditClick != null) {
                        OutlinedButton(
                            onClick = onEditClick,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.height(28.dp)
                        ) {
                            Text("Edit Date", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = AttendanceInk)
                        }
                    }
                }
            }

            val log = day.log
            when (day.status) {
                DayAttendanceStatus.PRESENT, DayAttendanceStatus.ON_DUTY -> {
                    if (log != null) {
                        val checkInMeters = "${log.checkInDistanceMeters.roundToInt()}m"
                        val checkOutText = if (log.checkOutTimestamp > 0L) {
                            "${formatTime(log.checkOutTimestamp)} (${log.checkOutDistanceMeters.roundToInt()}m)"
                        } else {
                            "Active shift"
                        }
                        val workedText = if (log.checkOutTimestamp > 0L) {
                            AttendanceCalculator.formatWorkedDuration(resolveWorkedMinutes(log))
                        } else {
                            "In progress"
                        }

                        DetailRow(label = "Check-In", value = "${formatTime(log.checkInTimestamp)} ($checkInMeters)")
                        DetailRow(label = "Check-Out", value = checkOutText)
                        DetailRow(label = "Hours Worked", value = workedText)
                    } else {
                        Text(
                            text = "${visuals.label} — Shift recorded.",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = visuals.color
                        )
                    }
                }

                DayAttendanceStatus.ABSENT -> {
                    Text(
                        text = "Absent — No check-in was recorded on this date.",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = AttendanceRed
                    )
                }

                DayAttendanceStatus.WEEKLY_OFF -> {
                    Text(
                        text = "Weekly Off — Scheduled day off, not counted as absent.",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = AttendanceOff
                    )
                }

                DayAttendanceStatus.NOT_JOINED -> {
                    Text(
                        text = "Before Start — Attendance tracking started after this date.",
                        fontSize = 13.sp,
                        color = AttendanceMuted
                    )
                }

                DayAttendanceStatus.UPCOMING -> {
                    Text(
                        text = "Upcoming date — attendance not evaluated yet.",
                        fontSize = 13.sp,
                        color = AttendanceMuted
                    )
                }
            }
        }
    }
}

@Composable
private fun DetailRow(
    label: String,
    value: String
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            color = AttendanceMuted
        )
        Text(
            text = value,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            color = AttendanceInk
        )
    }
}

@Composable
private fun ManagerAttendanceView(
    selectedTab: ManagerAttendanceTab,
    onSelectTab: (ManagerAttendanceTab) -> Unit,
    storeConfig: StoreGeofenceConfig,
    hasLocationPermission: Boolean,
    isFetchingLocation: Boolean,
    locationError: String?,
    selectedMonthKey: String,
    availableStaffNames: List<String>,
    selectedManagerStaffName: String,
    managerSummary: MonthlyAttendanceSummary,
    staffRoster: List<StaffRosterEntity>,
    teamRollCall: List<TeamRollCallRow>,
    selectedDateKey: String?,
    onSelectDateKey: (String) -> Unit,
    onRequestLocationPermission: () -> Unit,
    onSelectMonth: (String) -> Unit,
    onSelectManagerStaff: (String) -> Unit,
    onSetStoreLocationHere: () -> Unit,
    onChangeRadiusMeters: (Double) -> Unit,
    onSaveStaffRosterMember: (
        existingId: String?,
        name: String,
        roleTitle: String,
        shiftLabel: String,
        weeklyOffDayOfWeek: Int,
        joinedDateKey: String,
        isActive: Boolean,
        colorHex: String
    ) -> Unit,
    onOpenManualAttendanceEdit: ((staffName: String, day: AttendanceCalendarDay?) -> Unit)? = null
) {
    ManagerSubTabBar(
        selectedTab = selectedTab,
        onSelectTab = onSelectTab
    )

    when (selectedTab) {
        ManagerAttendanceTab.ROLL_CALL -> {
            ManagerRollCallSection(
                teamRollCall = teamRollCall,
                onSelectStaffForCalendar = { staffName ->
                    onSelectManagerStaff(staffName)
                    onSelectTab(ManagerAttendanceTab.CALENDAR)
                },
                onNavigateToRoster = { onSelectTab(ManagerAttendanceTab.ROSTER_GPS) },
                onEditTodayClick = if (onOpenManualAttendanceEdit != null) {
                    { staffName ->
                        val todayKey = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
                        val todayDay = teamRollCall.firstOrNull { it.member.name == staffName }
                            ?.monthlySummary?.days?.firstOrNull { it.dateKey == todayKey }
                        onOpenManualAttendanceEdit(staffName, todayDay)
                    }
                } else null
            )
        }

        ManagerAttendanceTab.CALENDAR -> {
            StaffSelectorRow(
                availableStaffNames = availableStaffNames,
                selectedManagerStaffName = selectedManagerStaffName,
                onSelectManagerStaff = onSelectManagerStaff
            )

            MonthlyKpiStrip(summary = managerSummary)

            MonthlyCalendarAndDetailSection(
                monthKey = selectedMonthKey,
                summary = managerSummary,
                selectedDateKey = selectedDateKey,
                onSelectMonth = onSelectMonth,
                onSelectDateKey = onSelectDateKey,
                onEditSelectedDay = if (onOpenManualAttendanceEdit != null) {
                    { day ->
                        val staff = selectedManagerStaffName.ifBlank { managerSummary.staffName }
                        onOpenManualAttendanceEdit(staff, day)
                    }
                } else null
            )

            DailyLogsCard(
                staffName = selectedManagerStaffName.ifBlank { managerSummary.staffName },
                days = managerSummary.days
            )
        }

        ManagerAttendanceTab.ROSTER_GPS -> {
            StaffRosterManagementCard(
                staffRoster = staffRoster,
                onSaveStaffRosterMember = onSaveStaffRosterMember
            )

            StoreGeofenceSettingsCard(
                storeConfig = storeConfig,
                hasLocationPermission = hasLocationPermission,
                isFetchingLocation = isFetchingLocation,
                locationError = locationError,
                onRequestLocationPermission = onRequestLocationPermission,
                onSetStoreLocationHere = onSetStoreLocationHere,
                onChangeRadiusMeters = onChangeRadiusMeters
            )
        }
    }
}

@Composable
private fun ManagerSubTabBar(
    selectedTab: ManagerAttendanceTab,
    onSelectTab: (ManagerAttendanceTab) -> Unit
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            ManagerAttendanceTab.entries.forEach { tab ->
                val isSelected = tab == selectedTab
                Surface(
                    color = if (isSelected) AttendanceInk else Color.Transparent,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier
                        .weight(1f)
                        .height(40.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { onSelectTab(tab) }
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier.fillMaxSize()
                    ) {
                        Text(
                            text = tab.label,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (isSelected) Color.White else AttendanceMuted,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ManagerRollCallSection(
    teamRollCall: List<TeamRollCallRow>,
    onSelectStaffForCalendar: (String) -> Unit,
    onNavigateToRoster: () -> Unit,
    onEditTodayClick: ((String) -> Unit)? = null
) {
    if (teamRollCall.isEmpty()) {
        Surface(
            color = Color.White,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, AttendanceBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    imageVector = Icons.Filled.Groups,
                    contentDescription = null,
                    tint = AttendanceMuted,
                    modifier = Modifier.size(36.dp)
                )
                Text(
                    text = "No staff added to Roster yet",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    color = AttendanceInk,
                    textAlign = TextAlign.Center
                )
                Text(
                    text = "Add your team members in Roster & GPS to track today's live check-ins, weekly offs, and monthly attendance.",
                    fontSize = 13.sp,
                    color = AttendanceMuted,
                    textAlign = TextAlign.Center
                )
                Button(
                    onClick = onNavigateToRoster,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = AttendanceInk,
                        contentColor = Color.White
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    Icon(
                        imageVector = Icons.Filled.Add,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Go to Roster & GPS",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
        return
    }

    val presentCount = teamRollCall.count {
        it.todayStatus == DayAttendanceStatus.PRESENT || it.todayStatus == DayAttendanceStatus.ON_DUTY
    }
    val offCount = teamRollCall.count { it.todayStatus == DayAttendanceStatus.WEEKLY_OFF }
    val absentCount = teamRollCall.count { it.todayStatus == DayAttendanceStatus.ABSENT }

    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "Today's Roll Call (${teamRollCall.size})",
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                color = AttendanceInk
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                RollCallCountPill(label = "$presentCount In", color = AttendanceGreen, bgColor = AttendanceGreenBg)
                if (offCount > 0) {
                    RollCallCountPill(label = "$offCount Off", color = AttendanceOff, bgColor = AttendanceOffBg)
                }
                RollCallCountPill(label = "$absentCount Abs", color = AttendanceRed, bgColor = AttendanceRedBg)
            }
        }
    }

    teamRollCall.forEach { row ->
        RollCallEmployeeCard(
            row = row,
            onClick = { onSelectStaffForCalendar(row.member.name) },
            onEditToday = if (onEditTodayClick != null) {
                { onEditTodayClick(row.member.name) }
            } else null
        )
    }
}

@Composable
private fun RollCallCountPill(
    label: String,
    color: Color,
    bgColor: Color
) {
    Surface(
        color = bgColor,
        shape = RoundedCornerShape(999.dp)
    ) {
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = color,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
        )
    }
}

@Composable
private fun RollCallEmployeeCard(
    row: TeamRollCallRow,
    onClick: () -> Unit,
    onEditToday: (() -> Unit)? = null
) {
    val visuals = resolveDayStatusVisuals(row.todayStatus)
    val todayLog = row.todayLog
    val arrivalText = if (todayLog != null && todayLog.checkInTimestamp > 0L) {
        formatTime(todayLog.checkInTimestamp)
    } else {
        "—"
    }
    val departureText = if (todayLog != null && todayLog.checkOutTimestamp > 0L) {
        formatTime(todayLog.checkOutTimestamp)
    } else {
        "—"
    }
    val workedText = when {
        todayLog == null || todayLog.checkInTimestamp <= 0L -> "—"
        todayLog.checkOutTimestamp > 0L -> AttendanceCalculator.formatWorkedDuration(resolveWorkedMinutes(todayLog))
        else -> "On Duty"
    }

    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = row.member.name,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = AttendanceInk,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    val offSuffix = if (row.member.weeklyOffDayOfWeek != 0) {
                        " • Off: ${formatDayOfWeekShort(row.member.weeklyOffDayOfWeek)}"
                    } else {
                        ""
                    }
                    Text(
                        text = "${row.member.roleTitle} • ${row.member.shiftLabel}$offSuffix",
                        fontSize = 12.sp,
                        color = AttendanceMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Spacer(modifier = Modifier.width(8.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Surface(
                        color = visuals.bgColor,
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, visuals.borderColor.copy(alpha = 0.5f))
                    ) {
                        Text(
                            text = visuals.label,
                            color = visuals.color,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                    if (onEditToday != null) {
                        OutlinedButton(
                            onClick = onEditToday,
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.height(26.dp)
                        ) {
                            Text("Mark", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = AttendanceInk)
                        }
                    }
                }
            }

            Surface(
                color = AttendanceBg,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, AttendanceBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    ShiftMetricColumn(
                        label = "Arrival",
                        value = arrivalText,
                        modifier = Modifier.weight(1f)
                    )
                    ShiftMetricColumn(
                        label = "Departure",
                        value = departureText,
                        modifier = Modifier.weight(1f)
                    )
                    ShiftMetricColumn(
                        label = "Worked",
                        value = workedText,
                        modifier = Modifier.weight(1f)
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Present: ${row.monthlySummary.presentDays}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = AttendanceGreen
                    )
                    Text(
                        text = "Absent: ${row.monthlySummary.absentDays}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = AttendanceRed
                    )
                    Text(
                        text = "${row.monthlySummary.attendancePercent}%",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AttendanceInk
                    )
                }
                Text(
                    text = "Calendar ›",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AttendanceMuted
                )
            }
        }
    }
}

@Composable
internal fun StaffRosterManagementCard(
    staffRoster: List<StaffRosterEntity>,
    onSaveStaffRosterMember: (
        existingId: String?,
        name: String,
        roleTitle: String,
        shiftLabel: String,
        weeklyOffDayOfWeek: Int,
        joinedDateKey: String,
        isActive: Boolean,
        colorHex: String
    ) -> Unit
) {
    var showEditorDialog by remember { mutableStateOf(false) }
    var editingMember by remember { mutableStateOf<StaffRosterEntity?>(null) }

    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Staff Roster",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = AttendanceInk
                    )
                    Text(
                        text = "${staffRoster.size} ${if (staffRoster.size == 1) "member" else "members"} configured",
                        fontSize = 12.sp,
                        color = AttendanceMuted
                    )
                }

                Button(
                    onClick = {
                        editingMember = null
                        showEditorDialog = true
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = AttendanceInk,
                        contentColor = Color.White
                    ),
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                    modifier = Modifier.height(40.dp)
                ) {
                    Icon(
                        imageVector = Icons.Filled.Add,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = "Add Staff",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }

            if (staffRoster.isEmpty()) {
                Surface(
                    color = AttendanceBg,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, AttendanceBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "No roster members yet. Tap + Add Staff to add baristas, kitchen staff, or helpers.",
                        fontSize = 13.sp,
                        color = AttendanceMuted,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    staffRoster.forEachIndexed { index, member ->
                        if (index > 0) {
                            HorizontalDivider(color = AttendanceBorder)
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    editingMember = member
                                    showEditorDialog = true
                                }
                                .padding(vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(3.dp)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    val dotColor = Color(
                                        KdsBaristaColorPalette.parseComposeColor(
                                            KdsBaristaColorPalette.resolveColorHex(member.name, member.colorHex)
                                        )
                                    )
                                    Box(
                                        modifier = Modifier
                                            .size(10.dp)
                                            .clip(CircleShape)
                                            .background(dotColor)
                                    )
                                    Text(
                                        text = member.name,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = AttendanceInk,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Surface(
                                        color = if (member.isActive) AttendanceGreenBg else AttendanceNeutralBg,
                                        shape = RoundedCornerShape(999.dp)
                                    ) {
                                        Text(
                                            text = if (member.isActive) "Active" else "Inactive",
                                            color = if (member.isActive) AttendanceGreen else AttendanceMuted,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                        )
                                    }
                                }
                                Text(
                                    text = "${member.roleTitle} • ${member.shiftLabel} • Off: ${formatDayOfWeekShort(member.weeklyOffDayOfWeek)}",
                                    fontSize = 12.sp,
                                    color = AttendanceMuted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "Joined: ${member.joinedDateKey.ifBlank { "—" }}",
                                    fontSize = 11.sp,
                                    color = AttendanceMuted
                                )
                            }

                            IconButton(
                                onClick = {
                                    editingMember = member
                                    showEditorDialog = true
                                }
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Edit,
                                    contentDescription = "Edit ${member.name}",
                                    tint = AttendanceInk,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showEditorDialog) {
        StaffRosterEditorDialog(
            existingMember = editingMember,
            onDismiss = { showEditorDialog = false },
            onSave = { existingId, name, roleTitle, shiftLabel, weeklyOffDayOfWeek, joinedDateKey, isActive, colorHex ->
                onSaveStaffRosterMember(
                    existingId,
                    name,
                    roleTitle,
                    shiftLabel,
                    weeklyOffDayOfWeek,
                    joinedDateKey,
                    isActive,
                    colorHex
                )
                showEditorDialog = false
            }
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun StaffRosterEditorDialog(
    existingMember: StaffRosterEntity?,
    onDismiss: () -> Unit,
    onSave: (
        existingId: String?,
        name: String,
        roleTitle: String,
        shiftLabel: String,
        weeklyOffDayOfWeek: Int,
        joinedDateKey: String,
        isActive: Boolean,
        colorHex: String
    ) -> Unit
) {
    val todayDateKey = remember { SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()) }
    var name by remember(existingMember) { mutableStateOf(existingMember?.name.orEmpty()) }
    var roleTitle by remember(existingMember) {
        mutableStateOf(existingMember?.roleTitle?.ifBlank { "Barista" } ?: "Barista")
    }
    var shiftLabel by remember(existingMember) {
        mutableStateOf(existingMember?.shiftLabel?.ifBlank { "Full Day" } ?: "Full Day")
    }
    var weeklyOffDayOfWeek by remember(existingMember) {
        mutableStateOf(existingMember?.weeklyOffDayOfWeek ?: 0)
    }
    var joinedDateKey by remember(existingMember) {
        mutableStateOf(existingMember?.joinedDateKey?.ifBlank { todayDateKey } ?: todayDateKey)
    }
    var isActive by remember(existingMember) { mutableStateOf(existingMember?.isActive ?: true) }
    var selectedColorHex by remember(existingMember) {
        mutableStateOf(
            existingMember?.colorHex?.takeIf { it.isNotBlank() }
                ?: KdsBaristaColorPalette.resolveColorHex(existingMember?.name.orEmpty())
        )
    }

    val roleOptions = remember(roleTitle) {
        val base = listOf("Barista", "Kitchen", "Manager", "Helper")
        if (roleTitle.isNotBlank() && roleTitle !in base) base + roleTitle else base
    }
    val shiftOptions = remember(shiftLabel) {
        val base = listOf("Morning", "Evening", "Full Day")
        if (shiftLabel.isNotBlank() && shiftLabel !in base) base + shiftLabel else base
    }
    val weeklyOffOptions = remember {
        listOf(
            0 to "None",
            Calendar.SUNDAY to "Sun",
            Calendar.MONDAY to "Mon",
            Calendar.TUESDAY to "Tue",
            Calendar.WEDNESDAY to "Wed",
            Calendar.THURSDAY to "Thu",
            Calendar.FRIDAY to "Fri",
            Calendar.SATURDAY to "Sat"
        )
    }

    val trimmedJoined = joinedDateKey.trim()
    val isJoinDateValid = trimmedJoined.isEmpty() || trimmedJoined.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))
    val canSave = name.trim().isNotEmpty() && isJoinDateValid

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Color.White,
        title = {
            Text(
                text = if (existingMember == null) "Add / Edit Staff Member" else "Edit ${existingMember.name}",
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                color = AttendanceInk
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Staff Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Role",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AttendanceMuted
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        roleOptions.forEach { option ->
                            RosterDialogChip(
                                label = option,
                                selected = roleTitle == option,
                                onClick = { roleTitle = option }
                            )
                        }
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Shift",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AttendanceMuted
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        shiftOptions.forEach { option ->
                            RosterDialogChip(
                                label = option,
                                selected = shiftLabel == option,
                                onClick = { shiftLabel = option }
                            )
                        }
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Weekly Off",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AttendanceMuted
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        weeklyOffOptions.forEach { (dayCode, label) ->
                            RosterDialogChip(
                                label = label,
                                selected = weeklyOffDayOfWeek == dayCode,
                                onClick = { weeklyOffDayOfWeek = dayCode }
                            )
                        }
                    }
                }

                OutlinedTextField(
                    value = joinedDateKey,
                    onValueChange = { joinedDateKey = it },
                    label = { Text("Join Date (yyyy-MM-dd)") },
                    isError = !isJoinDateValid,
                    supportingText = if (!isJoinDateValid) {
                        { Text("Use yyyy-MM-dd format (e.g. $todayDateKey)") }
                    } else {
                        null
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "KDS & Attendance Badge Color",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AttendanceMuted
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        KdsBaristaColorPalette.COLORS.forEach { hex ->
                            val swatchColor = Color(KdsBaristaColorPalette.parseComposeColor(hex))
                            val isSelected = selectedColorHex.equals(hex, ignoreCase = true)
                            Box(
                                modifier = Modifier
                                    .size(if (isSelected) 30.dp else 26.dp)
                                    .clip(CircleShape)
                                    .background(swatchColor)
                                    .border(
                                        width = if (isSelected) 2.5.dp else 1.dp,
                                        color = if (isSelected) AttendanceInk else Color.White,
                                        shape = CircleShape
                                    )
                                    .clickable { selectedColorHex = hex }
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Active Staff Member",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AttendanceInk
                        )
                        Text(
                            text = "Syncs across Roll Call, Check-In & KDS",
                            fontSize = 12.sp,
                            color = AttendanceMuted
                        )
                    }
                    Switch(
                        checked = isActive,
                        onCheckedChange = { isActive = it }
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSave(
                        existingMember?.id,
                        name.trim(),
                        roleTitle,
                        shiftLabel,
                        weeklyOffDayOfWeek,
                        trimmedJoined.ifBlank { todayDateKey },
                        isActive,
                        selectedColorHex
                    )
                },
                enabled = canSave,
                colors = ButtonDefaults.buttonColors(
                    containerColor = AttendanceInk,
                    contentColor = Color.White
                ),
                shape = RoundedCornerShape(10.dp)
            ) {
                Text(text = "Save", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(text = "Cancel", color = AttendanceMuted, fontWeight = FontWeight.SemiBold)
            }
        }
    )
}

@Composable
private fun RosterDialogChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = {
            Text(
                text = label,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold
            )
        },
        colors = FilterChipDefaults.filterChipColors(
            selectedContainerColor = AttendanceInk,
            selectedLabelColor = Color.White,
            containerColor = AttendanceNeutralBg,
            labelColor = AttendanceInk
        ),
        border = FilterChipDefaults.filterChipBorder(
            enabled = true,
            selected = selected,
            borderColor = AttendanceBorder,
            selectedBorderColor = AttendanceInk
        ),
        modifier = Modifier.height(34.dp)
    )
}

@Composable
internal fun StoreGeofenceSettingsCard(
    storeConfig: StoreGeofenceConfig,
    hasLocationPermission: Boolean,
    isFetchingLocation: Boolean,
    locationError: String?,
    onRequestLocationPermission: () -> Unit,
    onSetStoreLocationHere: () -> Unit,
    onChangeRadiusMeters: (Double) -> Unit
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(
                    imageVector = Icons.Filled.MyLocation,
                    contentDescription = null,
                    tint = AttendanceInk,
                    modifier = Modifier.size(20.dp)
                )
                Text(
                    text = "Store Geofence Settings",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    color = AttendanceInk
                )
            }

            Surface(
                color = AttendanceBg,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, AttendanceBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = if (storeConfig.isConfigured) {
                            String.format(
                                Locale.US,
                                "Store GPS: %.6f, %.6f",
                                storeConfig.latitude,
                                storeConfig.longitude
                            )
                        } else {
                            "Store GPS: Not configured"
                        },
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (storeConfig.isConfigured) AttendanceInk else AttendanceAmber
                    )
                    Text(
                        text = String.format(
                            Locale.US,
                            "Allowed Radius: %d m",
                            storeConfig.radiusMeters.roundToInt()
                        ),
                        fontSize = 12.sp,
                        color = AttendanceMuted
                    )
                }
            }

            Text(
                text = "Geofence Radius Preset",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = AttendanceMuted
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                RadiusPresetButton(
                    label = "50 m",
                    isSelected = abs(storeConfig.radiusMeters - 50.0) < 0.5,
                    onClick = { onChangeRadiusMeters(50.0) },
                    modifier = Modifier.weight(1f)
                )
                RadiusPresetButton(
                    label = "100 m",
                    isSelected = abs(storeConfig.radiusMeters - 100.0) < 0.5,
                    onClick = { onChangeRadiusMeters(100.0) },
                    modifier = Modifier.weight(1f)
                )
            }

            Button(
                onClick = onSetStoreLocationHere,
                enabled = hasLocationPermission,
                colors = ButtonDefaults.buttonColors(
                    containerColor = AttendanceInk,
                    contentColor = Color.White,
                    disabledContainerColor = AttendanceNeutralBg,
                    disabledContentColor = AttendanceMuted
                ),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
            ) {
                if (isFetchingLocation) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp,
                        color = Color.White
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                } else {
                    Icon(
                        imageVector = Icons.Filled.LocationOn,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                }
                Text(
                    text = "Set Current GPS as FILTR Store",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            if (!hasLocationPermission) {
                OutlinedButton(
                    onClick = onRequestLocationPermission,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    Text(
                        text = "Allow Location Access First",
                        color = AttendanceInk,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }

            if (!locationError.isNullOrBlank()) {
                Text(
                    text = locationError,
                    fontSize = 12.sp,
                    color = AttendanceRed,
                    fontWeight = FontWeight.Medium
                )
            }
        }
    }
}

@Composable
private fun RadiusPresetButton(
    label: String,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    if (isSelected) {
        Button(
            onClick = onClick,
            colors = ButtonDefaults.buttonColors(
                containerColor = AttendanceInk,
                contentColor = Color.White
            ),
            shape = RoundedCornerShape(12.dp),
            modifier = modifier.height(48.dp)
        ) {
            Icon(
                imageVector = Icons.Filled.CheckCircle,
                contentDescription = null,
                modifier = Modifier.size(16.dp)
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = label,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold
            )
        }
    } else {
        OutlinedButton(
            onClick = onClick,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, AttendanceBorder),
            modifier = modifier.height(48.dp)
        ) {
            Text(
                text = label,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = AttendanceInk
            )
        }
    }
}

@Composable
private fun StaffSelectorRow(
    availableStaffNames: List<String>,
    selectedManagerStaffName: String,
    onSelectManagerStaff: (String) -> Unit
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = "Staff Member",
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                color = AttendanceInk,
                modifier = Modifier.padding(horizontal = 16.dp)
            )

            if (availableStaffNames.isEmpty()) {
                Text(
                    text = "No staff attendance records available yet.",
                    fontSize = 13.sp,
                    color = AttendanceMuted,
                    modifier = Modifier.padding(horizontal = 16.dp)
                )
            } else {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(availableStaffNames) { staffName ->
                        val isSelected = staffName == selectedManagerStaffName
                        FilterChip(
                            selected = isSelected,
                            onClick = { onSelectManagerStaff(staffName) },
                            label = {
                                Text(
                                    text = staffName,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = AttendanceInk,
                                selectedLabelColor = Color.White,
                                containerColor = AttendanceNeutralBg,
                                labelColor = AttendanceInk
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = isSelected,
                                borderColor = AttendanceBorder,
                                selectedBorderColor = AttendanceInk
                            ),
                            modifier = Modifier.height(42.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun DailyLogsCard(
    staffName: String,
    days: List<AttendanceCalendarDay>,
    onEditDay: ((AttendanceCalendarDay) -> Unit)? = null
) {
    val todayDateKey = remember { AttendanceCalculator.formatIstDateKey() }
    var showFullSheet by remember { mutableStateOf(false) }
    val recordedDays = remember(days, showFullSheet, todayDateKey) {
        if (showFullSheet) {
            days.filter {
                it.status != DayAttendanceStatus.UPCOMING && it.status != DayAttendanceStatus.NOT_JOINED
            }.sortedByDescending { it.dateKey }
        } else {
            days.filter { it.log != null }.sortedByDescending { it.dateKey }
        }
    }

    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (staffName.isNotBlank()) "Attendance Sheet • $staffName" else "Attendance Sheet",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    color = AttendanceInk,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        color = if (showFullSheet) AttendanceInk else AttendanceNeutralBg,
                        shape = RoundedCornerShape(999.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable { showFullSheet = !showFullSheet }
                    ) {
                        Text(
                            text = if (showFullSheet) "Full Sheet" else "Punches (${recordedDays.size})",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (showFullSheet) Color.White else AttendanceInk,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                        )
                    }
                }
            }

            if (recordedDays.isEmpty()) {
                Text(
                    text = "No punch logs found for this month.",
                    fontSize = 13.sp,
                    color = AttendanceMuted
                )
            } else {
                recordedDays.forEachIndexed { index, day ->
                    if (index > 0) {
                        HorizontalDivider(color = AttendanceBorder)
                    }
                    DailyLogItemRow(
                        day = day,
                        todayDateKey = todayDateKey,
                        onEditClick = if (onEditDay != null) {
                            { onEditDay(day) }
                        } else null
                    )
                }
            }
        }
    }
}

@Composable
private fun DailyLogItemRow(
    day: AttendanceCalendarDay,
    todayDateKey: String,
    onEditClick: (() -> Unit)? = null
) {
    val log = day.log
    val isCompleted = log != null && log.checkOutTimestamp > 0L
    val isOvernightOpen = log != null && log.checkInTimestamp > 0L && !isCompleted &&
        (day.dateKey == todayDateKey || AttendanceCalculator.isWithinOvernightWindow(log.checkInTimestamp))
    val isMissedOut = log != null && log.checkInTimestamp > 0L && !isCompleted && !isOvernightOpen

    val (badgeText, badgeFg, badgeBg) = when {
        isCompleted -> Triple(
            AttendanceCalculator.formatWorkedDuration(resolveWorkedMinutes(log!!)),
            AttendanceGreen,
            AttendanceGreenBg
        )
        isOvernightOpen -> Triple("On Duty", AttendanceGreen, AttendanceGreenBg)
        isMissedOut -> Triple("Missed Out", AttendanceAmber, AttendanceAmberBg)
        day.status == DayAttendanceStatus.WEEKLY_OFF -> Triple("Weekly Off", AttendanceOff, AttendanceOffBg)
        else -> Triple("Absent", AttendanceRed, AttendanceRedBg)
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = day.dateKey,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                color = AttendanceInk
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    color = badgeBg,
                    shape = RoundedCornerShape(999.dp)
                ) {
                    Text(
                        text = badgeText,
                        color = badgeFg,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                    )
                }
                if (onEditClick != null) {
                    OutlinedButton(
                        onClick = onEditClick,
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.height(26.dp)
                    ) {
                        Text("Edit", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = AttendanceInk)
                    }
                }
            }
        }

        if (log != null && log.checkInTimestamp > 0L) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "In: ${formatTime(log.checkInTimestamp)} (${log.checkInDistanceMeters.roundToInt()}m)",
                    fontSize = 12.sp,
                    color = AttendanceMuted
                )
                Text(
                    text = if (isCompleted) {
                        "Out: ${formatTime(log.checkOutTimestamp)} (${log.checkOutDistanceMeters.roundToInt()}m)"
                    } else {
                        "Out: —"
                    },
                    fontSize = 12.sp,
                    color = if (isMissedOut) AttendanceAmber else AttendanceMuted
                )
            }
            if (log.notes.isNotBlank()) {
                Text(
                    text = log.notes,
                    fontSize = 11.sp,
                    color = AttendanceMuted
                )
            }
        }
    }
}

private fun resolveWorkedMinutes(log: AttendanceLogEntity): Int {
    return if (log.workedMinutes > 0) {
        log.workedMinutes
    } else {
        AttendanceCalculator.calculateWorkedMinutes(log.checkInTimestamp, log.checkOutTimestamp)
    }
}

private fun formatTime(timestampMs: Long): String {
    return AttendanceCalculator.formatIstTime12h(timestampMs)
}

private fun calculateFirstWeekdayOffset(monthKey: String): Int {
    val parts = monthKey.split("-")
    val year = parts.getOrNull(0)?.toIntOrNull() ?: return 0
    val month = parts.getOrNull(1)?.toIntOrNull() ?: return 0
    if (month !in 1..12) return 0
    val calendar = GregorianCalendar(year, month - 1, 1)
    return (calendar.get(Calendar.DAY_OF_WEEK) - Calendar.SUNDAY).coerceIn(0, 6)
}

private fun shiftMonthKey(monthKey: String, deltaMonths: Int): String {
    val parts = monthKey.split("-")
    val year = parts.getOrNull(0)?.toIntOrNull()
    val month = parts.getOrNull(1)?.toIntOrNull()
    if (year == null || month == null || month !in 1..12) return monthKey
    val calendar = GregorianCalendar(year, month - 1, 1)
    calendar.add(Calendar.MONTH, deltaMonths)
    return String.format(
        Locale.US,
        "%04d-%02d",
        calendar.get(Calendar.YEAR),
        calendar.get(Calendar.MONTH) + 1
    )
}

@Composable
private fun AdminManualAttendanceDialog(
    staffName: String,
    initialDateKey: String,
    existingLog: AttendanceLogEntity?,
    onDismiss: () -> Unit,
    onSave: (dateKey: String, checkInMs: Long, checkOutMs: Long, notes: String) -> Unit
) {
    var dateKey by remember(initialDateKey) { mutableStateOf(initialDateKey) }
    var mode by remember(existingLog) {
        mutableStateOf(
            when {
                existingLog != null && existingLog.checkInTimestamp > 0L && existingLog.checkOutTimestamp > 0L -> "PRESENT"
                existingLog != null && existingLog.checkInTimestamp > 0L -> "ON_DUTY"
                else -> "PRESENT"
            }
        )
    }
    var checkInHm by remember(existingLog) {
        mutableStateOf(
            if (existingLog != null && existingLog.checkInTimestamp > 0L) {
                AttendanceCalculator.formatIstHm24(existingLog.checkInTimestamp)
            } else {
                "10:00"
            }
        )
    }
    var checkOutHm by remember(existingLog) {
        mutableStateOf(
            if (existingLog != null && existingLog.checkOutTimestamp > 0L) {
                AttendanceCalculator.formatIstHm24(existingLog.checkOutTimestamp)
            } else {
                "22:00"
            }
        )
    }
    var overnightCheckOut by remember(existingLog) {
        mutableStateOf(
            existingLog != null &&
                existingLog.checkInTimestamp > 0L &&
                existingLog.checkOutTimestamp > existingLog.checkInTimestamp &&
                AttendanceCalculator.formatIstDateKey(existingLog.checkOutTimestamp) != existingLog.dateKey
        )
    }
    var notes by remember(existingLog) { mutableStateOf(existingLog?.notes.orEmpty()) }
    val validDate = dateKey.trim().matches(Regex("\\d{4}-\\d{2}-\\d{2}"))

    val parsedInMs = remember(dateKey, checkInHm, mode) {
        if (mode == "ABSENT") 0L
        else AttendanceCalculator.parseManualDateAndTimeToIstMs(dateKey, checkInHm, nextDay = false)
    }
    val parsedOutMs = remember(dateKey, checkOutHm, mode, overnightCheckOut) {
        if (mode != "PRESENT") 0L
        else AttendanceCalculator.parseManualDateAndTimeToIstMs(dateKey, checkOutHm, nextDay = overnightCheckOut)
    }
    val checkInInvalid = mode != "ABSENT" && parsedInMs == null
    val checkOutOrderInvalid = mode == "PRESENT" && parsedInMs != null && parsedOutMs != null && parsedOutMs <= parsedInMs
    val checkOutInvalid = mode == "PRESENT" && (parsedOutMs == null || checkOutOrderInvalid)
    val canSave = validDate && !checkInInvalid && !checkOutInvalid

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Color.White,
        title = {
            Text("Admin Override — $staffName", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = AttendanceInk)
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = dateKey,
                    onValueChange = { dateKey = it },
                    label = { Text("Date (yyyy-MM-dd IST)") },
                    isError = !validDate,
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf(
                        "PRESENT" to "Present",
                        "ON_DUTY" to "On Duty",
                        "ABSENT" to "Mark Absent"
                    ).forEach { (key, label) ->
                        val selected = mode == key
                        Surface(
                            color = if (selected) AttendanceInk else AttendanceNeutralBg,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .weight(1f)
                                .clickable { mode = key }
                        ) {
                            Text(
                                text = label,
                                color = if (selected) Color.White else AttendanceInk,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(vertical = 8.dp)
                            )
                        }
                    }
                }
                if (mode != "ABSENT") {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = checkInHm,
                            onValueChange = { checkInHm = it },
                            label = { Text("In (IST)") },
                            placeholder = { Text("10:00 AM / 14:00") },
                            isError = checkInInvalid,
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        if (mode == "PRESENT") {
                            OutlinedTextField(
                                value = checkOutHm,
                                onValueChange = { checkOutHm = it },
                                label = { Text("Out (IST)") },
                                placeholder = { Text("10:00 PM / 22:00") },
                                isError = checkOutInvalid,
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                    Text(
                        text = when {
                            checkInInvalid -> "Invalid Check-In time. Use 14:30 or 02:30 PM (IST)."
                            checkOutOrderInvalid -> "Check-Out must be after Check-In (turn on Overnight if after midnight)."
                            checkOutInvalid -> "Invalid Check-Out time. Use 22:30 or 10:30 PM (IST)."
                            else -> "Supports 24h (14:30) or 12h (2:30 PM) in IST."
                        },
                        fontSize = 11.sp,
                        color = if (checkInInvalid || checkOutInvalid) AttendanceRed else AttendanceMuted
                    )
                    if (mode == "PRESENT") {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Overnight Check-Out (+1 day past midnight)",
                                fontSize = 12.sp,
                                color = AttendanceInk,
                                modifier = Modifier.weight(1f)
                            )
                            Switch(
                                checked = overnightCheckOut,
                                onCheckedChange = { overnightCheckOut = it }
                            )
                        }
                    }
                }
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text("Reason / Admin Note") },
                    placeholder = { Text("e.g. Forgot check-in") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    when (mode) {
                        "ABSENT" -> onSave(dateKey.trim(), 0L, 0L, notes.trim())
                        "ON_DUTY" -> parsedInMs?.let { inMs ->
                            onSave(dateKey.trim(), inMs, 0L, notes.trim())
                        }
                        else -> if (parsedInMs != null && parsedOutMs != null && parsedOutMs > parsedInMs) {
                            onSave(dateKey.trim(), parsedInMs, parsedOutMs, notes.trim())
                        }
                    }
                },
                enabled = canSave,
                colors = ButtonDefaults.buttonColors(containerColor = AttendanceInk, contentColor = Color.White),
                shape = RoundedCornerShape(8.dp)
            ) {
                Text("Save Entry", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = AttendanceMuted)
            }
        },
        shape = RoundedCornerShape(16.dp)
    )
}
