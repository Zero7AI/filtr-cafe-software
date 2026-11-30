package com.example.ui.screens

import android.content.Intent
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.entity.KitchenInventoryEntryEntity
import com.example.data.entity.KitchenInventoryItemEntity
import com.example.data.entity.KitchenInventoryShiftEntity
import com.example.domain.kitchen.KitchenAlertRule
import com.example.domain.kitchen.KitchenAuditEntryV2
import com.example.domain.kitchen.KitchenBalanceV2
import com.example.domain.kitchen.KitchenClosingRecordV2
import com.example.domain.kitchen.KitchenCountingMode
import com.example.domain.kitchen.KitchenInventoryCalculator
import com.example.domain.kitchen.KitchenInventoryLedger
import com.example.domain.kitchen.KitchenSection
import com.example.domain.kitchen.KitchenStockInTxV2
import com.example.domain.kitchen.KitchenStockStatus
import com.example.domain.kitchen.KitchenTrackingType
import com.example.ui.KitchenInventoryDashboardSummary
import com.example.ui.KitchenStockInEvent

private enum class ManagerKitchenTab(val title: String) {
    OVERVIEW("Stock"),
    HISTORY("Ledger"),
    CONFIGURE("Configure")
}

private enum class AdminStockQuickFilter(val title: String) {
    ALL("All"),
    HAS_SEALED("Sealed Left"),
    NO_SEALED("0 Sealed"),
    LOW_OUT("Low / Out")
}

@Composable
fun KitchenInventoryManagerView(
    summary: KitchenInventoryDashboardSummary,
    allItems: List<KitchenInventoryItemEntity>,
    allShifts: List<KitchenInventoryShiftEntity>,
    allEntries: List<KitchenInventoryEntryEntity>,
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
    onOpenStockIn: (preselectItemId: String?) -> Unit = {},
    onOpenInternalUsage: () -> Unit = {},
    onDeleteInternalEntry: (String) -> Unit = {},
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
    onRecordAdminCorrectionV2: (
        item: KitchenInventoryItemEntity,
        sealedQty: Int?,
        hasUnsealed: Boolean?,
        weightQty: Double?,
        reason: String,
        idempotencyKey: String
    ) -> Unit = { _, _, _, _, _, _ -> }
) {
    var selectedTab by remember { mutableStateOf(ManagerKitchenTab.OVERVIEW) }
    var searchQuery by remember { mutableStateOf("") }
    var sectionFilter by remember { mutableStateOf("ALL") }
    var stockQuickFilter by remember { mutableStateOf(AdminStockQuickFilter.ALL) }
    var editingItem by remember { mutableStateOf<KitchenInventoryItemEntity?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }
    var inspectingShift by remember { mutableStateOf<KitchenInventoryShiftEntity?>(null) }
    var alertRuleItem by remember { mutableStateOf<KitchenInventoryItemEntity?>(null) }
    var correctingItem by remember { mutableStateOf<KitchenInventoryItemEntity?>(null) }

    Column(modifier = Modifier.fillMaxSize()) {
        // Manager Sub-Tab Row
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color.White)
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            ManagerKitchenTab.entries.forEach { tab ->
                val selected = tab == selectedTab
                val badge = if (tab == ManagerKitchenTab.HISTORY && v2StockIns.isNotEmpty()) {
                    " (${v2StockIns.size})"
                } else ""
                Surface(
                    color = if (selected) KitchenInk else Color(0xFFF1F5F9),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.clickable { selectedTab = tab }
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier.padding(vertical = 8.dp, horizontal = 12.dp)
                    ) {
                        Text(
                            text = "${tab.title}$badge",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (selected) Color.White else KitchenInk,
                            maxLines = 1
                        )
                    }
                }
            }
        }
        HorizontalDivider(color = KitchenBorder)

        when (selectedTab) {
            ManagerKitchenTab.OVERVIEW -> {
                ManagerSimpleStockContent(
                    summary = summary,
                    searchQuery = searchQuery,
                    onSearchChanged = { searchQuery = it },
                    sectionFilter = sectionFilter,
                    onSectionFilterChanged = { sectionFilter = it },
                    quickFilter = stockQuickFilter,
                    onQuickFilterChanged = { stockQuickFilter = it },
                    onOpenStockIn = onOpenStockIn,
                    v2Balances = v2Balances,
                    onOpenCorrection = { correctingItem = it }
                )
            }

            ManagerKitchenTab.HISTORY -> {
                ManagerHistoryContent(
                    allShifts = allShifts,
                    allEntries = allEntries,
                    stockInEventsToday = summary.stockInEventsToday,
                    recentStockInEvents = summary.recentStockInEvents,
                    internalEntriesToday = summary.internalEntriesToday,
                    onDeleteInternalEntry = onDeleteInternalEntry,
                    onSelectShift = { inspectingShift = it },
                    v2Closings = v2Closings,
                    v2StockIns = v2StockIns,
                    v2AuditLog = v2AuditLog
                )
            }

            ManagerKitchenTab.CONFIGURE -> {
                ManagerConfigureContent(
                    allItems = allItems,
                    sectionFilter = sectionFilter,
                    onSectionFilterChanged = { sectionFilter = it },
                    onEditItem = { editingItem = it },
                    onOpenAddItem = { showAddDialog = true }
                )
            }
        }
    }

    if (showAddDialog || editingItem != null) {
        KitchenItemConfigDialog(
            existing = editingItem,
            defaultSectionId = if (sectionFilter == "ALL") KitchenSection.OUTSIDE_FREEZER.id else sectionFilter,
            onDismiss = {
                showAddDialog = false
                editingItem = null
            },
            onSave = { name, emoji, secId, modeId, unitLabel, containerLabel, packSize, minThresh, targetLvl, isActive ->
                onSaveItemConfig(
                    editingItem?.id,
                    name,
                    emoji,
                    secId,
                    modeId,
                    unitLabel,
                    containerLabel,
                    packSize,
                    minThresh,
                    targetLvl,
                    isActive
                )
                showAddDialog = false
                editingItem = null
            }
        )
    }

    correctingItem?.let { item ->
        AdminStockCorrectionV2Dialog(
            item = item,
            currentBalance = v2Balances[item.id],
            onDismiss = { correctingItem = null },
            onConfirm = { sealedQty, hasUnsealed, weightQty, reason, idemKey ->
                onRecordAdminCorrectionV2(item, sealedQty, hasUnsealed, weightQty, reason, idemKey)
                correctingItem = null
            }
        )
    }

    inspectingShift?.let { shift ->
        val shiftEntries = allEntries.filter { it.shiftId == shift.id }
        AlertDialog(
            onDismissRequest = { inspectingShift = null },
            title = {
                Text(
                    text = "${shift.dateKey} • ${if (shift.shiftType == "OPENING") "Opening" else "Closing"}",
                    fontWeight = FontWeight.Black,
                    fontSize = 16.sp
                )
            },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(360.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = "Staff: ${shift.staffName} • Status: ${shift.status} • Submitted: ${formatKitchenTime(shift.submittedAt)}",
                        fontSize = 12.sp,
                        color = KitchenMuted
                    )
                    if (shift.notes.isNotBlank()) {
                        Text("Notes: ${shift.notes}", fontSize = 12.sp, color = KitchenInk, fontWeight = FontWeight.SemiBold)
                    }
                    HorizontalDivider(color = KitchenBorder)
                    shiftEntries.sortedBy { it.itemNameSnapshot }.forEach { e ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(e.itemNameSnapshot, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = KitchenInk)
                                if (e.wastageQty > 0.0) {
                                    Text(
                                        text = "Waste: ${KitchenInventoryCalculator.formatQty(e.wastageQty, e.unitLabelSnapshot)} ${e.wastageReason}",
                                        fontSize = 11.sp,
                                        color = KitchenRed
                                    )
                                }
                            }
                            Text(
                                text = KitchenInventoryCalculator.formatQty(e.totalUsableQty, e.unitLabelSnapshot),
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = KitchenInk
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { inspectingShift = null }) {
                    Text("Close", fontWeight = FontWeight.Bold)
                }
            }
        )
    }

    alertRuleItem?.let { targetItem ->
        KitchenAlertRuleDialog(
            item = targetItem,
            existingRule = alertRules[targetItem.id],
            onDismiss = { alertRuleItem = null },
            onSave = { minQty, minSealed, supplier, notify, tier ->
                onSaveAlertRule(targetItem.id, minQty, minSealed, supplier, notify, tier)
                alertRuleItem = null
            }
        )
    }
}

@Composable
private fun ManagerSimpleStockContent(
    summary: KitchenInventoryDashboardSummary,
    searchQuery: String,
    onSearchChanged: (String) -> Unit,
    sectionFilter: String,
    onSectionFilterChanged: (String) -> Unit,
    quickFilter: AdminStockQuickFilter,
    onQuickFilterChanged: (AdminStockQuickFilter) -> Unit,
    onOpenStockIn: (preselectItemId: String?) -> Unit = {},
    onOpenLedger: () -> Unit = {},
    v2Balances: Map<String, KitchenBalanceV2> = emptyMap(),
    onOpenCorrection: (KitchenInventoryItemEntity) -> Unit = {}
) {
    data class AdminSimpleRow(
        val row: com.example.domain.kitchen.KitchenVarianceRow,
        val usesPacks: Boolean,
        val totalQty: Double,
        val sealedCount: Int,
        val openedCount: Int,
        val openedRemaining: Double,
        val isLowOrOut: Boolean
    )

    val zoneRows = remember(summary.varianceRows, v2Balances, sectionFilter) {
        summary.varianceRows
            .filter { sectionFilter == "ALL" || it.item.sectionId == sectionFilter }
            .map { r ->
                val v2 = v2Balances[r.item.id]
                val mode = KitchenCountingMode.fromId(r.item.countingMode)
                if (v2 != null) {
                    val isPacket = v2.trackingType == KitchenTrackingType.PACKET
                    val total = if (isPacket) {
                        (v2.sealedQty + v2.unsealedQty) * (if (r.item.packSize > 0.0) r.item.packSize else 1.0)
                    } else {
                        v2.weightQty
                    }
                    AdminSimpleRow(
                        row = r,
                        usesPacks = isPacket,
                        totalQty = total,
                        sealedCount = v2.sealedQty,
                        openedCount = v2.unsealedQty,
                        openedRemaining = if (v2.unsealedQty == 1) 1.0 else 0.0,
                        isLowOrOut = KitchenInventoryLedger.isLowStock(r.item, v2)
                    )
                } else {
                    val qty = r.presentStockQty ?: r.openingQty ?: 0.0
                    val sealed: Int
                    val openedCnt: Int
                    val openedRem: Double
                    if (mode.usesSealedOpened && r.closingQty != null && r.closingSealedQty != null) {
                        sealed = r.closingSealedQty.coerceAtLeast(0)
                        openedCnt = r.closingOpenedQty ?: 0
                        openedRem = (r.closingOpenedRemainingQty ?: 0.0).coerceAtLeast(0.0)
                    } else {
                        val dec = KitchenInventoryCalculator.decomposeUsableToSealedOpened(r.item, qty)
                        sealed = dec.first
                        openedCnt = dec.second
                        openedRem = dec.third
                    }
                    val isLow = r.latestStatus == KitchenStockStatus.RED ||
                        r.latestStatus == KitchenStockStatus.ORANGE ||
                        qty <= 0.01
                    AdminSimpleRow(
                        row = r,
                        usesPacks = mode.usesSealedOpened,
                        totalQty = qty,
                        sealedCount = sealed,
                        openedCount = openedCnt,
                        openedRemaining = openedRem,
                        isLowOrOut = isLow
                    )
                }
            }
            .sortedWith(
                compareBy<AdminSimpleRow>(
                    { if (it.usesPacks && it.sealedCount == 0) 0 else if (it.isLowOrOut) 1 else 2 },
                    { it.row.priorityTier },
                    { it.row.item.orderIndex }
                )
            )
    }

    val hasSealedTotal = zoneRows.count { it.usesPacks && it.sealedCount > 0 }
    val noSealedTotal = zoneRows.count { it.usesPacks && it.sealedCount == 0 }
    val lowTotal = zoneRows.count { it.isLowOrOut }

    val filtered = remember(zoneRows, searchQuery, quickFilter) {
        zoneRows.filter { item ->
            val qOk = searchQuery.isBlank() || item.row.item.name.contains(searchQuery, ignoreCase = true)
            if (!qOk) return@filter false
            when (quickFilter) {
                AdminStockQuickFilter.ALL -> true
                AdminStockQuickFilter.HAS_SEALED -> item.usesPacks && item.sealedCount > 0
                AdminStockQuickFilter.NO_SEALED -> item.usesPacks && item.sealedCount == 0
                AdminStockQuickFilter.LOW_OUT -> item.isLowOrOut
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    color = Color(0xFFF0FDF4),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenGreen.copy(alpha = 0.35f)),
                    modifier = Modifier.weight(1f).clickable { onQuickFilterChanged(AdminStockQuickFilter.HAS_SEALED) }
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text("Sealed Left", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = KitchenGreen)
                        Text("$hasSealedTotal items", fontSize = 16.sp, fontWeight = FontWeight.Black, color = KitchenInk)
                    }
                }
                Surface(
                    color = if (noSealedTotal > 0) Color(0xFFFEF2F2) else Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, (if (noSealedTotal > 0) KitchenRed else KitchenBorder).copy(alpha = 0.5f)),
                    modifier = Modifier.weight(1f).clickable { onQuickFilterChanged(AdminStockQuickFilter.NO_SEALED) }
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text("0 Sealed", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (noSealedTotal > 0) KitchenRed else KitchenMuted)
                        Text("$noSealedTotal items", fontSize = 16.sp, fontWeight = FontWeight.Black, color = KitchenInk)
                    }
                }
                Surface(
                    color = Color(0xFFFFF7ED),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenOrange.copy(alpha = 0.4f)),
                    modifier = Modifier.weight(1f).clickable { onQuickFilterChanged(AdminStockQuickFilter.LOW_OUT) }
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text("Low / Out", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = KitchenOrange)
                        Text("$lowTotal items", fontSize = 16.sp, fontWeight = FontWeight.Black, color = KitchenInk)
                    }
                }
            }
        }

        item {
            Button(
                onClick = { onOpenStockIn(null) },
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = KitchenGreen),
                modifier = Modifier.fillMaxWidth().height(42.dp)
            ) {
                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("+ Stock IN (Add Stock)", fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }
        }

        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = onSearchChanged,
                label = { Text("Search ingredient") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(8.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items(AdminStockQuickFilter.entries) { filter ->
                    val selected = filter == quickFilter
                    val label = when (filter) {
                        AdminStockQuickFilter.ALL -> "All (${zoneRows.size})"
                        AdminStockQuickFilter.HAS_SEALED -> "Sealed ($hasSealedTotal)"
                        AdminStockQuickFilter.NO_SEALED -> "0 Sealed ($noSealedTotal)"
                        AdminStockQuickFilter.LOW_OUT -> "Low/Out ($lowTotal)"
                    }
                    Surface(
                        color = if (selected) KitchenInk else Color(0xFFF1F5F9),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.clickable { onQuickFilterChanged(filter) }
                    ) {
                        Text(
                            text = label,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (selected) Color.White else KitchenInk,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }
            }
            Spacer(modifier = Modifier.height(6.dp))
            SectionFilterChipsRow(sectionFilter = sectionFilter, onSelect = onSectionFilterChanged)
        }

        items(filtered, key = { it.row.item.id }) { entry ->
            val item = entry.row.item
            val packWord = item.containerLabel.trim().ifBlank { "packets" }
            val mode = KitchenCountingMode.fromId(item.countingMode)
            val openText = if (entry.usesPacks) {
                if (entry.openedCount > 0 && entry.openedRemaining > 0.01) {
                    val remStr = if (mode == KitchenCountingMode.SEALED_AND_PERCENTAGE) {
                        "${KitchenInventoryCalculator.formatQty(entry.openedRemaining, "%")} left"
                    } else {
                        KitchenInventoryCalculator.formatHumanUnitQty(entry.openedRemaining, item.unitLabel)
                    }
                    "Open: ${entry.openedCount} ($remStr) • Total: ${KitchenInventoryCalculator.formatHumanUnitQty(entry.totalQty, item.unitLabel)}"
                } else {
                    "No open pack • Total: ${KitchenInventoryCalculator.formatHumanUnitQty(entry.totalQty, item.unitLabel)}"
                }
            } else {
                "Remaining: ${KitchenInventoryCalculator.formatHumanUnitQty(entry.totalQty, item.unitLabel)}"
            }

            Surface(
                color = Color.White,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(
                    width = 1.dp,
                    color = if (entry.usesPacks && entry.sealedCount == 0) KitchenRed.copy(alpha = 0.45f) else KitchenBorder
                ),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "${item.iconEmoji} ${item.name}",
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold,
                            color = KitchenInk
                        )
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = if (entry.usesPacks) {
                                if (entry.openedCount > 0) {
                                    "1 Unsealed Open • Available: ${entry.sealedCount + entry.openedCount} pkts"
                                } else {
                                    "0 Unsealed • Available: ${entry.sealedCount} pkts"
                                }
                            } else {
                                openText
                            },
                            fontSize = 12.sp,
                            color = KitchenMuted
                        )
                        val posUsed = entry.row.posExpectedUsed ?: 0.0
                        if (posUsed > 0.01) {
                            Spacer(modifier = Modifier.height(4.dp))
                            Surface(
                                color = Color(0xFFEFF6FF),
                                shape = RoundedCornerShape(6.dp)
                            ) {
                                Text(
                                    text = "POS Est. Used Today: ${KitchenInventoryCalculator.formatHumanUnitQty(posUsed, item.unitLabel)}",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = KitchenSky,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }

                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (entry.usesPacks) {
                            val hasSealed = entry.sealedCount > 0
                            Surface(
                                color = if (hasSealed) Color(0xFFDCFCE7) else Color(0xFFFEE2E2),
                                shape = RoundedCornerShape(8.dp)
                            ) {
                                Text(
                                    text = if (hasSealed) "${entry.sealedCount} sealed $packWord" else "0 SEALED",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Black,
                                    color = if (hasSealed) KitchenGreen else KitchenRed,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                        } else {
                            val hasStock = entry.totalQty > 0.01
                            Surface(
                                color = if (hasStock) Color(0xFFF1F5F9) else Color(0xFFFEE2E2),
                                shape = RoundedCornerShape(8.dp)
                            ) {
                                Text(
                                    text = if (hasStock) KitchenInventoryCalculator.formatHumanUnitQty(entry.totalQty, item.unitLabel) else "OUT",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Black,
                                    color = if (hasStock) KitchenInk else KitchenRed,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Surface(
                                color = Color(0xFFF0FDF4),
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, KitchenGreen.copy(alpha = 0.4f)),
                                modifier = Modifier.clickable { onOpenStockIn(item.id) }
                            ) {
                                Text(
                                    text = "+ IN",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = KitchenGreen,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                            Surface(
                                color = Color(0xFFFFFBEB),
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, KitchenOrange.copy(alpha = 0.45f)),
                                modifier = Modifier.clickable { onOpenCorrection(item) }
                            ) {
                                Text(
                                    text = "Correct",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = KitchenOrange,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ManagerComparisonContent(
    summary: KitchenInventoryDashboardSummary,
    searchQuery: String,
    onSearchChanged: (String) -> Unit,
    sectionFilter: String,
    onSectionFilterChanged: (String) -> Unit,
    onOpenStockIn: (preselectItemId: String?) -> Unit = {},
    onOpenInternalUsage: () -> Unit = {},
    onEditAlertRule: (KitchenInventoryItemEntity) -> Unit = {}
) {
    var sortMajorFirst by remember { mutableStateOf(true) }
    val filteredRows = remember(summary.varianceRows, searchQuery, sectionFilter, sortMajorFirst) {
        val base = summary.varianceRows.filter { row ->
            (sectionFilter == "ALL" || row.item.sectionId == sectionFilter) &&
                (searchQuery.isBlank() || row.item.name.contains(searchQuery, ignoreCase = true))
        }
        if (sortMajorFirst) {
            base.sortedWith(
                compareBy<com.example.domain.kitchen.KitchenVarianceRow> {
                    if (it.latestStatus == KitchenStockStatus.RED) 0
                    else if (it.latestStatus == KitchenStockStatus.ORANGE) 1
                    else 2
                }.thenBy { it.priorityTier }
                    .thenByDescending { it.purchasedInQty + it.totalOutQty }
                    .thenBy { it.item.orderIndex }
            )
        } else {
            base
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenBorder),
                    modifier = Modifier.weight(1f)
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text("Baseline + IN", fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, color = KitchenInk)
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = summary.carryoverFromDate?.let { "From $it" } ?: "Today Baseline",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = KitchenSky
                        )
                        Text(
                            text = "${summary.stockInCountToday} Stock IN • ${summary.internalUsageCountToday} Self/Sample",
                            fontSize = 11.sp,
                            color = KitchenGreen,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                ManagerShiftMiniCard(
                    title = "Today Closing",
                    shift = summary.closingShift,
                    checkedCount = summary.closingCheckedCount,
                    totalItems = summary.totalActiveItems,
                    modifier = Modifier.weight(1f)
                )
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(
                    onClick = { onOpenStockIn(null) },
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = KitchenGreen),
                    modifier = Modifier.weight(1f).height(44.dp)
                ) {
                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("+ Stock IN", fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1)
                }
                Button(
                    onClick = onOpenInternalUsage,
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = KitchenOrange),
                    modifier = Modifier.weight(1f).height(44.dp)
                ) {
                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Self / Sample", fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1)
                }
            }
        }

        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = onSearchChanged,
                label = { Text("Search items") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(8.dp))
            SectionFilterChipsRow(sectionFilter = sectionFilter, onSelect = onSectionFilterChanged)
            Spacer(modifier = Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    color = if (sortMajorFirst) KitchenInk else Color(0xFFF1F5F9),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.clickable { sortMajorFirst = true }
                ) {
                    Text(
                        text = "Major & IN/OUT First",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (sortMajorFirst) Color.White else KitchenInk,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                    )
                }
                Surface(
                    color = if (!sortMajorFirst) KitchenInk else Color(0xFFF1F5F9),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.clickable { sortMajorFirst = false }
                ) {
                    Text(
                        text = "By Storage Zone",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (!sortMajorFirst) Color.White else KitchenInk,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                    )
                }
            }
            if (summary.reorderList.isNotEmpty()) {
                Spacer(modifier = Modifier.height(8.dp))
                Surface(
                    color = Color(0xFFFEF2F2),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, KitchenRed.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "🚨 ${summary.reorderList.size} SKU Alert(s): " +
                            summary.reorderList.take(3).joinToString(" • ") { r ->
                                val sup = if (r.supplierName.isNotBlank()) " [${r.supplierName}]" else ""
                                "${r.item.name} (${r.alertReason}$sup)"
                            },
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = KitchenRed,
                        modifier = Modifier.padding(10.dp)
                    )
                }
            }
        }

        items(filteredRows) { row ->
            val badgeColor = when (row.latestStatus) {
                KitchenStockStatus.GREEN -> KitchenGreen
                KitchenStockStatus.ORANGE -> KitchenOrange
                KitchenStockStatus.RED -> KitchenRed
            }
            val diffColor = when (row.diffSeverity) {
                "HIGH" -> KitchenRed
                "WARNING" -> KitchenOrange
                "OK" -> KitchenGreen
                else -> KitchenMuted
            }
            val openLabel = row.openingQty?.let {
                KitchenInventoryCalculator.formatSealedAndOpenedBreakdown(
                    row.item,
                    it,
                    row.openingSealedQty,
                    row.openingOpenedQty,
                    row.openingOpenedRemainingQty
                )
            } ?: "—"
            val presentLabel = row.presentStockQty?.let {
                KitchenInventoryCalculator.formatSealedAndOpenedBreakdown(row.item, it)
            } ?: "—"
            val closeLabel = row.closingQty?.let {
                KitchenInventoryCalculator.formatSealedAndOpenedBreakdown(
                    row.item,
                    it,
                    row.closingSealedQty,
                    row.closingOpenedQty,
                    row.closingOpenedRemainingQty
                )
            } ?: "Pending"
            val relationLabel = if (KitchenCountingMode.fromId(row.item.countingMode).usesSealedOpened && row.item.packSize > 1.0) {
                val pWord = row.item.containerLabel.trim().removeSuffix("s").ifBlank { "pack" }
                "1 $pWord = ${KitchenInventoryCalculator.formatHumanUnitQty(row.item.packSize, row.item.unitLabel)}"
            } else {
                "Unit: ${row.item.unitLabel}"
            }

            Surface(
                color = Color.White,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, KitchenBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                Text(
                                    text = "${row.item.iconEmoji} ${row.item.name}",
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = KitchenInk
                                )
                                if (row.priorityTier == 1) {
                                    Surface(
                                        color = Color(0xFFE0F2FE),
                                        shape = RoundedCornerShape(4.dp)
                                    ) {
                                        Text(
                                            text = "MAJOR",
                                            fontSize = 8.sp,
                                            fontWeight = FontWeight.Black,
                                            color = KitchenSky,
                                            modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp)
                                        )
                                    }
                                }
                            }
                            Text(
                                text = relationLabel + if (row.supplierName.isNotBlank()) " • Supplier: ${row.supplierName}" else "",
                                fontSize = 10.sp,
                                color = KitchenMuted
                            )
                            if (row.alertReason.isNotBlank()) {
                                Text(
                                    text = "Alert: ${row.alertReason}",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = badgeColor
                                )
                            }
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                color = Color(0xFFFFF7ED),
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, KitchenOrange.copy(alpha = 0.4f)),
                                modifier = Modifier.clickable { onEditAlertRule(row.item) }
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Notifications,
                                    contentDescription = "Alert rule",
                                    tint = KitchenOrange,
                                    modifier = Modifier.padding(4.dp).size(14.dp)
                                )
                            }
                            Surface(
                                color = Color(0xFFF0FDF4),
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, KitchenGreen.copy(alpha = 0.4f)),
                                modifier = Modifier.clickable { onOpenStockIn(row.item.id) }
                            ) {
                                Text(
                                    text = "+ IN",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Black,
                                    color = KitchenGreen,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                                )
                            }
                            Surface(
                                color = badgeColor.copy(alpha = 0.14f),
                                shape = RoundedCornerShape(6.dp)
                            ) {
                                Text(
                                    text = row.latestStatus.label,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Black,
                                    color = badgeColor,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))
                    // Row 1: Opening (Carry) | Stock IN (+) | POS Sold (-)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        LedgerMiniCell(
                            label = "Opening",
                            value = openLabel,
                            valueColor = KitchenInk,
                            modifier = Modifier.weight(1f)
                        )
                        LedgerMiniCell(
                            label = "Stock IN (+)",
                            value = if (row.purchasedInQty > 0.0) {
                                KitchenInventoryCalculator.formatStockInDisplay(
                                    row.item,
                                    row.purchasedInQty,
                                    row.purchasedInPacks
                                )
                            } else "—",
                            valueColor = if (row.purchasedInQty > 0.0) KitchenGreen else KitchenMuted,
                            modifier = Modifier.weight(1f)
                        )
                        LedgerMiniCell(
                            label = "POS Sold (−)",
                            value = row.posExpectedUsed?.let {
                                "−${KitchenInventoryCalculator.formatHumanUnitQty(it, row.item.unitLabel)}"
                            } ?: "0",
                            valueColor = if ((row.posExpectedUsed ?: 0.0) > 0.0) Color(0xFF7C3AED) else KitchenMuted,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Spacer(modifier = Modifier.height(6.dp))
                    // Row 2: Self/Sample (-) | Present Stock | Closing Check
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        LedgerMiniCell(
                            label = "Self/Sample (−)",
                            value = if (row.internalUsedQty > 0.0) {
                                "−${KitchenInventoryCalculator.formatHumanUnitQty(row.internalUsedQty, row.item.unitLabel)}"
                            } else "0",
                            valueColor = if (row.internalUsedQty > 0.0) KitchenOrange else KitchenMuted,
                            modifier = Modifier.weight(1f)
                        )
                        LedgerMiniCell(
                            label = "Present [${row.presentStockSource}]",
                            value = presentLabel,
                            valueColor = if (row.presentStockSource == "VERIFIED") KitchenGreen else KitchenSky,
                            modifier = Modifier.weight(1f)
                        )
                        LedgerMiniCell(
                            label = "Closing",
                            value = closeLabel,
                            valueColor = if (row.closingQty != null) KitchenInk else KitchenMuted,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    if (row.doubleCheckDiff != null || row.wastageQty > 0.0) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (row.wastageQty > 0.0) {
                                Text(
                                    text = "Wastage: ${KitchenInventoryCalculator.formatQty(row.wastageQty, row.item.unitLabel)} (${row.wastageReason.ifBlank { "Damaged" }})",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = KitchenRed
                                )
                            } else {
                                Spacer(modifier = Modifier.width(1.dp))
                            }
                            if (row.doubleCheckDiff != null) {
                                val diffVal = row.doubleCheckDiff
                                val diffStr = if (kotlin.math.abs(diffVal) < 0.01) {
                                    "Exact ✓"
                                } else {
                                    "${if (diffVal > 0) "+" else "−"}${KitchenInventoryCalculator.formatHumanUnitQty(kotlin.math.abs(diffVal), row.item.unitLabel)}"
                                }
                                Surface(
                                    color = diffColor.copy(alpha = 0.14f),
                                    shape = RoundedCornerShape(6.dp)
                                ) {
                                    Text(
                                        text = "Diff: $diffStr",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = diffColor,
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LedgerMiniCell(
    label: String,
    value: String,
    valueColor: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        color = Color(0xFFF8FAFC),
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, KitchenBorder.copy(alpha = 0.7f)),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(horizontal = 7.dp, vertical = 5.dp)) {
            Text(
                text = label,
                fontSize = 9.sp,
                fontWeight = FontWeight.Bold,
                color = KitchenMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = value,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = valueColor,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun ManagerShiftMiniCard(
    title: String,
    shift: KitchenInventoryShiftEntity?,
    checkedCount: Int,
    totalItems: Int,
    modifier: Modifier = Modifier
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, KitchenBorder),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text(title, fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, color = KitchenInk)
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = when {
                    shift?.status == "SUBMITTED" -> "Submitted ($checkedCount/$totalItems)"
                    shift != null -> "In Progress ($checkedCount/$totalItems)"
                    else -> "Not Started"
                },
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = if (shift?.status == "SUBMITTED") KitchenGreen else KitchenOrange
            )
            Text(
                text = if (shift != null) "${shift.staffName} • ${formatKitchenTime(if (shift.submittedAt > 0L) shift.submittedAt else shift.lastUpdatedAt)}" else "—",
                fontSize = 11.sp,
                color = KitchenMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun ManagerReorderContent(
    summary: KitchenInventoryDashboardSummary,
    onEditAlertRule: (KitchenInventoryItemEntity) -> Unit = {}
) {
    val context = LocalContext.current

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = "Automatic Reorder List",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Black,
                        color = KitchenInk
                    )
                    Text(
                        text = "${summary.reorderList.size} items below minimum stock",
                        fontSize = 12.sp,
                        color = KitchenMuted
                    )
                }
                if (summary.reorderList.isNotEmpty()) {
                    OutlinedButton(
                        onClick = {
                            val shareText = buildString {
                                appendLine("FILTR COFFEE — KITCHEN REORDER LIST (${summary.dateKey})")
                                appendLine()
                                summary.reorderList.forEachIndexed { idx, r ->
                                    val packNote = if (r.suggestedPacksToOrder > 0) {
                                        " (~${r.suggestedPacksToOrder} ${r.item.containerLabel.ifBlank { "packs" }})"
                                    } else ""
                                    appendLine(
                                        "${idx + 1}. ${r.item.name} [${r.orderStatusLabel}] — " +
                                            "Now: ${KitchenInventoryCalculator.formatQty(r.currentStock, r.item.unitLabel)}, " +
                                            "Min: ${KitchenInventoryCalculator.formatQty(r.minimumRequiredStock, r.item.unitLabel)}, " +
                                            "Buy: ${KitchenInventoryCalculator.formatQty(r.suggestedPurchaseQty, r.item.unitLabel)}$packNote"
                                    )
                                }
                            }
                            val intent = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, shareText)
                            }
                            context.startActivity(Intent.createChooser(intent, "Share Reorder List"))
                        },
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Share", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        if (summary.reorderList.isEmpty()) {
            item {
                Surface(
                    color = Color(0xFFF0FDF4),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, KitchenGreen),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "All checked items are at sufficient stock levels (GREEN).",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = KitchenGreen,
                        modifier = Modifier.padding(16.dp)
                    )
                }
            }
        } else {
            items(summary.reorderList) { rec ->
                val color = if (rec.status == KitchenStockStatus.RED) KitchenRed else KitchenOrange
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.5.dp, color),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "${rec.item.iconEmoji} ${rec.item.name}",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Black,
                                color = KitchenInk
                            )
                            Surface(
                                color = color.copy(alpha = 0.14f),
                                shape = RoundedCornerShape(8.dp)
                            ) {
                                Text(
                                    text = rec.orderStatusLabel,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Black,
                                    color = color,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                        }
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = "Current: ${KitchenInventoryCalculator.formatQty(rec.currentStock, rec.item.unitLabel)}  •  Min Required: ${KitchenInventoryCalculator.formatQty(rec.minimumRequiredStock, rec.item.unitLabel)}",
                            fontSize = 12.sp,
                            color = KitchenMuted
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        val packLabel = if (rec.suggestedPacksToOrder > 0) {
                            " (${rec.suggestedPacksToOrder} ${rec.item.containerLabel.ifBlank { "packs" }})"
                        } else ""
                        if (rec.alertReason.isNotBlank()) {
                            Text(
                                text = "Trigger: ${rec.alertReason}",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = color
                            )
                        }
                        Spacer(modifier = Modifier.height(4.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "Order: ${KitchenInventoryCalculator.formatQty(rec.suggestedPurchaseQty, rec.item.unitLabel)}$packLabel",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = KitchenSky
                                )
                                Text(
                                    text = if (rec.supplierName.isNotBlank()) "Supplier: ${rec.supplierName}" else "Supplier: Tap Bell to set",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (rec.supplierName.isNotBlank()) KitchenInk else KitchenMuted
                                )
                            }
                            OutlinedButton(
                                onClick = { onEditAlertRule(rec.item) },
                                shape = RoundedCornerShape(8.dp),
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Icon(Icons.Default.Notifications, contentDescription = null, modifier = Modifier.size(14.dp), tint = KitchenOrange)
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Alert / Supplier", fontSize = 10.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun KitchenAlertRuleDialog(
    item: KitchenInventoryItemEntity,
    existingRule: KitchenAlertRule?,
    onDismiss: () -> Unit,
    onSave: (
        alertThresholdQty: Double?,
        alertMinSealedPacks: Int?,
        supplierName: String,
        notifyEnabled: Boolean,
        priorityTier: Int
    ) -> Unit
) {
    val defRule = remember(item.id) { KitchenInventoryCalculator.defaultAlertRuleForItem(item) }
    val initQty = existingRule?.alertThresholdQty ?: defRule.alertThresholdQty ?: item.minStockThreshold
    val initSealed = existingRule?.alertMinSealedPacks ?: defRule.alertMinSealedPacks
    var minQtyText by remember(item.id) {
        mutableStateOf(if (initQty % 1.0 == 0.0) initQty.toLong().toString() else initQty.toString())
    }
    var minSealedText by remember(item.id) {
        mutableStateOf(initSealed?.toString() ?: "")
    }
    var supplierText by remember(item.id) {
        mutableStateOf(existingRule?.supplierName ?: "")
    }
    var notifyEnabled by remember(item.id) {
        mutableStateOf(existingRule?.notifyEnabled ?: true)
    }
    var priorityTier by remember(item.id) {
        mutableStateOf(existingRule?.priorityTier ?: defRule.priorityTier)
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text("Alert & Supplier Rule — ${item.name}", fontWeight = FontWeight.Black, fontSize = 15.sp)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = minQtyText,
                    onValueChange = { raw -> minQtyText = raw.filter { it.isDigit() || it == '.' } },
                    label = { Text("Notify if below (${item.unitLabel})") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                if (KitchenCountingMode.fromId(item.countingMode).usesSealedOpened) {
                    OutlinedTextField(
                        value = minSealedText,
                        onValueChange = { raw -> minSealedText = raw.filter { it.isDigit() } },
                        label = { Text("Notify if sealed ${item.containerLabel.ifBlank { "packs" }} ≤ (opt)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                OutlinedTextField(
                    value = supplierText,
                    onValueChange = { supplierText = it },
                    label = { Text("Preferred Supplier") },
                    placeholder = { Text("e.g. Metro Wholesale / Nandini Dairy") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    listOf(1 to "Major", 2 to "Medium", 3 to "Minor").forEach { (tier, label) ->
                        val sel = priorityTier == tier
                        Surface(
                            color = if (sel) KitchenInk else Color(0xFFF1F5F9),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.weight(1f).clickable { priorityTier = tier }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 7.dp)) {
                                Text(label, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (sel) Color.White else KitchenInk)
                            }
                        }
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Push Notification Enabled", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    Switch(checked = notifyEnabled, onCheckedChange = { notifyEnabled = it })
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSave(
                        minQtyText.toDoubleOrNull(),
                        minSealedText.toIntOrNull(),
                        supplierText.trim(),
                        notifyEnabled,
                        priorityTier
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = KitchenGreen)
            ) {
                Text("Save Rule", fontWeight = FontWeight.Bold)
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
private fun AdminStockCorrectionV2Dialog(
    item: KitchenInventoryItemEntity,
    currentBalance: KitchenBalanceV2?,
    onDismiss: () -> Unit,
    onConfirm: (sealedQty: Int?, hasUnsealed: Boolean?, weightQty: Double?, reason: String, idempotencyKey: String) -> Unit
) {
    val tType = KitchenInventoryLedger.getTrackingType(item.countingMode)
    val baseBal = currentBalance ?: KitchenInventoryLedger.createEmptyBalance(item)
    var sealedText by remember { mutableStateOf(baseBal.sealedQty.toString()) }
    var hasUnsealed by remember { mutableStateOf(baseBal.unsealedQty == 1) }
    var weightText by remember { mutableStateOf(baseBal.weightQty.toString()) }
    var reason by remember { mutableStateOf("") }
    var idemKey by remember { mutableStateOf("adm_corr_${item.id}_${System.currentTimeMillis()}") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Admin Correction: ${item.name}", fontWeight = FontWeight.Black, fontSize = 15.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Current: ${KitchenInventoryLedger.formatBalanceSummary(baseBal)}",
                    fontSize = 12.sp,
                    color = KitchenMuted
                )
                if (tType == KitchenTrackingType.PACKET) {
                    OutlinedTextField(
                        value = sealedText,
                        onValueChange = { raw -> sealedText = raw.filter { it.isDigit() } },
                        label = { Text("Sealed Packets") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedButton(onClick = { hasUnsealed = !hasUnsealed }, modifier = Modifier.fillMaxWidth()) {
                        Text(if (hasUnsealed) "Unsealed Packet: YES (1)" else "Unsealed Packet: NO (0)", fontWeight = FontWeight.Bold)
                    }
                } else {
                    OutlinedTextField(
                        value = weightText,
                        onValueChange = { raw -> weightText = raw.filter { it.isDigit() || it == '.' } },
                        label = { Text("Corrected Weight (${item.unitLabel})") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                OutlinedTextField(
                    value = reason,
                    onValueChange = { reason = it },
                    label = { Text("Mandatory Correction Reason *") },
                    singleLine = false,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (tType == KitchenTrackingType.PACKET) {
                        val s = sealedText.toIntOrNull() ?: return@Button
                        onConfirm(s, hasUnsealed, null, reason.trim(), idemKey)
                    } else {
                        val w = weightText.toDoubleOrNull() ?: return@Button
                        onConfirm(null, null, w, reason.trim(), idemKey)
                    }
                },
                enabled = reason.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = KitchenOrange)
            ) {
                Text("Confirm Correction", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}

@Composable
private fun ManagerHistoryContent(
    allShifts: List<KitchenInventoryShiftEntity>,
    allEntries: List<KitchenInventoryEntryEntity>,
    stockInEventsToday: List<KitchenStockInEvent> = emptyList(),
    recentStockInEvents: List<KitchenStockInEvent> = emptyList(),
    internalEntriesToday: List<com.example.domain.kitchen.KitchenInternalUsageEntry> = emptyList(),
    onDeleteInternalEntry: (String) -> Unit = {},
    onSelectShift: (KitchenInventoryShiftEntity) -> Unit,
    v2Closings: List<KitchenClosingRecordV2> = emptyList(),
    v2StockIns: List<KitchenStockInTxV2> = emptyList(),
    v2AuditLog: List<KitchenAuditEntryV2> = emptyList()
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        if (v2StockIns.isNotEmpty()) {
            item {
                Text(
                    text = "Stock In Ledger (${v2StockIns.size} Deliveries)",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = KitchenInk
                )
            }
            items(v2StockIns, key = { it.id }) { tx ->
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenGreen.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = "${tx.skuName} • " + if (tx.trackingType == KitchenTrackingType.PACKET) "+${tx.sealedReceived} sealed" else "+${tx.weightReceived} ${tx.unitLabel}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = KitchenGreen
                        )
                        Text(
                            text = "${tx.businessDate} • ${formatKitchenTime(tx.timestamp)} • ${tx.staffName}" + if (tx.supplierName.isNotBlank()) " • ${tx.supplierName}" else "",
                            fontSize = 10.sp,
                            color = KitchenMuted
                        )
                    }
                }
            }
        }
        if (v2AuditLog.isNotEmpty()) {
            item {
                Text(
                    text = "Audit Trail & Corrections (${v2AuditLog.size})",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = KitchenInk
                )
            }
            items(v2AuditLog.take(30), key = { it.id }) { aud ->
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = "${aud.skuName} • ${aud.actionType.id}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = KitchenInk
                        )
                        Text(
                            text = aud.deltaSummary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = KitchenSky
                        )
                        Text(
                            text = "${formatKitchenTime(aud.timestamp)} • ${aud.actorName} (${aud.actorRole}) • ${aud.reason}",
                            fontSize = 10.sp,
                            color = KitchenMuted
                        )
                    }
                }
            }
        }
        if (v2Closings.isNotEmpty()) {
            item {
                Text(
                    text = "Daily Consumption Records (${v2Closings.size})",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = KitchenInk
                )
            }
            items(v2Closings, key = { it.id }) { rec ->
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("${rec.skuName} (${rec.status.id})", fontWeight = FontWeight.Bold, fontSize = 12.sp, color = KitchenInk)
                            Text("Consumed: ${rec.consumption} • By ${rec.staffName}", fontSize = 11.sp, color = KitchenMuted)
                        }
                    }
                }
            }
        }
        if (recentStockInEvents.isNotEmpty() || stockInEventsToday.isNotEmpty()) {
            val stockLogsToShow = if (recentStockInEvents.isNotEmpty()) recentStockInEvents else stockInEventsToday
            item {
                Text(
                    text = "Stock IN Deliveries (Date & Time • ${stockLogsToShow.size})",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = KitchenInk
                )
            }
            items(stockLogsToShow, key = { it.id }) { ev ->
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenGreen.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "${ev.iconEmoji} ${ev.itemName}",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = KitchenInk
                            )
                            Text(
                                text = ev.displaySummary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = KitchenGreen
                            )
                            Text(
                                text = "${ev.dateTimeLabel} • ${ev.supplierName}",
                                fontSize = 11.sp,
                                color = KitchenMuted
                            )
                        }
                    }
                }
            }
        }
        if (internalEntriesToday.isNotEmpty()) {
            item {
                Text(
                    text = "Today's Self / Testing / Sample Logs (${internalEntriesToday.size})",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = KitchenInk
                )
            }
            items(internalEntriesToday, key = { it.id }) { entry ->
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenOrange.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Surface(
                                    color = KitchenOrange.copy(alpha = 0.14f),
                                    shape = RoundedCornerShape(6.dp)
                                ) {
                                    Text(
                                        text = entry.category,
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Black,
                                        color = KitchenOrange,
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                    )
                                }
                                Text(
                                    text = if (entry.menuItemName.isNotBlank()) {
                                        "${entry.menuQty.toInt()}× ${entry.menuItemName} → ${entry.kitchenItemName}"
                                    } else {
                                        entry.kitchenItemName
                                    },
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = KitchenInk,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Text(
                                text = "−${KitchenInventoryCalculator.formatHumanUnitQty(entry.quantity, entry.unitLabel)} • ${formatKitchenTime(entry.timestamp)}" +
                                    if (entry.note.isNotBlank()) " • ${entry.note}" else "",
                                fontSize = 11.sp,
                                color = KitchenMuted
                            )
                        }
                        IconButton(onClick = { onDeleteInternalEntry(entry.id) }) {
                            Icon(
                                imageVector = Icons.Default.Delete,
                                contentDescription = "Delete log",
                                tint = KitchenRed,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
            item {
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "Shift Audits",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = KitchenInk
                )
            }
        }
        if (allShifts.isEmpty()) {
            item {
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, KitchenBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "No historical kitchen inventory shifts recorded yet.",
                        fontSize = 14.sp,
                        color = KitchenMuted,
                        modifier = Modifier.padding(16.dp)
                    )
                }
            }
        } else {
            items(allShifts) { shift ->
                val shiftEntries = allEntries.filter { it.shiftId == shift.id && it.isChecked }
                val lowCount = shiftEntries.count { it.stockStatus == KitchenStockStatus.ORANGE.id }
                val outCount = shiftEntries.count { it.stockStatus == KitchenStockStatus.RED.id }
                val isSub = shift.status == "SUBMITTED"
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, KitchenBorder),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onSelectShift(shift) }
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "${shift.dateKey} • ${if (shift.shiftType == "OPENING") "Opening Check" else "Closing Check"}",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Black,
                                color = KitchenInk
                            )
                            Text(
                                text = "By ${shift.staffName} at ${formatKitchenTime(if (shift.submittedAt > 0L) shift.submittedAt else shift.lastUpdatedAt)}",
                                fontSize = 12.sp,
                                color = KitchenMuted
                            )
                            Text(
                                text = "${shiftEntries.size} items • Low: $lowCount • Out: $outCount",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (outCount > 0) KitchenRed else KitchenInk
                            )
                        }
                        Surface(
                            color = if (isSub) KitchenGreen.copy(alpha = 0.14f) else KitchenOrange.copy(alpha = 0.14f),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Text(
                                text = if (isSub) "SUBMITTED" else "IN PROGRESS",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Black,
                                color = if (isSub) KitchenGreen else KitchenOrange,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ManagerConfigureContent(
    allItems: List<KitchenInventoryItemEntity>,
    sectionFilter: String,
    onSectionFilterChanged: (String) -> Unit,
    onEditItem: (KitchenInventoryItemEntity) -> Unit,
    onOpenAddItem: () -> Unit
) {
    val visibleItems = remember(allItems, sectionFilter) {
        allItems.filter { sectionFilter == "ALL" || it.sectionId == sectionFilter }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Configure Items & Thresholds",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Black,
                        color = KitchenInk
                    )
                    Text(
                        text = "Tap any item to adjust min levels, units, pack size, or section.",
                        fontSize = 12.sp,
                        color = KitchenMuted
                    )
                }
                Button(
                    onClick = onOpenAddItem,
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = KitchenInk)
                ) {
                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Add Item", fontWeight = FontWeight.Bold)
                }
            }
            Spacer(modifier = Modifier.height(8.dp))
            SectionFilterChipsRow(sectionFilter = sectionFilter, onSelect = onSectionFilterChanged)
        }

        if (visibleItems.isEmpty()) {
            item {
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, KitchenBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = if (sectionFilter == KitchenSection.OUTSIDE_FREEZER.id) {
                                "Outside Freezer has 0 items configured right now."
                            } else {
                                "No items in this category."
                            },
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            color = KitchenInk
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = "Tap '+ Add Item' above whenever you are ready to configure items here.",
                            fontSize = 12.sp,
                            color = KitchenMuted
                        )
                    }
                }
            }
        } else {
            items(visibleItems) { item ->
                Surface(
                    color = if (item.isActive) Color.White else Color(0xFFF1F5F9),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, KitchenBorder),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onEditItem(item) }
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "${item.iconEmoji} ${item.name}" + if (!item.isActive) " (Inactive)" else "",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (item.isActive) KitchenInk else KitchenMuted
                            )
                            Text(
                                text = "${KitchenSection.fromId(item.sectionId).shortTitle} • ${KitchenCountingMode.fromId(item.countingMode).displayLabel}",
                                fontSize = 11.sp,
                                color = KitchenMuted
                            )
                            Text(
                                text = "Min Alert: ${KitchenInventoryCalculator.formatQty(item.minStockThreshold, item.unitLabel)}  •  Target: ${KitchenInventoryCalculator.formatQty(item.targetStockLevel, item.unitLabel)}",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = KitchenSky
                            )
                        }
                        Icon(Icons.Default.Edit, contentDescription = "Edit Item", tint = KitchenMuted, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun SectionFilterChipsRow(
    sectionFilter: String,
    onSelect: (String) -> Unit
) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            val sel = sectionFilter == "ALL"
            Surface(
                color = if (sel) KitchenInk else Color(0xFFF1F5F9),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.clickable { onSelect("ALL") }
            ) {
                Text(
                    text = "All Zones",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (sel) Color.White else KitchenInk,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                )
            }
        }
        items(KitchenSection.entries) { sec ->
            val sel = sectionFilter == sec.id
            Surface(
                color = if (sel) KitchenInk else Color(0xFFF1F5F9),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.clickable { onSelect(sec.id) }
            ) {
                Text(
                    text = "${sec.iconEmoji} ${sec.shortTitle}",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (sel) Color.White else KitchenInk,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                )
            }
        }
    }
}

@Composable
private fun KitchenItemConfigDialog(
    existing: KitchenInventoryItemEntity?,
    defaultSectionId: String,
    onDismiss: () -> Unit,
    onSave: (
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
    ) -> Unit
) {
    var name by remember(existing?.id) { mutableStateOf(existing?.name ?: "") }
    var emoji by remember(existing?.id) { mutableStateOf(existing?.iconEmoji ?: "📦") }
    var sectionId by remember(existing?.id) { mutableStateOf(existing?.sectionId ?: defaultSectionId) }
    var countingMode by remember(existing?.id) { mutableStateOf(existing?.countingMode ?: KitchenCountingMode.DIRECT_PIECES.id) }
    var unitLabel by remember(existing?.id) { mutableStateOf(existing?.unitLabel ?: "pcs") }
    var containerLabel by remember(existing?.id) { mutableStateOf(existing?.containerLabel ?: "packets") }
    var packSizeText by remember(existing?.id) { mutableStateOf((existing?.packSize ?: 1.0).toString()) }
    var minThreshText by remember(existing?.id) { mutableStateOf((existing?.minStockThreshold ?: 1.0).toString()) }
    var targetText by remember(existing?.id) { mutableStateOf((existing?.targetStockLevel ?: 2.0).toString()) }
    var isActive by remember(existing?.id) { mutableStateOf(existing?.isActive ?: true) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = if (existing == null) "Add Kitchen Item" else "Configure ${existing.name}",
                fontWeight = FontWeight.Black,
                fontSize = 16.sp
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(420.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = emoji,
                        onValueChange = { if (it.length <= 4) emoji = it },
                        label = { Text("Icon") },
                        singleLine = true,
                        modifier = Modifier.width(72.dp)
                    )
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("Item Name") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }

                Text("Storage Section", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = KitchenInk)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(KitchenSection.entries) { sec ->
                        val sel = sectionId == sec.id
                        Surface(
                            color = if (sel) KitchenInk else Color(0xFFF1F5F9),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.clickable { sectionId = sec.id }
                        ) {
                            Text(
                                text = "${sec.iconEmoji} ${sec.shortTitle}",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (sel) Color.White else KitchenInk,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                            )
                        }
                    }
                }

                Text("Counting Mode", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = KitchenInk)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(KitchenCountingMode.entries) { mode ->
                        val sel = countingMode == mode.id
                        Surface(
                            color = if (sel) KitchenSky else Color(0xFFF1F5F9),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.clickable {
                                countingMode = mode.id
                                unitLabel = when (mode) {
                                    KitchenCountingMode.SEALED_AND_PERCENTAGE -> "tubs"
                                    KitchenCountingMode.SEALED_AND_GRAMS,
                                    KitchenCountingMode.DIRECT_GRAMS -> "g"
                                    KitchenCountingMode.SEALED_AND_ML,
                                    KitchenCountingMode.DIRECT_ML -> "ml"
                                    KitchenCountingMode.SEALED_AND_PIECES,
                                    KitchenCountingMode.DIRECT_PIECES -> "pcs"
                                }
                            }
                        ) {
                            Text(
                                text = mode.displayLabel,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (sel) Color.White else KitchenInk,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                            )
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = unitLabel,
                        onValueChange = { unitLabel = it },
                        label = { Text("Unit (g/ml/pcs)") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = containerLabel,
                        onValueChange = { containerLabel = it },
                        label = { Text("Container") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }

                OutlinedTextField(
                    value = packSizeText,
                    onValueChange = { packSizeText = it.filter { ch -> ch.isDigit() || ch == '.' } },
                    label = { Text("Sealed Pack Size in $unitLabel") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = minThreshText,
                        onValueChange = { minThreshText = it.filter { ch -> ch.isDigit() || ch == '.' } },
                        label = { Text("Min Alert ($unitLabel)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = targetText,
                        onValueChange = { targetText = it.filter { ch -> ch.isDigit() || ch == '.' } },
                        label = { Text("Par Level ($unitLabel)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }

                if (existing != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Active in Daily Checklists", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Switch(checked = isActive, onCheckedChange = { isActive = it })
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSave(
                        name,
                        emoji,
                        sectionId,
                        countingMode,
                        unitLabel,
                        containerLabel,
                        packSizeText.toDoubleOrNull() ?: 1.0,
                        minThreshText.toDoubleOrNull() ?: 1.0,
                        targetText.toDoubleOrNull() ?: 2.0,
                        isActive
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = KitchenGreen)
            ) {
                Text("Save", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}
