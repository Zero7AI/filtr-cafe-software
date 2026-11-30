package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.NightsStay
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.filled.WbSunny
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.entity.KitchenInventoryEntryEntity
import com.example.data.entity.KitchenInventoryItemEntity
import com.example.data.entity.KitchenInventoryShiftEntity
import com.example.data.entity.MenuItemEntity
import com.example.domain.kitchen.DailyClosingV2Submission
import com.example.domain.kitchen.KitchenAlertRule
import com.example.domain.kitchen.KitchenAuditEntryV2
import com.example.domain.kitchen.KitchenBalanceV2
import com.example.domain.kitchen.KitchenClosingRecordV2
import com.example.domain.kitchen.KitchenClosingStatus
import com.example.domain.kitchen.KitchenCountingMode
import com.example.domain.kitchen.KitchenInventoryCalculator
import com.example.domain.kitchen.KitchenInventoryLedger
import com.example.domain.kitchen.KitchenSection
import com.example.domain.kitchen.KitchenShiftType
import com.example.domain.kitchen.KitchenStockInTxV2
import com.example.domain.kitchen.KitchenStockStatus
import com.example.domain.kitchen.KitchenTrackingType
import com.example.domain.kitchen.KitchenVarianceRow
import com.example.domain.kitchen.StockInBatchItemV2
import kotlin.math.abs
import com.example.ui.KitchenInventoryDashboardSummary
import com.example.ui.KitchenInventoryViewRoute
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

internal val KitchenBg = Color(0xFFF8FAFC)
internal val KitchenInk = Color(0xFF09090B)
internal val KitchenMuted = Color(0xFF64748B)
internal val KitchenBorder = Color(0xFFE2E8F0)
internal val KitchenGreen = Color(0xFF16A34A)
internal val KitchenOrange = Color(0xFFD97706)
internal val KitchenRed = Color(0xFFDC2626)
internal val KitchenSky = Color(0xFF0284C7)

@Composable
fun KitchenInventoryScreen(
    isManager: Boolean,
    summary: KitchenInventoryDashboardSummary,
    route: KitchenInventoryViewRoute,
    activeItems: List<KitchenInventoryItemEntity>,
    allItems: List<KitchenInventoryItemEntity>,
    entriesToday: List<KitchenInventoryEntryEntity>,
    allShifts: List<KitchenInventoryShiftEntity>,
    allEntries: List<KitchenInventoryEntryEntity>,
    previousClosingShift: KitchenInventoryShiftEntity?,
    previousClosingEntries: List<KitchenInventoryEntryEntity>,
    onNavigate: (KitchenInventoryViewRoute) -> Unit,
    onStartOrResumeShift: (KitchenShiftType) -> Unit,
    onOpenFirstUnchecked: (KitchenShiftType, String?) -> Unit,
    onSaveItemAndAdvance: (
        shiftType: KitchenShiftType,
        item: KitchenInventoryItemEntity,
        sealedQty: Int,
        openedQty: Int,
        openedRemainingQty: Double,
        wastageQty: Double,
        wastageReason: String,
        nextItemId: String?,
        nextSectionId: String?
    ) -> Unit,
    onSubmitShift: (KitchenShiftType, String) -> Unit,
    onSaveItemConfig: (
        existingId: String?,
        name: String,
        emoji: String,
        sectionId: String,
        countingMode: String,
        unitLabel: String,
        containerLabel: String,
        packSize: Double,
        minThreshold: Double,
        targetLevel: Double,
        isActive: Boolean
    ) -> Unit,
    onRefresh: () -> Unit,
    onRecordStockIn: (
        item: KitchenInventoryItemEntity,
        sealedInQty: Int,
        looseInQty: Double,
        ratePerPack: Double,
        supplierName: String
    ) -> Unit = { _, _, _, _, _ -> },
    menuItems: List<MenuItemEntity> = emptyList(),
    onLogInternalUsage: (
        category: String,
        sourceType: String,
        menuItem: MenuItemEntity?,
        menuQty: Double,
        kitchenItem: KitchenInventoryItemEntity?,
        rawQty: Double,
        note: String
    ) -> Unit = { _, _, _, _, _, _, _ -> },
    onDeleteInternalUsage: (String) -> Unit = {},
    alertRules: Map<String, KitchenAlertRule> = emptyMap(),
    onSaveAlertRule: (
        itemId: String,
        alertThresholdQty: Double?,
        alertMinSealedPacks: Int?,
        supplierName: String,
        notifyEnabled: Boolean,
        priorityTier: Int
    ) -> Unit = { _, _, _, _, _, _ -> },
    v2Balances: Map<String, KitchenBalanceV2> = emptyMap(),
    v2Closings: List<KitchenClosingRecordV2> = emptyList(),
    v2StockIns: List<KitchenStockInTxV2> = emptyList(),
    v2AuditLog: List<KitchenAuditEntryV2> = emptyList(),
    onRecordStockInBatchV2: (
        items: List<StockInBatchItemV2>,
        supplierName: String,
        idempotencyKey: String
    ) -> Unit = { _, _, _ -> },
    onRecordStockInV2: (
        item: KitchenInventoryItemEntity,
        sealedReceived: Int,
        unsealedReceived: Int,
        weightReceived: Double,
        inputUnit: String,
        supplierName: String,
        idempotencyKey: String
    ) -> Unit = { _, _, _, _, _, _, _ -> },
    onSubmitDailyClosingV2: (
        submissions: List<DailyClosingV2Submission>,
        status: KitchenClosingStatus,
        idempotencyKey: String
    ) -> Unit = { _, _, _ -> },
    onRecordAdminCorrectionV2: (
        item: KitchenInventoryItemEntity,
        sealedQty: Int?,
        hasUnsealed: Boolean?,
        weightQty: Double?,
        reason: String,
        idempotencyKey: String
    ) -> Unit = { _, _, _, _, _, _ -> },
    modifier: Modifier = Modifier
) {
    var showStockInDialog by remember { mutableStateOf(false) }
    var stockInPreselectId by remember { mutableStateOf<String?>(null) }
    var showInternalUsageDialog by remember { mutableStateOf(false) }
    var showDailyClosingV2Dialog by remember { mutableStateOf(false) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(KitchenBg)
    ) {
        // Persistent FILTR COFFEE Branded Header Bar
        Surface(
            color = Color.White,
            shadowElevation = 2.dp
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f)
                    ) {
                        if (route != KitchenInventoryViewRoute.Dashboard) {
                            IconButton(
                                onClick = {
                                    when (route) {
                                        is KitchenInventoryViewRoute.SectionCounting ->
                                            onNavigate(KitchenInventoryViewRoute.ShiftOverview(route.shiftType))
                                        else -> onNavigate(KitchenInventoryViewRoute.Dashboard)
                                    }
                                },
                                modifier = Modifier.size(36.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                                    contentDescription = "Back",
                                    tint = KitchenInk
                                )
                            }
                            Spacer(modifier = Modifier.width(6.dp))
                        } else {
                            Surface(
                                color = KitchenInk,
                                shape = CircleShape,
                                modifier = Modifier.size(34.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Default.Restaurant,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.width(10.dp))
                        }
                        Column {
                            Text(
                                text = "FILTR COFFEE • KITCHEN",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = KitchenSky,
                                letterSpacing = 0.8.sp
                            )
                            Text(
                                text = when (route) {
                                    KitchenInventoryViewRoute.Dashboard -> "Staff Kitchen"
                                    is KitchenInventoryViewRoute.ShiftOverview -> route.shiftType.label
                                    is KitchenInventoryViewRoute.SectionCounting -> route.shiftType.label
                                    is KitchenInventoryViewRoute.ShiftSubmittedConfirmation -> "${route.shiftType.label} Saved"
                                    KitchenInventoryViewRoute.ManagerHub -> "Admin Kitchen Stock"
                                },
                                fontSize = 17.sp,
                                fontWeight = FontWeight.Black,
                                color = KitchenInk,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = onRefresh, modifier = Modifier.size(36.dp)) {
                            Icon(
                                imageVector = Icons.Default.Refresh,
                                contentDescription = "Sync Inventory",
                                tint = KitchenInk,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                        if (isManager) {
                            Spacer(modifier = Modifier.width(4.dp))
                            val inManager = route is KitchenInventoryViewRoute.ManagerHub
                            Surface(
                                color = if (inManager) KitchenInk else Color(0xFFFEF3C7),
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, if (inManager) KitchenInk else Color(0xFFF59E0B)),
                                modifier = Modifier.clickable {
                                    onNavigate(
                                        if (inManager) KitchenInventoryViewRoute.Dashboard
                                        else KitchenInventoryViewRoute.ManagerHub
                                    )
                                }
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.AdminPanelSettings,
                                        contentDescription = null,
                                        tint = if (inManager) Color.White else Color(0xFFB45309),
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = if (inManager) "Staff View" else "Manager",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (inManager) Color.White else Color(0xFFB45309)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        when (route) {
            KitchenInventoryViewRoute.Dashboard -> {
                KitchenEmployeeDashboard(
                    summary = summary,
                    activeItems = activeItems,
                    v2Balances = v2Balances,
                    v2Closings = v2Closings,
                    onOpenStockIn = { itemId ->
                        stockInPreselectId = itemId
                        showStockInDialog = true
                    },
                    onOpenDailyClosingV2 = {
                        showDailyClosingV2Dialog = true
                    }
                )
            }

            is KitchenInventoryViewRoute.ShiftOverview -> {
                KitchenShiftOverviewView(
                    shiftType = route.shiftType,
                    summary = summary,
                    activeItems = activeItems,
                    entriesToday = entriesToday,
                    onStartSection = { secId -> onOpenFirstUnchecked(route.shiftType, secId) },
                    onResumeNextUnchecked = { onOpenFirstUnchecked(route.shiftType, null) },
                    onSubmitShift = { notes -> onSubmitShift(route.shiftType, notes) }
                )
            }

            is KitchenInventoryViewRoute.SectionCounting -> {
                KitchenGuidedCountingView(
                    shiftType = route.shiftType,
                    initialSectionId = route.sectionId,
                    selectedItemId = route.selectedItemId,
                    activeItems = activeItems,
                    entriesToday = entriesToday,
                    previousClosingShift = previousClosingShift,
                    previousClosingEntries = previousClosingEntries,
                    varianceRows = summary.varianceRows,
                    onSelectSectionOrItem = { secId, itemId ->
                        onNavigate(
                            KitchenInventoryViewRoute.SectionCounting(
                                shiftType = route.shiftType,
                                sectionId = secId,
                                selectedItemId = itemId
                            )
                        )
                    },
                    onSaveItemAndAdvance = onSaveItemAndAdvance,
                    onFinishReview = {
                        onNavigate(KitchenInventoryViewRoute.ShiftOverview(route.shiftType))
                    }
                )
            }

            is KitchenInventoryViewRoute.ShiftSubmittedConfirmation -> {
                val shift = if (route.shiftType == KitchenShiftType.OPENING) summary.openingShift else summary.closingShift
                val entries = entriesToday.filter { it.shiftType == route.shiftType.id && it.isChecked }
                KitchenShiftSubmittedView(
                    shiftType = route.shiftType,
                    shift = shift,
                    entries = entries,
                    totalActiveItems = activeItems.size,
                    onBackToDashboard = { onNavigate(KitchenInventoryViewRoute.Dashboard) }
                )
            }

            KitchenInventoryViewRoute.ManagerHub -> {
                KitchenInventoryManagerView(
                    summary = summary,
                    allItems = allItems,
                    allShifts = allShifts,
                    allEntries = allEntries,
                    onSaveItemConfig = onSaveItemConfig,
                    onOpenStockIn = { itemId ->
                        stockInPreselectId = itemId
                        showStockInDialog = true
                    },
                    onOpenInternalUsage = {
                        showInternalUsageDialog = true
                    },
                    onDeleteInternalEntry = onDeleteInternalUsage,
                    alertRules = alertRules,
                    onSaveAlertRule = onSaveAlertRule,
                    v2Balances = v2Balances,
                    v2Closings = v2Closings,
                    v2StockIns = v2StockIns,
                    v2AuditLog = v2AuditLog,
                    onRecordAdminCorrectionV2 = onRecordAdminCorrectionV2
                )
            }
        }
    }

    if (showStockInDialog) {
        KitchenStockInDialog(
            activeItems = activeItems,
            v2Balances = v2Balances,
            preselectedItemId = stockInPreselectId,
            onDismiss = { showStockInDialog = false },
            onSubmitBatch = { batchItems, supplier, idemKey ->
                onRecordStockInBatchV2(batchItems, supplier, idemKey)
                showStockInDialog = false
            }
        )
    }

    if (showDailyClosingV2Dialog) {
        KitchenDailyClosingV2Dialog(
            activeItems = activeItems,
            v2Balances = v2Balances,
            varianceRows = summary.varianceRows,
            v2Closings = v2Closings,
            onDismiss = { showDailyClosingV2Dialog = false },
            onSubmit = { submissions, status, idemKey ->
                onSubmitDailyClosingV2(submissions, status, idemKey)
                showDailyClosingV2Dialog = false
            }
        )
    }

    if (showInternalUsageDialog) {
        KitchenInternalUsageDialog(
            activeItems = activeItems,
            menuItems = menuItems,
            onDismiss = { showInternalUsageDialog = false },
            onSubmit = { category, sourceType, menuItem, menuQty, kitchenItem, rawQty, note ->
                onLogInternalUsage(category, sourceType, menuItem, menuQty, kitchenItem, rawQty, note)
                showInternalUsageDialog = false
            }
        )
    }
}

@Composable
private fun KitchenEmployeeDashboard(
    summary: KitchenInventoryDashboardSummary,
    activeItems: List<KitchenInventoryItemEntity>,
    v2Balances: Map<String, KitchenBalanceV2>,
    v2Closings: List<KitchenClosingRecordV2>,
    onOpenStockIn: (preselectItemId: String?) -> Unit = {},
    onOpenDailyClosingV2: () -> Unit = {}
) {
    val closedFinalCount = v2Closings.count { it.status == KitchenClosingStatus.FINAL }
    val draftCount = v2Closings.count { it.status == KitchenClosingStatus.DRAFT }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Minimal Staff Context Card (No costs, no POS numbers, no purchase clutter)
        item {
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, KitchenBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = summary.formattedDate,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = KitchenInk
                        )
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = "Staff: ${summary.staffName} • ${activeItems.size} Active SKUs",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = KitchenMuted
                        )
                    }
                    Surface(
                        color = KitchenSky.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text(
                            text = "$closedFinalCount / ${activeItems.size} Closed",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = KitchenSky,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }
            }
        }

        // Giant Card 1: STOCK IN (POS-style + / - SKU Grid)
        item {
            ShiftActionButtonCard(
                title = "STOCK IN",
                subtitle = "Tap + / − on delivered full packets or enter weight (g/kg/ml/L) and submit once.",
                isSubmitted = false,
                isInProgress = false,
                accentColor = KitchenGreen,
                icon = Icons.Default.Add,
                onClick = { onOpenStockIn(null) }
            )
        }

        // Giant Card 2: DAILY CLOSING (Carried-forward Available -> Adjust Remaining & Unsealed)
        item {
            ShiftActionButtonCard(
                title = "DAILY CLOSING",
                subtitle = when {
                    closedFinalCount >= activeItems.size && activeItems.isNotEmpty() ->
                        "All items saved for today • Tap anytime to adjust remaining stock"
                    closedFinalCount > 0 ->
                        "$closedFinalCount saved today • Tap to update or close more items"
                    draftCount > 0 ->
                        "$draftCount Draft saved • Tap to complete remaining sealed/unsealed or weight counts"
                    else ->
                        "Adjust remaining sealed packets, open packet (YES/NO), or weight remaining."
                },
                isSubmitted = closedFinalCount > 0 && closedFinalCount == activeItems.size,
                isInProgress = draftCount > 0,
                accentColor = KitchenSky,
                icon = Icons.Default.CheckCircle,
                onClick = onOpenDailyClosingV2
            )
        }
    }
}

@Composable
private fun KitchenStatBox(
    label: String,
    value: String,
    accent: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, KitchenBorder),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(vertical = 10.dp, horizontal = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(
                text = value,
                fontSize = 17.sp,
                fontWeight = FontWeight.Black,
                color = accent
            )
            Text(
                text = label,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                color = KitchenMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun ShiftActionButtonCard(
    title: String,
    subtitle: String,
    isSubmitted: Boolean,
    isInProgress: Boolean,
    accentColor: Color,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    onClick: () -> Unit
) {
    val bgColor = when {
        isSubmitted -> Color(0xFFF0FDF4)
        isInProgress -> Color(0xFFFFFBEB)
        else -> Color.White
    }
    val borderColor = when {
        isSubmitted -> KitchenGreen
        isInProgress -> KitchenOrange
        else -> accentColor
    }
    Surface(
        color = bgColor,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(2.dp, borderColor),
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Surface(
                    color = borderColor.copy(alpha = 0.14f),
                    shape = CircleShape,
                    modifier = Modifier.size(46.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = if (isSubmitted) Icons.Default.CheckCircle else icon,
                            contentDescription = null,
                            tint = borderColor,
                            modifier = Modifier.size(24.dp)
                        )
                    }
                }
                Spacer(modifier = Modifier.width(12.dp))
                Column {
                    Text(
                        text = title,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Black,
                        color = KitchenInk
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = subtitle,
                        fontSize = 12.sp,
                        color = KitchenMuted
                    )
                }
            }
            Spacer(modifier = Modifier.width(8.dp))
            Surface(
                color = borderColor,
                shape = RoundedCornerShape(10.dp)
            ) {
                Text(
                    text = when {
                        isSubmitted -> "VIEW"
                        isInProgress -> "RESUME"
                        else -> "START"
                    },
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Black,
                    color = Color.White,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                )
            }
        }
    }
}

@Composable
private fun KitchenShiftOverviewView(
    shiftType: KitchenShiftType,
    summary: KitchenInventoryDashboardSummary,
    activeItems: List<KitchenInventoryItemEntity>,
    entriesToday: List<KitchenInventoryEntryEntity>,
    onStartSection: (String) -> Unit,
    onResumeNextUnchecked: () -> Unit,
    onSubmitShift: (String) -> Unit
) {
    val shift = if (shiftType == KitchenShiftType.OPENING) summary.openingShift else summary.closingShift
    val entriesMap = entriesToday
        .filter { it.shiftType == shiftType.id && it.isChecked }
        .associateBy { it.itemId }
    val totalCount = activeItems.size
    val checkedCount = activeItems.count { it.id in entriesMap }
    val pendingSections = KitchenSection.entries.filter { sec ->
        val secItems = activeItems.filter { it.sectionId == sec.id }
        secItems.isNotEmpty() && secItems.any { it.id !in entriesMap }
    }
    var shiftNotes by remember(shift?.id) { mutableStateOf(shift?.notes ?: "") }
    var showIncompleteConfirmDialog by remember { mutableStateOf(false) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, KitchenBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "${shiftType.label} • ${summary.formattedDate}",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Black,
                        color = KitchenInk
                    )
                    Text(
                        text = "Checked by ${summary.staffName} • $checkedCount of $totalCount items done",
                        fontSize = 13.sp,
                        color = KitchenMuted
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    LinearProgressIndicator(
                        progress = { if (totalCount > 0) checkedCount.toFloat() / totalCount else 0f },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(10.dp)
                            .clip(RoundedCornerShape(6.dp)),
                        color = KitchenGreen,
                        trackColor = Color(0xFFE2E8F0)
                    )
                    Spacer(modifier = Modifier.height(14.dp))
                    Button(
                        onClick = onResumeNextUnchecked,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = KitchenInk),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(20.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = if (checkedCount == 0) "Start Counting (Item 1)" else if (checkedCount < totalCount) "Resume Next Unchecked Item" else "Review Counted Items",
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp
                        )
                    }
                }
            }
        }

        items(KitchenSection.entries) { section ->
            val secItems = activeItems.filter { it.sectionId == section.id }
            val secChecked = secItems.count { it.id in entriesMap }
            val isSecDone = secItems.isNotEmpty() && secChecked == secItems.size
            Surface(
                color = if (secItems.isEmpty()) Color(0xFFF1F5F9) else Color.White,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(
                    width = if (secItems.isNotEmpty() && !isSecDone) 1.5.dp else 1.dp,
                    color = if (isSecDone) KitchenGreen else if (secItems.isNotEmpty()) KitchenOrange else KitchenBorder
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(enabled = secItems.isNotEmpty()) { onStartSection(section.id) }
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        Text(section.iconEmoji, fontSize = 26.sp)
                        Spacer(modifier = Modifier.width(12.dp))
                        Column {
                            Text(
                                text = section.title,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = KitchenInk
                            )
                            Text(
                                text = if (secItems.isEmpty()) {
                                    "No items configured (Empty section)"
                                } else {
                                    "$secChecked / ${secItems.size} checked • Tap to count"
                                },
                                fontSize = 12.sp,
                                color = KitchenMuted
                            )
                        }
                    }
                    if (secItems.isNotEmpty()) {
                        Surface(
                            color = if (isSecDone) KitchenGreen else KitchenOrange,
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Text(
                                text = if (isSecDone) "DONE" else "OPEN",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Black,
                                color = Color.White,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            }
        }

        item {
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, KitchenBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    OutlinedTextField(
                        value = shiftNotes,
                        onValueChange = { shiftNotes = it },
                        label = { Text("Shift Notes (optional)") },
                        placeholder = { Text("Any delivery or kitchen notes...") },
                        modifier = Modifier.fillMaxWidth(),
                        maxLines = 3
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    Button(
                        onClick = {
                            if (pendingSections.isNotEmpty()) {
                                showIncompleteConfirmDialog = true
                            } else {
                                onSubmitShift(shiftNotes)
                            }
                        },
                        enabled = checkedCount > 0,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (pendingSections.isEmpty() && checkedCount > 0) KitchenGreen else KitchenInk
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp)
                    ) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = if (pendingSections.isEmpty() && checkedCount > 0) {
                                "Submit ${shiftType.label}"
                            } else {
                                "Submit ${shiftType.label} ($checkedCount/$totalCount)"
                            },
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                }
            }
        }
    }

    if (showIncompleteConfirmDialog) {
        AlertDialog(
            onDismissRequest = { showIncompleteConfirmDialog = false },
            title = { Text("Unfinished Sections", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    "You have ${totalCount - checkedCount} unchecked items in:\n" +
                        pendingSections.joinToString("\n") { "• ${it.title}" } +
                        "\n\nOnce submitted, this shift cannot be re-submitted. Continue?"
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        showIncompleteConfirmDialog = false
                        onSubmitShift(shiftNotes)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = KitchenOrange)
                ) {
                    Text("Submit Anyway", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showIncompleteConfirmDialog = false }) {
                    Text("Keep Counting")
                }
            }
        )
    }
}

@Composable
private fun KitchenGuidedCountingView(
    shiftType: KitchenShiftType,
    initialSectionId: String?,
    selectedItemId: String?,
    activeItems: List<KitchenInventoryItemEntity>,
    entriesToday: List<KitchenInventoryEntryEntity>,
    previousClosingShift: KitchenInventoryShiftEntity?,
    previousClosingEntries: List<KitchenInventoryEntryEntity>,
    varianceRows: List<KitchenVarianceRow> = emptyList(),
    onSelectSectionOrItem: (sectionId: String, itemId: String) -> Unit,
    onSaveItemAndAdvance: (
        shiftType: KitchenShiftType,
        item: KitchenInventoryItemEntity,
        sealedQty: Int,
        openedQty: Int,
        openedRemainingQty: Double,
        wastageQty: Double,
        wastageReason: String,
        nextItemId: String?,
        nextSectionId: String?
    ) -> Unit,
    onFinishReview: () -> Unit
) {
    val orderedAllItems = remember(activeItems) {
        activeItems.sortedWith(
            compareBy<KitchenInventoryItemEntity> { KitchenSection.fromId(it.sectionId).orderIndex }
                .thenBy { it.orderIndex }
                .thenBy { it.name }
        )
    }
    if (orderedAllItems.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("No inventory items configured yet.", color = KitchenMuted)
        }
        return
    }

    val currentItem = remember(orderedAllItems, selectedItemId, initialSectionId) {
        orderedAllItems.firstOrNull { it.id == selectedItemId }
            ?: orderedAllItems.firstOrNull { it.sectionId == initialSectionId }
            ?: orderedAllItems.first()
    }
    val currentSectionId = currentItem.sectionId
    val sectionItems = remember(orderedAllItems, currentSectionId) {
        orderedAllItems.filter { it.sectionId == currentSectionId }
    }
    val currentGlobalIdx = orderedAllItems.indexOfFirst { it.id == currentItem.id }.coerceAtLeast(0)
    val nextGlobalItem = orderedAllItems.getOrNull(currentGlobalIdx + 1)
    val prevGlobalItem = if (currentGlobalIdx > 0) orderedAllItems[currentGlobalIdx - 1] else null

    val entriesMap = remember(entriesToday, shiftType) {
        entriesToday.filter { it.shiftType == shiftType.id }.associateBy { it.itemId }
    }
    val existingEntry = entriesMap[currentItem.id]
    val prevClosingEntry = remember(previousClosingEntries, currentItem.id) {
        previousClosingEntries.firstOrNull { it.itemId == currentItem.id }
    }
    val todayOpeningEntry = remember(entriesToday, currentItem.id) {
        entriesToday.firstOrNull { it.shiftType == KitchenShiftType.OPENING.id && it.itemId == currentItem.id }
    }
    val currentVarianceRow = remember(varianceRows, currentItem.id) {
        varianceRows.firstOrNull { it.item.id == currentItem.id }
    }

    val mode = KitchenCountingMode.fromId(currentItem.countingMode)

    // Pre-fill Closing from Stock IN / Available baseline (so staff simply subtracts Used Today, e.g. 60 - 10 = 50), NEVER 0!
    val defaultSeedTriple = remember(
        currentItem.id,
        shiftType,
        existingEntry?.checkedAt,
        currentVarianceRow?.availableQty,
        currentVarianceRow?.algoRemainingQty,
        prevClosingEntry?.totalUsableQty,
        todayOpeningEntry?.totalUsableQty
    ) {
        if (existingEntry != null) {
            Triple(existingEntry.sealedQty, existingEntry.openedQty, existingEntry.openedRemainingQty)
        } else if (shiftType == KitchenShiftType.OPENING) {
            val qty = prevClosingEntry?.totalUsableQty
                ?: currentVarianceRow?.openingQty
                ?: 0.0
            KitchenInventoryCalculator.decomposeUsableToSealedOpened(currentItem, qty)
        } else {
            val baseAvailable = currentVarianceRow?.availableQty
                ?: todayOpeningEntry?.totalUsableQty
                ?: prevClosingEntry?.totalUsableQty
                ?: currentVarianceRow?.algoRemainingQty
                ?: 0.0
            KitchenInventoryCalculator.decomposeUsableToSealedOpened(currentItem, baseAvailable)
        }
    }

    var sealedQty by remember(currentItem.id, existingEntry?.checkedAt, defaultSeedTriple) {
        mutableIntStateOf(defaultSeedTriple.first)
    }
    var openedQty by remember(currentItem.id, existingEntry?.checkedAt, defaultSeedTriple) {
        mutableIntStateOf(defaultSeedTriple.second)
    }
    var openedRemainingText by remember(currentItem.id, existingEntry?.checkedAt, defaultSeedTriple) {
        val seedVal = defaultSeedTriple.third
        mutableStateOf(
            if (seedVal == 0.0) "" else if (seedVal % 1.0 == 0.0) seedVal.toLong().toString() else seedVal.toString()
        )
    }
    var selectedPct by remember(currentItem.id, existingEntry?.checkedAt, defaultSeedTriple) {
        mutableDoubleStateOf(defaultSeedTriple.third)
    }
    var wastageText by remember(currentItem.id, existingEntry?.checkedAt) {
        val w = existingEntry?.wastageQty ?: 0.0
        mutableStateOf(if (w == 0.0) "" else if (w % 1.0 == 0.0) w.toLong().toString() else w.toString())
    }
    var wastageReason by remember(currentItem.id, existingEntry?.checkedAt) {
        mutableStateOf(existingEntry?.wastageReason ?: "")
    }

    val parsedRemaining = if (mode == KitchenCountingMode.SEALED_AND_PERCENTAGE) {
        selectedPct
    } else {
        openedRemainingText.toDoubleOrNull() ?: 0.0
    }
    val calculatedTotal = KitchenInventoryCalculator.calculateTotalUsableQty(
        countingMode = currentItem.countingMode,
        packSize = currentItem.packSize,
        sealedQty = sealedQty,
        openedQty = openedQty,
        openedRemainingQty = parsedRemaining
    )
    val liveStatus = KitchenInventoryCalculator.evaluateStockStatus(calculatedTotal, currentItem.minStockThreshold)
    val statusColor = when (liveStatus) {
        KitchenStockStatus.GREEN -> KitchenGreen
        KitchenStockStatus.ORANGE -> KitchenOrange
        KitchenStockStatus.RED -> KitchenRed
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Section Jump Strip
        LazyRow(
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier
                .fillMaxWidth()
                .background(Color.White)
        ) {
            items(KitchenSection.entries) { section ->
                val secList = orderedAllItems.filter { it.sectionId == section.id }
                if (secList.isNotEmpty()) {
                    val isSel = section.id == currentSectionId
                    val doneCount = secList.count { entriesMap[it.id]?.isChecked == true }
                    Surface(
                        color = if (isSel) KitchenInk else Color(0xFFF1F5F9),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.clickable {
                            val firstUnchecked = secList.firstOrNull { entriesMap[it.id]?.isChecked != true } ?: secList.first()
                            onSelectSectionOrItem(section.id, firstUnchecked.id)
                        }
                    ) {
                        Text(
                            text = "${section.iconEmoji} ${section.shortTitle} ($doneCount/${secList.size})",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (isSel) Color.White else KitchenInk,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                        )
                    }
                }
            }
        }

        // Compact Item Selector Strip within Section
        LazyRow(
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFFF1F5F9))
        ) {
            items(sectionItems) { secItem ->
                val isCurrent = secItem.id == currentItem.id
                val isDone = entriesMap[secItem.id]?.isChecked == true
                Surface(
                    color = when {
                        isCurrent -> KitchenSky
                        isDone -> Color(0xFFDCFCE7)
                        else -> Color.White
                    },
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, if (isCurrent) KitchenSky else KitchenBorder),
                    modifier = Modifier.clickable { onSelectSectionOrItem(currentSectionId, secItem.id) }
                ) {
                    Text(
                        text = "${if (isDone && !isCurrent) "✓ " else ""}${secItem.iconEmoji} ${secItem.name}",
                        fontSize = 11.sp,
                        fontWeight = if (isCurrent) FontWeight.Bold else FontWeight.Medium,
                        color = if (isCurrent) Color.White else if (isDone) KitchenGreen else KitchenInk,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp)
                    )
                }
            }
        }

        // Scrollable Focused Item Card
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(18.dp),
                border = BorderStroke(1.5.dp, KitchenBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Item ${currentGlobalIdx + 1} of ${orderedAllItems.size}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = KitchenMuted
                        )
                        Surface(
                            color = statusColor.copy(alpha = 0.14f),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Text(
                                text = liveStatus.label.uppercase(),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Black,
                                color = statusColor,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    // Item Header
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Surface(
                            color = Color(0xFFF8FAFC),
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(1.dp, KitchenBorder),
                            modifier = Modifier.size(56.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text(currentItem.iconEmoji, fontSize = 30.sp)
                            }
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = currentItem.name,
                                fontSize = 20.sp,
                                fontWeight = FontWeight.Black,
                                color = KitchenInk
                            )
                            val unitMeta = if (mode.usesSealedOpened && currentItem.packSize > 1.0) {
                                "1 ${currentItem.containerLabel.trim().removeSuffix("s").ifBlank { "pack" }} = ${KitchenInventoryCalculator.formatHumanUnitQty(currentItem.packSize, currentItem.unitLabel)}"
                            } else {
                                "Unit: ${currentItem.unitLabel}"
                            }
                            Text(
                                text = "${KitchenSection.fromId(currentItem.sectionId).title} • $unitMeta",
                                fontSize = 12.sp,
                                color = KitchenMuted
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    // Opening Reference OR Closing Dual-Check Banner (Available vs POS + Self/Sample vs Physical Diff)
                    if (shiftType == KitchenShiftType.OPENING) {
                        val refText = if (prevClosingEntry != null && previousClosingShift != null) {
                            "Last Closing (${previousClosingShift.dateKey}): ${KitchenInventoryCalculator.formatSealedAndOpenedBreakdown(currentItem, prevClosingEntry.totalUsableQty)}"
                        } else {
                            "Min Required Stock: ${KitchenInventoryCalculator.formatHumanUnitQty(currentItem.minStockThreshold, currentItem.unitLabel)}"
                        }
                        Surface(
                            color = if (liveStatus != KitchenStockStatus.GREEN) Color(0xFFFFF7ED) else Color(0xFFF0F9FF),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(10.dp)
                            ) {
                                if (liveStatus != KitchenStockStatus.GREEN) {
                                    Icon(Icons.Default.Warning, contentDescription = null, tint = statusColor, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                }
                                Text(
                                    text = refText,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (liveStatus != KitchenStockStatus.GREEN) statusColor else KitchenSky
                                )
                            }
                        }
                    } else {
                        val availVal = currentVarianceRow?.availableQty
                            ?: todayOpeningEntry?.totalUsableQty
                            ?: prevClosingEntry?.totalUsableQty
                        val posUsed = currentVarianceRow?.posExpectedUsed ?: 0.0
                        val internalUsed = currentVarianceRow?.internalUsedQty ?: 0.0
                        val algoVal = currentVarianceRow?.algoRemainingQty ?: availVal
                        val liveDiff = algoVal?.let { KitchenInventoryCalculator.roundTo2Decimals(calculatedTotal - it) }
                        val diffSev = KitchenInventoryCalculator.computeDiffSeverity(currentItem, liveDiff, availVal)
                        val diffChipColor = when (diffSev) {
                            "HIGH" -> KitchenRed
                            "WARNING" -> KitchenOrange
                            "OK" -> KitchenGreen
                            else -> Color(0xFF5B21B6)
                        }
                        Surface(
                            color = Color(0xFFF5F3FF),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = "Carry+IN: ${availVal?.let { KitchenInventoryCalculator.formatSealedAndOpenedBreakdown(currentItem, it) } ?: "—"}",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = Color(0xFF5B21B6)
                                )
                                Text(
                                    text = "POS: −${KitchenInventoryCalculator.formatHumanUnitQty(posUsed, currentItem.unitLabel)}  •  Self/Sample: −${KitchenInventoryCalculator.formatHumanUnitQty(internalUsed, currentItem.unitLabel)}  •  Expected: ${algoVal?.let { KitchenInventoryCalculator.formatSealedAndOpenedBreakdown(currentItem, it) } ?: "—"}",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = KitchenSky
                                )
                                if (liveDiff != null) {
                                    val diffText = if (abs(liveDiff) < 0.01) {
                                        "Double-Check Diff: Exact ✓"
                                    } else {
                                        "Double-Check Diff: ${if (liveDiff > 0) "+" else "−"}${KitchenInventoryCalculator.formatHumanUnitQty(abs(liveDiff), currentItem.unitLabel)}"
                                    }
                                    Text(
                                        text = diffText,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = diffChipColor
                                    )
                                }
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    // Closing Quick-Subtract ("Used Today" from Stock IN baseline)
                    if (shiftType == KitchenShiftType.CLOSING) {
                        val baselineQty = currentVarianceRow?.availableQty
                            ?: todayOpeningEntry?.totalUsableQty
                            ?: prevClosingEntry?.totalUsableQty
                            ?: 0.0
                        if (baselineQty > 0.0) {
                            var usedTodayText by remember(currentItem.id, existingEntry?.checkedAt) {
                                mutableStateOf("")
                            }
                            fun applyRemainingFromQty(remainingQty: Double) {
                                val dec = KitchenInventoryCalculator.decomposeUsableToSealedOpened(
                                    currentItem,
                                    remainingQty.coerceAtLeast(0.0)
                                )
                                sealedQty = dec.first
                                openedQty = dec.second
                                val r = dec.third
                                if (mode == KitchenCountingMode.SEALED_AND_PERCENTAGE) {
                                    selectedPct = r
                                } else {
                                    openedRemainingText = if (r == 0.0) "" else if (r % 1.0 == 0.0) r.toLong().toString() else r.toString()
                                }
                            }
                            Surface(
                                color = Color(0xFFFFF7ED),
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, KitchenOrange.copy(alpha = 0.35f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(10.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text(
                                        text = "Quick Minus from Stock IN (${KitchenInventoryCalculator.formatSealedAndOpenedBreakdown(currentItem, baselineQty)})",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = KitchenOrange
                                    )
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        OutlinedTextField(
                                            value = usedTodayText,
                                            onValueChange = { raw ->
                                                val clean = raw.filter { ch -> ch.isDigit() || ch == '.' }
                                                usedTodayText = clean
                                                val uVal = clean.toDoubleOrNull() ?: 0.0
                                                val deductAmount = if (mode.usesSealedOpened && currentItem.packSize > 1.0) {
                                                    uVal * currentItem.packSize
                                                } else {
                                                    uVal
                                                }
                                                applyRemainingFromQty(baselineQty - deductAmount)
                                            },
                                            label = {
                                                Text(
                                                    if (mode.usesSealedOpened && currentItem.packSize > 1.0)
                                                        "Used (${currentItem.containerLabel.ifBlank { "packs" }})"
                                                    else
                                                        "Used (${currentItem.unitLabel})"
                                                )
                                            },
                                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                            singleLine = true,
                                            modifier = Modifier.weight(1f)
                                        )
                                        if (mode.usesSealedOpened) {
                                            listOf(1, 5, 10).forEach { n ->
                                                Surface(
                                                    color = Color.White,
                                                    shape = RoundedCornerShape(8.dp),
                                                    border = BorderStroke(1.dp, KitchenOrange.copy(alpha = 0.5f)),
                                                    modifier = Modifier.clickable {
                                                        val curUsed = usedTodayText.toDoubleOrNull() ?: 0.0
                                                        val nextUsed = curUsed + n
                                                        usedTodayText = if (nextUsed % 1.0 == 0.0) nextUsed.toLong().toString() else nextUsed.toString()
                                                        val deductAmt = if (currentItem.packSize > 1.0) nextUsed * currentItem.packSize else nextUsed
                                                        applyRemainingFromQty(baselineQty - deductAmt)
                                                    }
                                                ) {
                                                    Text(
                                                        text = "−$n",
                                                        fontSize = 12.sp,
                                                        fontWeight = FontWeight.Black,
                                                        color = KitchenOrange,
                                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 10.dp)
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                        }
                    }

                    HorizontalDivider(color = KitchenBorder)
                    Spacer(modifier = Modifier.height(14.dp))

                    // CONDITIONAL COUNTING CONTROLS (Sealed Pack -> Opened Unit)
                    if (mode.usesSealedOpened) {
                        val containerName = currentItem.containerLabel.ifBlank { "packets" }
                        LargeTouchStepperRow(
                            label = "Sealed $containerName",
                            value = sealedQty,
                            onChange = { sealedQty = it.coerceAtLeast(0) }
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        LargeTouchStepperRow(
                            label = "Opened $containerName",
                            value = openedQty,
                            onChange = { nextOpened ->
                                openedQty = nextOpened.coerceAtLeast(0)
                                if (openedQty == 0) {
                                    selectedPct = 0.0
                                    openedRemainingText = ""
                                }
                            }
                        )
                        Spacer(modifier = Modifier.height(14.dp))

                        if (mode == KitchenCountingMode.SEALED_AND_PERCENTAGE) {
                            Text(
                                text = "Remaining in Opened Container (%)",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = KitchenInk
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                listOf(25.0, 50.0, 75.0, 100.0).forEach { pct ->
                                    val selected = selectedPct == pct && openedQty > 0
                                    Surface(
                                        color = if (selected) KitchenInk else Color(0xFFF1F5F9),
                                        shape = RoundedCornerShape(12.dp),
                                        border = BorderStroke(1.5.dp, if (selected) KitchenInk else KitchenBorder),
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(48.dp)
                                            .clickable {
                                                if (openedQty == 0) openedQty = 1
                                                selectedPct = pct
                                            }
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Text(
                                                text = "${pct.toInt()}%",
                                                fontSize = 15.sp,
                                                fontWeight = FontWeight.Black,
                                                color = if (selected) Color.White else KitchenInk
                                            )
                                        }
                                    }
                                }
                            }
                            Spacer(modifier = Modifier.height(6.dp))
                            TextButton(
                                onClick = { selectedPct = 0.0 },
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)
                            ) {
                                Text("Clear opened % (0%)", fontSize = 12.sp, color = KitchenMuted)
                            }
                        } else {
                            val unitPrompt = when (mode) {
                                KitchenCountingMode.SEALED_AND_GRAMS -> "Remaining in Opened Container (grams)"
                                KitchenCountingMode.SEALED_AND_ML -> "Remaining in Opened Container (ml)"
                                else -> "Remaining in Opened Pack (${currentItem.unitLabel})"
                            }
                            OutlinedTextField(
                                value = openedRemainingText,
                                onValueChange = { raw ->
                                    openedRemainingText = raw.filter { it.isDigit() || it == '.' }
                                    val parsed = openedRemainingText.toDoubleOrNull() ?: 0.0
                                    if (parsed > 0.0 && openedQty == 0) openedQty = 1
                                },
                                label = { Text(unitPrompt) },
                                placeholder = { Text("0 ${currentItem.unitLabel}") },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            val quickValues = when (mode) {
                                KitchenCountingMode.SEALED_AND_GRAMS -> listOf(100, 250, 500, 750)
                                KitchenCountingMode.SEALED_AND_ML -> listOf(100, 250, 500, 750)
                                else -> listOf(5, 10, 25, 50)
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                quickValues.forEach { qv ->
                                    Surface(
                                        color = Color(0xFFF1F5F9),
                                        shape = RoundedCornerShape(10.dp),
                                        border = BorderStroke(1.dp, KitchenBorder),
                                        modifier = Modifier
                                            .weight(1f)
                                            .clickable {
                                                if (openedQty == 0) openedQty = 1
                                                openedRemainingText = qv.toString()
                                            }
                                    ) {
                                        Box(
                                            contentAlignment = Alignment.Center,
                                            modifier = Modifier.padding(vertical = 10.dp)
                                        ) {
                                            Text(
                                                text = "$qv ${currentItem.unitLabel}",
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = KitchenInk
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        // Direct Single-Field Items (Paneer, Vegetables, Cups, Straws, Spoons, Ice, etc.)
                        val fieldTitle = when (mode) {
                            KitchenCountingMode.DIRECT_GRAMS -> "Total Remaining Grams (g)"
                            KitchenCountingMode.DIRECT_ML -> "Total Remaining Volume (ml)"
                            else -> "Total Pieces (${currentItem.unitLabel})"
                        }
                        OutlinedTextField(
                            value = openedRemainingText,
                            onValueChange = { raw ->
                                openedRemainingText = raw.filter { it.isDigit() || it == '.' }
                            },
                            label = { Text(fieldTitle) },
                            placeholder = { Text("0 ${currentItem.unitLabel}") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        val quickDeltas = when (mode) {
                            KitchenCountingMode.DIRECT_GRAMS -> listOf(100, 250, 500, 1000)
                            KitchenCountingMode.DIRECT_ML -> listOf(100, 250, 500, 1000)
                            else -> listOf(5, 10, 25, 50)
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            quickDeltas.forEach { delta ->
                                Surface(
                                    color = Color(0xFFF1F5F9),
                                    shape = RoundedCornerShape(10.dp),
                                    border = BorderStroke(1.dp, KitchenBorder),
                                    modifier = Modifier
                                        .weight(1f)
                                        .clickable {
                                            val cur = openedRemainingText.toDoubleOrNull() ?: 0.0
                                            val updated = cur + delta
                                            openedRemainingText = if (updated % 1.0 == 0.0) updated.toLong().toString() else updated.toString()
                                        }
                                ) {
                                    Box(
                                        contentAlignment = Alignment.Center,
                                        modifier = Modifier.padding(vertical = 11.dp)
                                    ) {
                                        Text(
                                            text = "+$delta",
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.ExtraBold,
                                            color = KitchenInk
                                        )
                                    }
                                }
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(16.dp))

                    // Auto-calculated Total Usable Quantity Banner
                    Surface(
                        color = statusColor.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, statusColor),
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
                                text = "Total Usable Stock",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = KitchenInk
                            )
                            Text(
                                text = KitchenInventoryCalculator.formatQty(calculatedTotal, currentItem.unitLabel),
                                fontSize = 18.sp,
                                fontWeight = FontWeight.Black,
                                color = statusColor
                            )
                        }
                    }

                    // Wastage / Damaged Stock row (Closing Shift Only)
                    if (shiftType == KitchenShiftType.CLOSING) {
                        Spacer(modifier = Modifier.height(14.dp))
                        Text(
                            text = "Wastage / Damaged Stock (optional)",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = KitchenInk
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedTextField(
                                value = wastageText,
                                onValueChange = { raw -> wastageText = raw.filter { it.isDigit() || it == '.' } },
                                label = { Text("Qty (${currentItem.unitLabel})") },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                singleLine = true,
                                modifier = Modifier.weight(0.42f)
                            )
                            OutlinedTextField(
                                value = wastageReason,
                                onValueChange = { wastageReason = it },
                                label = { Text("Reason") },
                                placeholder = { Text("Spill / Expired") },
                                singleLine = true,
                                modifier = Modifier.weight(0.58f)
                            )
                        }
                        Spacer(modifier = Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("Spillage", "Expired", "Damaged").forEach { reasonTag ->
                                Surface(
                                    color = if (wastageReason == reasonTag) KitchenOrange.copy(alpha = 0.16f) else Color(0xFFF1F5F9),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier.clickable { wastageReason = reasonTag }
                                ) {
                                    Text(
                                        text = reasonTag,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (wastageReason == reasonTag) KitchenOrange else KitchenMuted,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Fixed Bottom Navigation Bar inside Guided Card Workflow
        Surface(
            color = Color.White,
            shadowElevation = 6.dp
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedButton(
                    onClick = {
                        if (prevGlobalItem != null) {
                            onSelectSectionOrItem(prevGlobalItem.sectionId, prevGlobalItem.id)
                        } else {
                            onFinishReview()
                        }
                    },
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.height(50.dp)
                ) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(if (prevGlobalItem != null) "Prev" else "Sections", fontWeight = FontWeight.Bold)
                }

                Button(
                    onClick = {
                        onSaveItemAndAdvance(
                            shiftType,
                            currentItem,
                            sealedQty,
                            openedQty,
                            parsedRemaining,
                            wastageText.toDoubleOrNull() ?: 0.0,
                            wastageReason,
                            nextGlobalItem?.id,
                            nextGlobalItem?.sectionId
                        )
                    },
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = KitchenGreen),
                    modifier = Modifier
                        .weight(1f)
                        .height(50.dp)
                ) {
                    Text(
                        text = if (nextGlobalItem != null) "Save & Next" else "Save & Review Shift",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Black
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = null, modifier = Modifier.size(18.dp))
                }
            }
        }
    }
}

@Composable
private fun LargeTouchStepperRow(
    label: String,
    value: Int,
    onChange: (Int) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            fontSize = 14.sp,
            fontWeight = FontWeight.Bold,
            color = KitchenInk,
            modifier = Modifier.weight(1f)
        )
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Surface(
                color = Color(0xFFF1F5F9),
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, KitchenBorder),
                modifier = Modifier
                    .size(46.dp)
                    .clickable { onChange((value - 1).coerceAtLeast(0)) }
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Text("-", fontSize = 22.sp, fontWeight = FontWeight.Black, color = KitchenInk)
                }
            }

            Text(
                text = value.toString(),
                fontSize = 20.sp,
                fontWeight = FontWeight.Black,
                color = KitchenInk,
                modifier = Modifier.width(34.dp),
                textAlign = androidx.compose.ui.text.style.TextAlign.Center
            )

            Surface(
                color = KitchenInk,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .size(46.dp)
                    .clickable { onChange(value + 1) }
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Text("+", fontSize = 22.sp, fontWeight = FontWeight.Black, color = Color.White)
                }
            }
        }
    }
}

@Composable
private fun KitchenShiftSubmittedView(
    shiftType: KitchenShiftType,
    shift: KitchenInventoryShiftEntity?,
    entries: List<KitchenInventoryEntryEntity>,
    totalActiveItems: Int,
    onBackToDashboard: () -> Unit
) {
    val lowCount = entries.count { it.stockStatus == KitchenStockStatus.ORANGE.id }
    val outCount = entries.count { it.stockStatus == KitchenStockStatus.RED.id }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Surface(
                color = Color(0xFFF0FDF4),
                shape = RoundedCornerShape(18.dp),
                border = BorderStroke(2.dp, KitchenGreen),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(18.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        imageVector = Icons.Default.CheckCircle,
                        contentDescription = null,
                        tint = KitchenGreen,
                        modifier = Modifier.size(48.dp)
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "${shiftType.label} Submitted",
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Black,
                        color = KitchenInk
                    )
                    Text(
                        text = "Completed by ${shift?.staffName ?: "Staff"} at ${formatKitchenTime(shift?.submittedAt ?: 0L)}",
                        fontSize = 13.sp,
                        color = KitchenMuted
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Surface(
                        color = Color.White,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, KitchenGreen.copy(alpha = 0.3f))
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Icon(Icons.Default.CheckCircle, contentDescription = null, tint = KitchenGreen, modifier = Modifier.size(14.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "Saved — editable anytime if more stock is used",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = KitchenGreen
                            )
                        }
                    }
                    Spacer(modifier = Modifier.height(14.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        KitchenStatBox("Checked", "${entries.size}/$totalActiveItems", KitchenGreen, Modifier.weight(1f))
                        KitchenStatBox("Low Stock", "$lowCount", KitchenOrange, Modifier.weight(1f))
                        KitchenStatBox("Out of Stock", "$outCount", KitchenRed, Modifier.weight(1f))
                    }
                    Spacer(modifier = Modifier.height(14.dp))
                    Button(
                        onClick = onBackToDashboard,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = KitchenInk),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        Text("Back to Kitchen Dashboard", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        if (!shift?.notes.isNullOrBlank()) {
            item {
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "Shift Notes: ${shift?.notes}",
                        fontSize = 13.sp,
                        color = KitchenInk,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        items(entries.sortedBy { it.itemNameSnapshot }) { entry ->
            val st = KitchenStockStatus.fromId(entry.stockStatus)
            val color = when (st) {
                KitchenStockStatus.GREEN -> KitchenGreen
                KitchenStockStatus.ORANGE -> KitchenOrange
                KitchenStockStatus.RED -> KitchenRed
            }
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, KitchenBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(entry.itemNameSnapshot, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = KitchenInk)
                        Text(KitchenSection.fromId(entry.sectionIdSnapshot).shortTitle, fontSize = 11.sp, color = KitchenMuted)
                        if (entry.wastageQty > 0.0) {
                            Text(
                                text = "Wastage: ${KitchenInventoryCalculator.formatQty(entry.wastageQty, entry.unitLabelSnapshot)} (${entry.wastageReason.ifBlank { "Reported" }})",
                                fontSize = 11.sp,
                                color = KitchenRed
                            )
                        }
                    }
                    Surface(
                        color = color.copy(alpha = 0.14f),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text(
                            text = KitchenInventoryCalculator.formatQty(entry.totalUsableQty, entry.unitLabelSnapshot),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Black,
                            color = color,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun KitchenStockInDialog(
    activeItems: List<KitchenInventoryItemEntity>,
    v2Balances: Map<String, KitchenBalanceV2>,
    preselectedItemId: String?,
    onDismiss: () -> Unit,
    onSubmitBatch: (
        items: List<StockInBatchItemV2>,
        supplierName: String,
        idempotencyKey: String
    ) -> Unit
) {
    var search by remember { mutableStateOf("") }
    var sealedDrafts by remember {
        mutableStateOf<Map<String, Int>>(
            if (preselectedItemId != null) mapOf(preselectedItemId to 1) else emptyMap()
        )
    }
    var weightDrafts by remember { mutableStateOf(mapOf<String, String>()) }
    var unitDrafts by remember { mutableStateOf(mapOf<String, String>()) }
    var supplierText by remember { mutableStateOf("") }
    var idemKey by remember { mutableStateOf("si_batch_${System.currentTimeMillis()}") }

    val orderedItems = remember(activeItems, preselectedItemId, search) {
        val base = if (search.isBlank()) activeItems
        else activeItems.filter { it.name.contains(search, ignoreCase = true) }
        if (preselectedItemId.isNullOrBlank()) base
        else base.sortedBy { if (it.id == preselectedItemId) 0 else 1 }
    }

    val batchItems = remember(activeItems, sealedDrafts, weightDrafts, unitDrafts) {
        activeItems.mapNotNull { item ->
            val tType = KitchenInventoryLedger.getTrackingType(item.countingMode)
            if (tType == KitchenTrackingType.PACKET) {
                val qty = sealedDrafts[item.id] ?: 0
                if (qty > 0) StockInBatchItemV2(item = item, sealedReceived = qty) else null
            } else {
                val raw = weightDrafts[item.id].orEmpty().toDoubleOrNull() ?: 0.0
                if (raw > 0.0) {
                    StockInBatchItemV2(
                        item = item,
                        weightReceived = raw,
                        inputUnit = unitDrafts[item.id] ?: item.unitLabel
                    )
                } else null
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text("Stock In (POS SKU Grid)", fontWeight = FontWeight.Black, fontSize = 16.sp)
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 470.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    label = { Text("Search SKU (Milk, French Fries, Matcha...)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = supplierText,
                    onValueChange = { supplierText = it },
                    label = { Text("Supplier / Note (Optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                LazyColumn(
                    modifier = Modifier.weight(1f, fill = false),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(orderedItems, key = { it.id }) { item ->
                        val tType = KitchenInventoryLedger.getTrackingType(item.countingMode)
                        val curBal = v2Balances[item.id] ?: KitchenInventoryLedger.createEmptyBalance(item)
                        val sealedAdd = sealedDrafts[item.id] ?: 0
                        val weightAddStr = weightDrafts[item.id].orEmpty()
                        val weightUnit = unitDrafts[item.id] ?: item.unitLabel
                        val weightAddVal = weightAddStr.toDoubleOrNull() ?: 0.0
                        val selected = if (tType == KitchenTrackingType.PACKET) sealedAdd > 0 else weightAddVal > 0.0

                        Surface(
                            color = if (selected) Color(0xFFF0FDF4) else Color.White,
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(
                                1.dp,
                                if (selected) KitchenGreen else KitchenBorder
                            ),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "${item.iconEmoji} ${item.name}",
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = KitchenInk
                                        )
                                        Text(
                                            text = "Current: ${KitchenInventoryLedger.formatBalanceSummary(curBal)}",
                                            fontSize = 11.sp,
                                            color = KitchenMuted
                                        )
                                    }
                                    Surface(
                                        color = Color(0xFFF1F5F9),
                                        shape = RoundedCornerShape(6.dp)
                                    ) {
                                        Text(
                                            text = tType.label,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = KitchenMuted,
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                        )
                                    }
                                }

                                if (tType == KitchenTrackingType.PACKET) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedButton(
                                            onClick = {
                                                idemKey = "si_batch_${System.currentTimeMillis()}"
                                                sealedDrafts = sealedDrafts + (item.id to (sealedAdd - 1).coerceAtLeast(0))
                                            },
                                            enabled = sealedAdd > 0,
                                            shape = RoundedCornerShape(12.dp),
                                            contentPadding = PaddingValues(0.dp),
                                            modifier = Modifier.size(46.dp)
                                        ) {
                                            Text(
                                                text = "−",
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Black,
                                                color = if (sealedAdd > 0) KitchenInk else KitchenMuted
                                            )
                                        }
                                        OutlinedTextField(
                                            value = if (sealedAdd > 0) sealedAdd.toString() else "",
                                            onValueChange = { raw ->
                                                idemKey = "si_batch_${System.currentTimeMillis()}"
                                                val clean = raw.filter { ch -> ch.isDigit() }
                                                val num = clean.toIntOrNull() ?: 0
                                                sealedDrafts = sealedDrafts + (item.id to num)
                                            },
                                            placeholder = { Text("0") },
                                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                            singleLine = true,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Button(
                                            onClick = {
                                                idemKey = "si_batch_${System.currentTimeMillis()}"
                                                sealedDrafts = sealedDrafts + (item.id to (sealedAdd + 1))
                                            },
                                            colors = ButtonDefaults.buttonColors(containerColor = KitchenGreen),
                                            shape = RoundedCornerShape(12.dp),
                                            contentPadding = PaddingValues(0.dp),
                                            modifier = Modifier.size(46.dp)
                                        ) {
                                            Text(
                                                text = "+",
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Black,
                                                color = Color.White
                                            )
                                        }
                                    }
                                    if (sealedAdd > 0) {
                                        Text(
                                            text = "New: ${curBal.sealedQty + sealedAdd} sealed" +
                                                if (curBal.unsealedQty == 1) " + 1 unsealed" else "",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = KitchenGreen
                                        )
                                    }
                                } else {
                                    val unitChoices = when (item.unitLabel.trim().lowercase()) {
                                        "g", "gm", "grams" -> listOf("g", "kg")
                                        "ml" -> listOf("ml", "L")
                                        else -> listOf(item.unitLabel.ifBlank { "pcs" })
                                    }
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        OutlinedTextField(
                                            value = weightAddStr,
                                            onValueChange = { raw ->
                                                idemKey = "si_batch_${System.currentTimeMillis()}"
                                                val clean = raw.filter { ch -> ch.isDigit() || ch == '.' }
                                                weightDrafts = weightDrafts + (item.id to clean)
                                            },
                                            label = { Text("+ Weight ($weightUnit)") },
                                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                            singleLine = true,
                                            modifier = Modifier.weight(1f)
                                        )
                                        unitChoices.forEach { uOpt ->
                                            val active = uOpt.equals(weightUnit, ignoreCase = true)
                                            OutlinedButton(
                                                onClick = { unitDrafts = unitDrafts + (item.id to uOpt) },
                                                border = BorderStroke(1.dp, if (active) KitchenGreen else KitchenBorder)
                                            ) {
                                                Text(
                                                    uOpt,
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = if (active) KitchenGreen else KitchenInk
                                                )
                                            }
                                        }
                                    }
                                    if (weightAddVal > 0.0) {
                                        val normAdd = KitchenInventoryLedger.normalizeReceivedWeight(
                                            weightAddVal,
                                            weightUnit,
                                            item.unitLabel
                                        )
                                        Text(
                                            text = "New: ${curBal.weightQty + normAdd} ${item.unitLabel}",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = KitchenGreen
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSubmitBatch(batchItems, supplierText.trim(), idemKey) },
                enabled = batchItems.isNotEmpty(),
                colors = ButtonDefaults.buttonColors(containerColor = KitchenGreen)
            ) {
                Text("SUBMIT STOCK IN (${batchItems.size})", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}

@Composable
private fun KitchenInternalUsageDialog(
    activeItems: List<KitchenInventoryItemEntity>,
    menuItems: List<MenuItemEntity>,
    onDismiss: () -> Unit,
    onSubmit: (
        category: String,
        sourceType: String,
        menuItem: MenuItemEntity?,
        menuQty: Double,
        kitchenItem: KitchenInventoryItemEntity?,
        rawQty: Double,
        note: String
    ) -> Unit
) {
    val availableMenu = remember(menuItems) { menuItems.filter { it.isAvailable } }
    var category by remember { mutableStateOf("STAFF") }
    var sourceType by remember {
        mutableStateOf(if (availableMenu.isNotEmpty()) "MENU_ITEM" else "INGREDIENT")
    }
    var search by remember { mutableStateOf("") }
    var selectedMenuId by remember(availableMenu) { mutableIntStateOf(availableMenu.firstOrNull()?.id ?: 0) }
    var menuQty by remember { mutableIntStateOf(1) }
    var selectedKitchenId by remember(activeItems) { mutableStateOf(activeItems.firstOrNull()?.id.orEmpty()) }
    var rawQtyText by remember { mutableStateOf("100") }
    var noteText by remember { mutableStateOf("") }

    val filteredMenu = remember(availableMenu, search) {
        if (search.isBlank()) availableMenu
        else availableMenu.filter { it.name.contains(search, ignoreCase = true) }
    }
    val filteredKitchen = remember(activeItems, search) {
        if (search.isBlank()) activeItems
        else activeItems.filter { it.name.contains(search, ignoreCase = true) }
    }
    val selMenu = availableMenu.firstOrNull { it.id == selectedMenuId } ?: filteredMenu.firstOrNull()
    val selKitchen = activeItems.firstOrNull { it.id == selectedKitchenId } ?: filteredKitchen.firstOrNull()
    val rawVal = rawQtyText.toDoubleOrNull() ?: 0.0
    val canSubmit = if (sourceType == "MENU_ITEM") selMenu != null && menuQty > 0 else selKitchen != null && rawVal > 0.0

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text("Log Self / Testing / Sample", fontWeight = FontWeight.Black, fontSize = 16.sp)
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(430.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text("Category", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = KitchenMuted)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(
                        listOf(
                            "STAFF" to "Self / Staff",
                            "TESTING" to "Testing / Dial-in",
                            "SAMPLE" to "Sample",
                            "WASTAGE" to "Wastage"
                        )
                    ) { (id, label) ->
                        val sel = category == id
                        Surface(
                            color = if (sel) KitchenOrange else Color(0xFFF1F5F9),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.clickable { category = id }
                        ) {
                            Text(
                                text = label,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (sel) Color.White else KitchenInk,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    listOf("MENU_ITEM" to "By Menu Drink", "INGREDIENT" to "By Ingredient").forEach { (id, label) ->
                        val sel = sourceType == id
                        Surface(
                            color = if (sel) KitchenInk else Color(0xFFF1F5F9),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier
                                .weight(1f)
                                .clickable { sourceType = id }
                        ) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier.padding(vertical = 8.dp)
                            ) {
                                Text(
                                    text = label,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (sel) Color.White else KitchenInk
                                )
                            }
                        }
                    }
                }

                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    label = { Text(if (sourceType == "MENU_ITEM") "Search drink / food" else "Search raw ingredient") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (sourceType == "MENU_ITEM") {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(filteredMenu.take(25)) { m ->
                            val sel = m.id == selMenu?.id
                            Surface(
                                color = if (sel) KitchenOrange else Color(0xFFF1F5F9),
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.clickable { selectedMenuId = m.id }
                            ) {
                                Text(
                                    text = m.name,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (sel) Color.White else KitchenInk,
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                    LargeTouchStepperRow(
                        label = "Quantity (cups / servings)",
                        value = menuQty,
                        onChange = { menuQty = it.coerceAtLeast(1) }
                    )
                    Surface(
                        color = Color(0xFFFFF7ED),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "Recipe ingredients (milk, beans, syrup, etc.) are auto-deducted for ${selMenu?.name ?: "selected item"}.",
                            fontSize = 11.sp,
                            color = KitchenOrange,
                            modifier = Modifier.padding(8.dp)
                        )
                    }
                } else {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(filteredKitchen.take(25)) { item ->
                            val sel = item.id == selKitchen?.id
                            Surface(
                                color = if (sel) KitchenOrange else Color(0xFFF1F5F9),
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.clickable { selectedKitchenId = item.id }
                            ) {
                                Text(
                                    text = "${item.iconEmoji} ${item.name}",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (sel) Color.White else KitchenInk,
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                    OutlinedTextField(
                        value = rawQtyText,
                        onValueChange = { raw -> rawQtyText = raw.filter { ch -> ch.isDigit() || ch == '.' } },
                        label = { Text("Quantity Used (${selKitchen?.unitLabel ?: "unit"})") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                OutlinedTextField(
                    value = noteText,
                    onValueChange = { noteText = it },
                    label = { Text("Note (optional, e.g. Dial-in / Staff latte)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSubmit(
                        category,
                        sourceType,
                        if (sourceType == "MENU_ITEM") selMenu else null,
                        menuQty.toDouble(),
                        if (sourceType == "INGREDIENT") selKitchen else null,
                        rawVal,
                        noteText.trim()
                    )
                },
                enabled = canSubmit,
                colors = ButtonDefaults.buttonColors(containerColor = KitchenOrange)
            ) {
                Text("Log Consumption", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}

internal fun formatKitchenTime(ms: Long): String {
    if (ms <= 0L) return "--:--"
    return try {
        SimpleDateFormat("hh:mm a", Locale.US).format(Date(ms))
    } catch (_: Exception) {
        "--:--"
    }
}

@Composable
private fun KitchenDailyClosingV2Dialog(
    activeItems: List<KitchenInventoryItemEntity>,
    v2Balances: Map<String, KitchenBalanceV2>,
    varianceRows: List<KitchenVarianceRow>,
    v2Closings: List<KitchenClosingRecordV2>,
    onDismiss: () -> Unit,
    onSubmit: (
        submissions: List<DailyClosingV2Submission>,
        status: KitchenClosingStatus,
        idempotencyKey: String
    ) -> Unit
) {
    var search by remember { mutableStateOf("") }
    var touchedSkus by remember { mutableStateOf(setOf<String>()) }
    var sealedInputs by remember { mutableStateOf(mapOf<String, String>()) }
    var unsealedInputs by remember {
        mutableStateOf(
            activeItems.associate { item ->
                item.id to ((v2Balances[item.id]?.unsealedQty ?: 0) == 1)
            }
        )
    }
    var weightInputs by remember { mutableStateOf(mapOf<String, String>()) }
    var idemKey by remember { mutableStateOf("dc_and_${System.currentTimeMillis()}") }

    val closingBySku = remember(v2Closings) { v2Closings.associateBy { it.skuId } }

    val filtered = remember(activeItems, search) {
        if (search.isBlank()) activeItems
        else activeItems.filter { it.name.contains(search, ignoreCase = true) }
    }

    val validationErrors = remember(activeItems, v2Balances, closingBySku, touchedSkus, sealedInputs, unsealedInputs, weightInputs) {
        val errs = mutableMapOf<String, String>()
        activeItems.forEach { item ->
            if (item.id !in touchedSkus) return@forEach
            val tType = KitchenInventoryLedger.getTrackingType(item.countingMode)
            val bal = v2Balances[item.id] ?: KitchenInventoryLedger.createEmptyBalance(item)
            val rec = closingBySku[item.id]
            if (tType == KitchenTrackingType.PACKET) {
                val raw = sealedInputs[item.id].orEmpty().trim()
                val hasUn = unsealedInputs[item.id] ?: (bal.unsealedQty == 1)
                val sVal = if (raw.isEmpty()) bal.sealedQty else raw.toIntOrNull()
                val maxPacketsAllowed = if (rec?.status == KitchenClosingStatus.FINAL) {
                    maxOf(rec.availableSealed + rec.availableUnsealed, bal.totalPackets)
                } else {
                    bal.totalPackets
                }
                if (sVal == null || sVal < 0) {
                    errs[item.id] = "Sealed count must be 0 or more."
                } else if (v2Balances.containsKey(item.id) && sVal + (if (hasUn) 1 else 0) > maxPacketsAllowed) {
                    errs[item.id] = "Exceeds available ($maxPacketsAllowed pkts)."
                }
            } else {
                val raw = weightInputs[item.id].orEmpty().trim()
                if (raw.isNotEmpty()) {
                    val wVal = raw.toDoubleOrNull()
                    val maxWeightAllowed = if (rec?.status == KitchenClosingStatus.FINAL) {
                        maxOf(rec.availableWeight, bal.weightQty)
                    } else {
                        bal.weightQty
                    }
                    if (wVal == null || wVal < 0.0) {
                        errs[item.id] = "Remaining weight cannot be negative."
                    } else if (v2Balances.containsKey(item.id) && wVal > maxWeightAllowed + 0.001) {
                        errs[item.id] = "Exceeds available ($maxWeightAllowed ${item.unitLabel})."
                    }
                }
            }
        }
        errs
    }

    val preparedSubmissions = remember(activeItems, v2Balances, touchedSkus, sealedInputs, unsealedInputs, weightInputs) {
        activeItems.mapNotNull { item ->
            if (item.id !in touchedSkus) return@mapNotNull null
            val tType = KitchenInventoryLedger.getTrackingType(item.countingMode)
            val bal = v2Balances[item.id] ?: KitchenInventoryLedger.createEmptyBalance(item)
            if (tType == KitchenTrackingType.PACKET) {
                val raw = sealedInputs[item.id].orEmpty().trim()
                val hasUn = unsealedInputs[item.id] ?: (bal.unsealedQty == 1)
                val sVal = if (raw.isEmpty()) bal.sealedQty else (raw.toIntOrNull() ?: return@mapNotNull null)
                DailyClosingV2Submission(item = item, closingSealed = sVal, hasUnsealed = hasUn)
            } else {
                val raw = weightInputs[item.id].orEmpty().trim()
                if (raw.isEmpty()) return@mapNotNull null
                val wVal = raw.toDoubleOrNull() ?: return@mapNotNull null
                DailyClosingV2Submission(item = item, closingWeight = wVal)
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Daily Closing Count", fontWeight = FontWeight.Black, fontSize = 16.sp) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 460.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    label = { Text("Filter SKUs") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                filtered.forEach { item ->
                    val tType = KitchenInventoryLedger.getTrackingType(item.countingMode)
                    val bal = v2Balances[item.id]
                    val rec = closingBySku[item.id]
                    val isFinal = rec?.status == KitchenClosingStatus.FINAL
                    val err = validationErrors[item.id]
                    Surface(
                        color = if (err != null) Color(0xFFFEF2F2) else Color.White,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, if (err != null) KitchenRed else KitchenBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("${item.iconEmoji} ${item.name}", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = KitchenInk)
                            if (bal != null) {
                                Text(
                                    text = "Current Balance: ${KitchenInventoryLedger.formatBalanceSummary(bal)}",
                                    fontSize = 11.sp,
                                    color = KitchenMuted
                                )
                            }
                            if (rec != null && isFinal) {
                                Text(
                                    text = if (tType == KitchenTrackingType.PACKET) {
                                        "Saved today (${rec.closingSealed} sealed + ${rec.closingUnsealed} unsealed) • Used: ${rec.consumption.toInt()} pkts • Adjust below anytime"
                                    } else {
                                        "Saved today (${rec.closingWeight} ${item.unitLabel}) • Used: ${rec.consumption} ${item.unitLabel} • Adjust below anytime"
                                    },
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = KitchenGreen
                                )
                            }
                            if (tType == KitchenTrackingType.PACKET) {
                                val currentSealedAvail = bal?.sealedQty ?: 0
                                val maxPacketsAllowed = if (rec != null && isFinal) {
                                    maxOf(rec.availableSealed + rec.availableUnsealed, bal?.totalPackets ?: currentSealedAvail)
                                } else {
                                    bal?.totalPackets ?: currentSealedAvail
                                }
                                val unsealedOn = unsealedInputs[item.id] ?: ((bal?.unsealedQty ?: 0) == 1)
                                val isTouched = item.id in touchedSkus
                                val displaySealed = if (isTouched) {
                                    sealedInputs[item.id].orEmpty()
                                } else {
                                    currentSealedAvail.toString()
                                }
                                val curSealedNum = (if (isTouched) sealedInputs[item.id]?.toIntOrNull() else currentSealedAvail) ?: currentSealedAvail
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedButton(
                                        onClick = {
                                            idemKey = "dc_and_${System.currentTimeMillis()}"
                                            touchedSkus = touchedSkus + item.id
                                            val curVal = sealedInputs[item.id]?.toIntOrNull() ?: currentSealedAvail
                                            val nextVal = (curVal - 1).coerceAtLeast(0)
                                            sealedInputs = sealedInputs + (item.id to nextVal.toString())
                                        },
                                        enabled = curSealedNum > 0,
                                        shape = RoundedCornerShape(12.dp),
                                        contentPadding = PaddingValues(0.dp),
                                        modifier = Modifier.size(46.dp)
                                    ) {
                                        Text(
                                            text = "−",
                                            fontSize = 20.sp,
                                            fontWeight = FontWeight.Black,
                                            color = if (curSealedNum > 0) KitchenInk else KitchenMuted
                                        )
                                    }
                                    OutlinedTextField(
                                        value = displaySealed,
                                        onValueChange = { raw ->
                                            idemKey = "dc_and_${System.currentTimeMillis()}"
                                            val clean = raw.filter { it.isDigit() }
                                            touchedSkus = touchedSkus + item.id
                                            sealedInputs = sealedInputs + (item.id to clean)
                                        },
                                        label = { Text("Sealed ($currentSealedAvail)") },
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                        singleLine = true,
                                        modifier = Modifier.weight(1f)
                                    )
                                    OutlinedButton(
                                        onClick = {
                                            idemKey = "dc_and_${System.currentTimeMillis()}"
                                            touchedSkus = touchedSkus + item.id
                                            val curVal = sealedInputs[item.id]?.toIntOrNull() ?: currentSealedAvail
                                            val nextVal = (curVal + 1).coerceAtMost(maxPacketsAllowed)
                                            sealedInputs = sealedInputs + (item.id to nextVal.toString())
                                        },
                                        enabled = curSealedNum < maxPacketsAllowed,
                                        shape = RoundedCornerShape(12.dp),
                                        contentPadding = PaddingValues(0.dp),
                                        modifier = Modifier.size(46.dp)
                                    ) {
                                        Text(
                                            text = "+",
                                            fontSize = 20.sp,
                                            fontWeight = FontWeight.Black,
                                            color = if (curSealedNum < maxPacketsAllowed) KitchenInk else KitchenMuted
                                        )
                                    }
                                }
                                OutlinedButton(
                                    onClick = {
                                        idemKey = "dc_and_${System.currentTimeMillis()}"
                                        touchedSkus = touchedSkus + item.id
                                        unsealedInputs = unsealedInputs + (item.id to !unsealedOn)
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(if (unsealedOn) "Unsealed Open: YES (1)" else "Unsealed Open: NO (0)", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                                val enteredSealed = if (isTouched) (sealedInputs[item.id]?.toIntOrNull() ?: currentSealedAvail) else currentSealedAvail
                                val liveUsed = maxPacketsAllowed - (enteredSealed + (if (unsealedOn) 1 else 0))
                                if (isTouched && err == null && (liveUsed > 0 || isFinal)) {
                                    Text(
                                        text = if (isFinal) {
                                            "Updated Total Used: $liveUsed pkts • New Balance: $enteredSealed sealed + ${if (unsealedOn) 1 else 0} unsealed"
                                        } else {
                                            "Used: −$liveUsed pkts (Carry forward: $enteredSealed sealed + ${if (unsealedOn) 1 else 0} unsealed)"
                                        },
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = KitchenOrange
                                    )
                                }
                            } else {
                                val currentWeightAvail = bal?.weightQty ?: 0.0
                                val maxWeightAllowed = if (rec != null && isFinal) {
                                    maxOf(rec.availableWeight, currentWeightAvail)
                                } else {
                                    currentWeightAvail
                                }
                                val isTouched = item.id in touchedSkus
                                val defaultWeightStr = if (currentWeightAvail == currentWeightAvail.toLong().toDouble()) {
                                    currentWeightAvail.toLong().toString()
                                } else {
                                    currentWeightAvail.toString()
                                }
                                val displayWeight = if (isTouched) {
                                    weightInputs[item.id].orEmpty()
                                } else {
                                    defaultWeightStr
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedTextField(
                                        value = displayWeight,
                                        onValueChange = { raw ->
                                            idemKey = "dc_and_${System.currentTimeMillis()}"
                                            val clean = raw.filter { it.isDigit() || it == '.' }
                                            touchedSkus = touchedSkus + item.id
                                            weightInputs = weightInputs + (item.id to clean)
                                        },
                                        label = { Text("Remaining (${item.unitLabel})") },
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                        singleLine = true,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text(item.unitLabel, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = KitchenInk)
                                }
                                val enteredW = displayWeight.toDoubleOrNull()
                                if (isTouched && err == null && enteredW != null && (maxWeightAllowed - enteredW > 0.001 || isFinal)) {
                                    val usedW = kotlin.math.round((maxWeightAllowed - enteredW) * 100.0) / 100.0
                                    Text(
                                        text = if (isFinal) {
                                            "Updated Total Used: $usedW ${item.unitLabel} • New Balance: $enteredW ${item.unitLabel}"
                                        } else {
                                            "Used: −$usedW ${item.unitLabel} (Carry forward: $enteredW ${item.unitLabel})"
                                        },
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = KitchenOrange
                                    )
                                }
                            }
                            if (err != null) {
                                Text(err, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = KitchenRed)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = { onSubmit(preparedSubmissions, KitchenClosingStatus.DRAFT, idemKey) },
                    enabled = preparedSubmissions.isNotEmpty() && validationErrors.isEmpty()
                ) {
                    Text("Save Draft", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                Button(
                    onClick = { onSubmit(preparedSubmissions, KitchenClosingStatus.FINAL, idemKey) },
                    enabled = preparedSubmissions.isNotEmpty() && validationErrors.isEmpty(),
                    colors = ButtonDefaults.buttonColors(containerColor = KitchenSky)
                ) {
                    Text("Submit (${preparedSubmissions.size})", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Close") }
        }
    )
}
