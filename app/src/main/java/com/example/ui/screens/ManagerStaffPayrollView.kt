package com.example.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material.icons.filled.CardGiftcard
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.example.data.entity.StaffRosterEntity
import com.example.domain.attendance.AttendanceCalculator
import com.example.domain.attendance.AttendanceCalendarDay
import com.example.domain.attendance.DayAttendanceStatus
import com.example.domain.attendance.MonthlyAttendanceSummary
import com.example.domain.attendance.StaffMemberProfile
import com.example.domain.attendance.StoreGeofenceConfig
import com.example.domain.attendance.TeamRollCallRow
import com.example.domain.attendance.formatDayOfWeekShort
import com.example.domain.kds.KdsBaristaColorPalette
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.roundToInt

private enum class AdminDirectoryScreenMode {
    STAFF_LIST,
    EMPLOYEE_DETAIL,
    ROSTER_AND_GPS
}

private fun shiftMonthKey(monthKey: String, deltaMonths: Int): String {
    return try {
        val sdf = SimpleDateFormat("yyyy-MM", Locale.US)
        val parsed = sdf.parse(monthKey) ?: Date()
        val cal = Calendar.getInstance().apply {
            time = parsed
            add(Calendar.MONTH, deltaMonths)
        }
        sdf.format(cal.time)
    } catch (_: Exception) {
        monthKey
    }
}

private fun formatMonthTitle(monthKey: String): String {
    return try {
        val sdf = SimpleDateFormat("yyyy-MM", Locale.US)
        val out = SimpleDateFormat("MMMM yyyy", Locale.US)
        val parsed = sdf.parse(monthKey)
        if (parsed != null) out.format(parsed) else monthKey
    } catch (_: Exception) {
        monthKey
    }
}

private fun compressKycImageToJpeg(context: Context, uri: Uri): ByteArray? {
    var bmp: Bitmap? = null
    var scaled: Bitmap? = null
    return try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var inSample = 1
        while (bounds.outWidth / inSample > 1200 || bounds.outHeight / inSample > 1200) {
            inSample *= 2
        }
        val opts = BitmapFactory.Options().apply { inSampleSize = inSample.coerceAtLeast(1) }
        bmp = context.contentResolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, opts)
        } ?: return null

        val maxSide = 1100f
        val ratio = minOf(maxSide / bmp.width, maxSide / bmp.height, 1f)
        val outW = (bmp.width * ratio).roundToInt().coerceAtLeast(1)
        val outH = (bmp.height * ratio).roundToInt().coerceAtLeast(1)
        val finalBmp = if (ratio < 1f) {
            scaled = Bitmap.createScaledBitmap(bmp, outW, outH, true)
            scaled
        } else bmp

        val out = ByteArrayOutputStream()
        finalBmp.compress(Bitmap.CompressFormat.JPEG, 84, out)
        out.toByteArray()
    } catch (_: Exception) {
        null
    } finally {
        if (scaled != null && scaled !== bmp) scaled.recycle()
        bmp?.recycle()
    }
}

@Composable
internal fun ManagerStaffDirectoryAndPayrollView(
    storeConfig: StoreGeofenceConfig,
    hasLocationPermission: Boolean,
    isFetchingLocation: Boolean,
    locationError: String?,
    selectedMonthKey: String,
    selectedManagerStaffName: String,
    managerSummary: MonthlyAttendanceSummary,
    staffRoster: List<StaffRosterEntity>,
    teamRollCall: List<TeamRollCallRow>,
    staffProfiles: Map<String, StaffMemberProfile>,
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
    onOpenManualAttendanceEdit: ((staffName: String, day: AttendanceCalendarDay?) -> Unit)? = null,
    onSaveStaffProfile: (staffId: String, salary: Double, phone: String, aadhaarLast4: String, notes: String) -> Unit = { _, _, _, _, _ -> },
    onUploadStaffAadhaar: (staffId: String, jpegBytes: ByteArray) -> Unit = { _, _ -> },
    onAddStaffBonus: (staffId: String, festival: String, amount: Double, dateKey: String, note: String) -> Unit = { _, _, _, _, _ -> },
    onDeleteStaffBonus: (staffId: String, bonusId: String) -> Unit = { _, _ -> },
    onSyncAttendanceToSheets: (() -> Unit)? = null
) {
    var mode by remember { mutableStateOf(AdminDirectoryScreenMode.STAFF_LIST) }
    var selectedStaffId by remember { mutableStateOf<String?>(null) }
    var showAddStaffModal by remember { mutableStateOf(false) }

    when (mode) {
        AdminDirectoryScreenMode.STAFF_LIST -> {
            // Clean Staff Names Directory
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, AttendanceBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Staff Team (${teamRollCall.size})",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Black,
                                color = AttendanceInk
                            )
                            Text(
                                text = "Tap any employee to view Attendance, Salary, Leave, Aadhaar KYC & Bonus",
                                fontSize = 11.sp,
                                color = AttendanceMuted
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton(
                                onClick = { mode = AdminDirectoryScreenMode.ROSTER_AND_GPS },
                                shape = RoundedCornerShape(10.dp),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                            ) {
                                Icon(Icons.Default.Settings, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("GPS & Roster", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                            Button(
                                onClick = { showAddStaffModal = true },
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = AttendanceInk),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(modifier = Modifier.width(3.dp))
                                Text("Add Staff", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }

                    // Month Selector Strip & Sheets Sync
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(AttendanceNeutralBg, RoundedCornerShape(10.dp))
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(
                            onClick = { onSelectMonth(shiftMonthKey(selectedMonthKey, -1)) },
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "Previous month")
                        }
                        Text(
                            text = formatMonthTitle(selectedMonthKey),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = AttendanceInk
                        )
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            if (onSyncAttendanceToSheets != null) {
                                OutlinedButton(
                                    onClick = onSyncAttendanceToSheets,
                                    shape = RoundedCornerShape(8.dp),
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                    modifier = Modifier.height(28.dp)
                                ) {
                                    Text("Sync Sheet", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = AttendanceInk)
                                }
                            }
                            IconButton(
                                onClick = { onSelectMonth(shiftMonthKey(selectedMonthKey, 1)) },
                                modifier = Modifier.size(32.dp)
                            ) {
                                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "Next month")
                            }
                        }
                    }

                    if (teamRollCall.isEmpty()) {
                        Surface(
                            color = AttendanceNeutralBg,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = "No staff members added yet. Tap '+ Add Staff' to add Kanha or your team members.",
                                fontSize = 13.sp,
                                color = AttendanceMuted,
                                modifier = Modifier.padding(16.dp)
                            )
                        }
                    } else {
                        teamRollCall.forEach { row ->
                            val member = row.member
                            val profile = staffProfiles[member.id]
                                ?: staffProfiles[AttendanceCalculator.normalizeStaffKey(member.name)]
                            val payroll = AttendanceCalculator.computeMonthlyPayroll(
                                monthKey = selectedMonthKey,
                                summary = row.monthlySummary,
                                profile = profile
                            )
                            val avatarColor = Color(
                                KdsBaristaColorPalette.parseComposeColor(
                                    KdsBaristaColorPalette.resolveColorHex(member.name, member.colorHex)
                                )
                            )
                            val (statusLabel, statusFg, statusBg) = when (row.todayStatus) {
                                DayAttendanceStatus.PRESENT -> Triple("Present", AttendanceGreen, AttendanceGreenBg)
                                DayAttendanceStatus.ON_DUTY -> Triple("On Duty", AttendanceGreen, AttendanceGreenBg)
                                DayAttendanceStatus.WEEKLY_OFF -> Triple("Weekly Off", AttendanceOff, AttendanceOffBg)
                                DayAttendanceStatus.ABSENT -> Triple("Absent / Leave", AttendanceRed, AttendanceRedBg)
                                else -> Triple("Upcoming", AttendanceMuted, AttendanceNeutralBg)
                            }
                            Surface(
                                color = Color.White,
                                shape = RoundedCornerShape(14.dp),
                                border = BorderStroke(1.dp, AttendanceBorder),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        selectedStaffId = member.id
                                        onSelectManagerStaff(member.name)
                                        mode = AdminDirectoryScreenMode.EMPLOYEE_DETAIL
                                    }
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(12.dp),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Box(
                                        contentAlignment = Alignment.Center,
                                        modifier = Modifier
                                            .size(42.dp)
                                            .clip(CircleShape)
                                            .background(avatarColor)
                                    ) {
                                        Text(
                                            text = member.name.trim().take(1).uppercase(),
                                            color = Color.White,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.Black
                                        )
                                    }
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = member.name,
                                            fontSize = 15.sp,
                                            fontWeight = FontWeight.ExtraBold,
                                            color = AttendanceInk
                                        )
                                        val todayInText = row.todayLog?.let { l ->
                                            if (l.checkInTimestamp > 0L) {
                                                val inT = AttendanceCalculator.formatIstTime12h(l.checkInTimestamp)
                                                val outT = if (l.checkOutTimestamp > 0L) AttendanceCalculator.formatIstTime12h(l.checkOutTimestamp) else "On Duty"
                                                "Today: $inT - $outT"
                                            } else null
                                        }
                                        Text(
                                            text = todayInText ?: "${member.roleTitle} • Joined ${member.joinedDateKey.ifBlank { "—" }}",
                                            fontSize = 11.sp,
                                            color = AttendanceMuted
                                        )
                                        if (payroll.monthlySalary > 0.0) {
                                            Text(
                                                text = "Earned: ₹${payroll.earnedTillDate.toInt()} • Leaves: ${payroll.leaveDays} (−₹${payroll.leaveDeductionAmount.toInt()})",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                color = AttendanceInk
                                            )
                                        }
                                    }
                                    Column(
                                        horizontalAlignment = Alignment.End,
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Surface(color = statusBg, shape = RoundedCornerShape(8.dp)) {
                                            Text(
                                                text = statusLabel,
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = statusFg,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                            )
                                        }
                                        Icon(
                                            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                                            contentDescription = "Open profile",
                                            tint = AttendanceMuted,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        AdminDirectoryScreenMode.EMPLOYEE_DETAIL -> {
            val member = teamRollCall.firstOrNull {
                it.member.id == selectedStaffId || it.member.name.equals(selectedManagerStaffName, ignoreCase = true)
            }?.member ?: staffRoster.firstOrNull {
                it.id == selectedStaffId || it.name.equals(selectedManagerStaffName, ignoreCase = true)
            }

            if (member == null) {
                mode = AdminDirectoryScreenMode.STAFF_LIST
            } else {
                val activeSummary = if (managerSummary.staffName.equals(member.name, ignoreCase = true)) {
                    managerSummary
                } else {
                    teamRollCall.firstOrNull { it.member.id == member.id }?.monthlySummary ?: managerSummary
                }
                val profile = staffProfiles[member.id]
                    ?: staffProfiles[AttendanceCalculator.normalizeStaffKey(member.name)]
                ManagerEmployeeFullDetailPage(
                    member = member,
                    profile = profile,
                    monthKey = selectedMonthKey,
                    summary = activeSummary,
                    selectedDateKey = selectedDateKey,
                    onBack = { mode = AdminDirectoryScreenMode.STAFF_LIST },
                    onSelectMonth = onSelectMonth,
                    onSelectDateKey = onSelectDateKey,
                    onEditDate = if (onOpenManualAttendanceEdit != null) {
                        { day -> onOpenManualAttendanceEdit(member.name, day) }
                    } else null,
                    onSaveRosterDetails = onSaveStaffRosterMember,
                    onSaveStaffProfile = { salary, phone, aadhaar, notes ->
                        onSaveStaffProfile(member.id, salary, phone, aadhaar, notes)
                    },
                    onUploadStaffAadhaar = { bytes ->
                        onUploadStaffAadhaar(member.id, bytes)
                    },
                    onAddStaffBonus = { festival, amount, dKey, note ->
                        onAddStaffBonus(member.id, festival, amount, dKey, note)
                    },
                    onDeleteStaffBonus = { bonusId ->
                        onDeleteStaffBonus(member.id, bonusId)
                    }
                )
            }
        }

        AdminDirectoryScreenMode.ROSTER_AND_GPS -> {
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, AttendanceBorder),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { mode = AdminDirectoryScreenMode.STAFF_LIST }
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = AttendanceInk)
                    Text("Back to Staff Directory", fontWeight = FontWeight.Bold, fontSize = 14.sp, color = AttendanceInk)
                }
            }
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

    if (showAddStaffModal) {
        StaffRosterEditorDialog(
            existingMember = null,
            onDismiss = { showAddStaffModal = false },
            onSave = { id, name, role, shift, offDay, joinDate, active, color ->
                onSaveStaffRosterMember(id, name, role, shift, offDay, joinDate, active, color)
                showAddStaffModal = false
            }
        )
    }
}

@Composable
private fun ManagerEmployeeFullDetailPage(
    member: StaffRosterEntity,
    profile: StaffMemberProfile?,
    monthKey: String,
    summary: MonthlyAttendanceSummary,
    selectedDateKey: String?,
    onBack: () -> Unit,
    onSelectMonth: (String) -> Unit,
    onSelectDateKey: (String) -> Unit,
    onEditDate: ((AttendanceCalendarDay) -> Unit)?,
    onSaveRosterDetails: (
        existingId: String?,
        name: String,
        roleTitle: String,
        shiftLabel: String,
        weeklyOffDayOfWeek: Int,
        joinedDateKey: String,
        isActive: Boolean,
        colorHex: String
    ) -> Unit,
    onSaveStaffProfile: (salary: Double, phone: String, aadhaarLast4: String, notes: String) -> Unit,
    onUploadStaffAadhaar: (jpegBytes: ByteArray) -> Unit,
    onAddStaffBonus: (festival: String, amount: Double, dateKey: String, note: String) -> Unit,
    onDeleteStaffBonus: (bonusId: String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val payroll = remember(monthKey, summary, profile) {
        AttendanceCalculator.computeMonthlyPayroll(monthKey, summary, profile)
    }
    var showSalaryKycDialog by remember { mutableStateOf(false) }
    var showRosterEditDialog by remember { mutableStateOf(false) }
    var showAddBonusDialog by remember { mutableStateOf(false) }
    var showFullAadhaarDialog by remember { mutableStateOf(false) }
    var isCompressingPhoto by remember { mutableStateOf(false) }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent()
    ) { uri ->
        if (uri != null) {
            isCompressingPhoto = true
            scope.launch {
                val bytes = withContext(Dispatchers.IO) { compressKycImageToJpeg(context, uri) }
                isCompressingPhoto = false
                if (bytes != null) {
                    onUploadStaffAadhaar(bytes)
                } else {
                    Toast.makeText(context, "Could not read selected photo", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    // 1. Back + Employee Header Card
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedButton(
                    onClick = onBack,
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                ) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("All Staff", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                OutlinedButton(
                    onClick = { showRosterEditDialog = true },
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                ) {
                    Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(14.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Edit Join Date / Off", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }

            Text(
                text = member.name,
                fontSize = 20.sp,
                fontWeight = FontWeight.Black,
                color = AttendanceInk
            )
            Text(
                text = "${member.roleTitle} • ${member.shiftLabel} • Joined: ${member.joinedDateKey.ifBlank { "Not set" }} • Off: ${formatDayOfWeekShort(member.weeklyOffDayOfWeek)}",
                fontSize = 12.sp,
                color = AttendanceMuted
            )
        }
    }

    // 2. Daily-Divided Salary & Live Earnings Card
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Monthly Salary & Daily Pay", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = AttendanceInk)
                    Text(
                        text = "Divided across ${payroll.daysInMonth} days in ${formatMonthTitle(monthKey)}",
                        fontSize = 11.sp,
                        color = AttendanceMuted
                    )
                }
                Button(
                    onClick = { showSalaryKycDialog = true },
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = AttendanceInk),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                ) {
                    Text(if (payroll.monthlySalary > 0) "Edit Salary" else "Set Salary", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PayrollMiniTile(
                    label = "Monthly Salary",
                    value = "₹${payroll.monthlySalary.toInt()}",
                    sub = "₹${String.format(Locale.US, "%.0f", payroll.perDaySalary)} / day",
                    fgColor = AttendanceInk,
                    bgColor = AttendanceNeutralBg,
                    modifier = Modifier.weight(1f)
                )
                PayrollMiniTile(
                    label = "Earned Till Date",
                    value = "₹${payroll.earnedTillDate.toInt()}",
                    sub = "${payroll.paidDaysTillDate} paid days (${payroll.presentDays}P + ${payroll.weeklyOffDays}Off)",
                    fgColor = AttendanceGreen,
                    bgColor = AttendanceGreenBg,
                    modifier = Modifier.weight(1f)
                )
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PayrollMiniTile(
                    label = "Leave Loss (${payroll.leaveDays} days)",
                    value = "−₹${payroll.leaveDeductionAmount.toInt()}",
                    sub = "${payroll.leaveDays} absent/leave days",
                    fgColor = if (payroll.leaveDays > 0) AttendanceRed else AttendanceMuted,
                    bgColor = if (payroll.leaveDays > 0) AttendanceRedBg else AttendanceNeutralBg,
                    modifier = Modifier.weight(1f)
                )
                PayrollMiniTile(
                    label = "Net Payable (w/ Bonus)",
                    value = "₹${payroll.netPayableTillDate.toInt()}",
                    sub = if (payroll.bonusThisMonth > 0) "Includes +₹${payroll.bonusThisMonth.toInt()} bonus" else "No bonus this month",
                    fgColor = AttendanceOff,
                    bgColor = AttendanceOffBg,
                    modifier = Modifier.weight(1f)
                )
            }
        }
    }

    // 3. Personal Details & Aadhaar / ID Photo Upload Card
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Default.Badge, contentDescription = null, tint = AttendanceInk, modifier = Modifier.size(18.dp))
                    Text("Personal Details & Aadhaar KYC", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = AttendanceInk)
                }
                OutlinedButton(
                    onClick = { showSalaryKycDialog = true },
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    Text("Edit Details", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }

            Text(
                text = "Joining Date: ${member.joinedDateKey.ifBlank { "Not set" }}  •  Phone: ${profile?.phone?.ifBlank { "Not added" } ?: "Not added"}",
                fontSize = 12.sp,
                color = AttendanceInk
            )
            Text(
                text = "Aadhaar / ID Ref: ${profile?.aadhaarLast4?.ifBlank { "Not added" } ?: "Not added"}" +
                    if (!profile?.personalNotes.isNullOrBlank()) " • ${profile?.personalNotes}" else "",
                fontSize = 12.sp,
                color = AttendanceMuted
            )

            val aadhaarUrl = profile?.aadhaarPhotoUrl.orEmpty()
            if (aadhaarUrl.isNotBlank()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(170.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(AttendanceNeutralBg)
                        .clickable { showFullAadhaarDialog = true }
                ) {
                    AsyncImage(
                        model = aadhaarUrl,
                        contentDescription = "Aadhaar Card Image",
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxWidth().height(170.dp)
                    )
                }
            }

            Button(
                onClick = { photoPickerLauncher.launch("image/*") },
                enabled = !isCompressingPhoto,
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = AttendanceInk),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Default.UploadFile, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = when {
                        isCompressingPhoto -> "Uploading Aadhaar Photo..."
                        aadhaarUrl.isNotBlank() -> "Replace Aadhaar / ID Photo"
                        else -> "Upload Aadhaar / ID Photo"
                    },
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }

    // 4. Festival & Extra Bonus Tracker Card
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, AttendanceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Icon(Icons.Default.CardGiftcard, contentDescription = null, tint = AttendanceAmber, modifier = Modifier.size(18.dp))
                        Text("Festival & Extra Bonuses", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = AttendanceInk)
                    }
                    Text(
                        text = "This Month: ₹${payroll.bonusThisMonth.toInt()} • All-Time: ₹${payroll.totalBonusesAllTime.toInt()}",
                        fontSize = 11.sp,
                        color = AttendanceMuted
                    )
                }
                Button(
                    onClick = { showAddBonusDialog = true },
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = AttendanceAmber),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                ) {
                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(15.dp))
                    Spacer(modifier = Modifier.width(3.dp))
                    Text("Add Bonus", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }

            val bonuses = profile?.bonuses.orEmpty()
            if (bonuses.isEmpty()) {
                Text("No festival or extra bonuses recorded yet.", fontSize = 12.sp, color = AttendanceMuted)
            } else {
                bonuses.forEach { b ->
                    Surface(
                        color = AttendanceNeutralBg,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "${b.festivalName} (+₹${b.amount.toInt()})",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = AttendanceInk
                                )
                                Text(
                                    text = "${b.dateKey}" + if (b.note.isNotBlank()) " • ${b.note}" else "",
                                    fontSize = 11.sp,
                                    color = AttendanceMuted
                                )
                            }
                            IconButton(onClick = { onDeleteStaffBonus(b.id) }, modifier = Modifier.size(32.dp)) {
                                Icon(Icons.Default.Delete, contentDescription = "Delete bonus", tint = AttendanceRed, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        }
    }

    // 5. Attendance Performance & Calendar (Admin edits status directly; no personal check-in/out widget)
    MonthlyKpiStrip(summary = summary)
    MonthlyCalendarAndDetailSection(
        monthKey = monthKey,
        summary = summary,
        selectedDateKey = selectedDateKey,
        onSelectMonth = onSelectMonth,
        onSelectDateKey = onSelectDateKey,
        onEditSelectedDay = onEditDate
    )
    DailyLogsCard(
        staffName = member.name,
        days = summary.days,
        onEditDay = onEditDate
    )

    if (showSalaryKycDialog) {
        StaffSalaryAndKycDialog(
            memberName = member.name,
            profile = profile,
            onDismiss = { showSalaryKycDialog = false },
            onSave = { salary, phone, aadhaar, notes ->
                onSaveStaffProfile(salary, phone, aadhaar, notes)
                showSalaryKycDialog = false
            }
        )
    }

    if (showAddBonusDialog) {
        AddFestivalBonusDialog(
            memberName = member.name,
            onDismiss = { showAddBonusDialog = false },
            onAdd = { festival, amount, dKey, note ->
                onAddStaffBonus(festival, amount, dKey, note)
                showAddBonusDialog = false
            }
        )
    }

    if (showRosterEditDialog) {
        StaffRosterEditorDialog(
            existingMember = member,
            onDismiss = { showRosterEditDialog = false },
            onSave = { id, name, role, shift, offDay, joinDate, active, color ->
                onSaveRosterDetails(id, name, role, shift, offDay, joinDate, active, color)
                showRosterEditDialog = false
            }
        )
    }

    if (showFullAadhaarDialog && !profile?.aadhaarPhotoUrl.isNullOrBlank()) {
        AlertDialog(
            onDismissRequest = { showFullAadhaarDialog = false },
            title = { Text("${member.name} — Aadhaar / ID Document", fontWeight = FontWeight.Bold, fontSize = 15.sp) },
            text = {
                AsyncImage(
                    model = profile!!.aadhaarPhotoUrl,
                    contentDescription = "Aadhaar full preview",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp)
                )
            },
            confirmButton = {
                TextButton(onClick = { showFullAadhaarDialog = false }) { Text("Close") }
            }
        )
    }
}

@Composable
private fun PayrollMiniTile(
    label: String,
    value: String,
    sub: String,
    fgColor: Color,
    bgColor: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        color = bgColor,
        shape = RoundedCornerShape(12.dp),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = AttendanceMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(value, fontSize = 17.sp, fontWeight = FontWeight.Black, color = fgColor)
            Text(sub, fontSize = 10.sp, color = AttendanceMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun StaffSalaryAndKycDialog(
    memberName: String,
    profile: StaffMemberProfile?,
    onDismiss: () -> Unit,
    onSave: (salary: Double, phone: String, aadhaarLast4: String, notes: String) -> Unit
) {
    var salaryText by remember(profile) {
        val s = profile?.monthlySalary ?: 0.0
        mutableStateOf(if (s <= 0.0) "" else if (s % 1.0 == 0.0) s.toLong().toString() else s.toString())
    }
    var phoneText by remember(profile) { mutableStateOf(profile?.phone.orEmpty()) }
    var aadhaarText by remember(profile) { mutableStateOf(profile?.aadhaarLast4.orEmpty()) }
    var notesText by remember(profile) { mutableStateOf(profile?.personalNotes.orEmpty()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Color.White,
        title = { Text("Salary & KYC — $memberName", fontWeight = FontWeight.Black, fontSize = 16.sp) },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = salaryText,
                    onValueChange = { raw -> salaryText = raw.filter { it.isDigit() || it == '.' } },
                    label = { Text("Monthly Salary (₹)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = phoneText,
                    onValueChange = { phoneText = it },
                    label = { Text("Mobile / Contact Number") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = aadhaarText,
                    onValueChange = { aadhaarText = it },
                    label = { Text("Aadhaar No. (full or last 4 digits)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = notesText,
                    onValueChange = { notesText = it },
                    label = { Text("Address / Emergency Contact / Notes") },
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSave(
                        salaryText.toDoubleOrNull() ?: 0.0,
                        phoneText,
                        aadhaarText,
                        notesText
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = AttendanceInk)
            ) {
                Text("Save Details", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}

@Composable
private fun AddFestivalBonusDialog(
    memberName: String,
    onDismiss: () -> Unit,
    onAdd: (festival: String, amount: Double, dateKey: String, note: String) -> Unit
) {
    val todayKey = remember { SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()) }
    var festival by remember { mutableStateOf("Diwali") }
    var amountText by remember { mutableStateOf("") }
    var dateKey by remember { mutableStateOf(todayKey) }
    var note by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Color.White,
        title = { Text("Add Bonus — $memberName", fontWeight = FontWeight.Black, fontSize = 16.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(listOf("Diwali", "Holi", "Eid", "Christmas", "New Year", "Performance")) { tag ->
                        val sel = festival.equals(tag, ignoreCase = true)
                        Surface(
                            color = if (sel) AttendanceAmber else AttendanceNeutralBg,
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.clickable { festival = tag }
                        ) {
                            Text(
                                text = tag,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (sel) Color.White else AttendanceInk,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                            )
                        }
                    }
                }
                OutlinedTextField(
                    value = festival,
                    onValueChange = { festival = it },
                    label = { Text("Festival / Occasion Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = amountText,
                    onValueChange = { raw -> amountText = raw.filter { it.isDigit() || it == '.' } },
                    label = { Text("Bonus Amount (₹)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = dateKey,
                    onValueChange = { dateKey = it },
                    label = { Text("Date (yyyy-MM-dd)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    label = { Text("Note (optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val amt = amountText.toDoubleOrNull() ?: 0.0
                    if (festival.isNotBlank() && amt > 0.0) {
                        onAdd(festival, amt, dateKey, note)
                    }
                },
                enabled = festival.isNotBlank() && (amountText.toDoubleOrNull() ?: 0.0) > 0.0,
                colors = ButtonDefaults.buttonColors(containerColor = AttendanceAmber)
            ) {
                Text("Add Bonus", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}
