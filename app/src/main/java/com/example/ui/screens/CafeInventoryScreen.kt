package com.example.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.entity.CafeInventoryLogEntity
import com.example.data.entity.CafeInventorySkuEntity
import com.example.domain.cafeinventory.CafeInventoryMath
import com.example.domain.cafeinventory.ClosingDraft
import com.example.domain.cafeinventory.StockInDraft
import com.example.ui.theme.CoffeeBrownPrimary
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val SuccessGreen = Color(0xFF16A34A)
private val ErrorRed = Color(0xFFDC2626)
private val WarningAmber = Color(0xFFD97706)

private enum class CafeRoleView { STAFF, ADMIN }
private enum class StaffInventoryTab { STOCK_IN, CLOSING }
private enum class AdminInventoryTab { OVERVIEW, HISTORY }
private enum class AdminInventoryFilter { ALL, TO_ORDER, SUFFICIENT, KITCHEN, PACKAGING }

private sealed class SectionBlock {
    data class Single(val sku: CafeInventorySkuEntity) : SectionBlock()
    data class Group(val groupId: String, val skus: List<CafeInventorySkuEntity>) : SectionBlock()
}

private fun buildSectionBlocks(list: List<CafeInventorySkuEntity>): List<SectionBlock> {
    val seenGroups = mutableSetOf<String>()
    val blocks = mutableListOf<SectionBlock>()
    list.forEach { sku ->
        val group = sku.pairGroup
        if (group.isNullOrBlank()) {
            blocks.add(SectionBlock.Single(sku))
        } else if (seenGroups.add(group)) {
            blocks.add(SectionBlock.Group(group, list.filter { it.pairGroup == group }))
        }
    }
    return blocks
}

private fun formatHHMM(ts: Long): String {
    if (ts <= 0L) return "--:--"
    return SimpleDateFormat("HH:mm", Locale.US).format(Date(ts))
}

private fun formatLogTimestamp(ts: Long): String {
    if (ts <= 0L) return ""
    return SimpleDateFormat("dd MMM · HH:mm", Locale.US).format(Date(ts))
}

private fun formatDateKey(ts: Long): String {
    if (ts <= 0L) return ""
    return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(ts))
}

@Composable
fun CafeInventoryScreen(
    isAdmin: Boolean,
    skus: List<CafeInventorySkuEntity>,
    logs: List<CafeInventoryLogEntity>,
    onSubmitStockIn: (Map<String, StockInDraft>, () -> Unit) -> Unit,
    onSubmitClosingStock: (Map<String, ClosingDraft>, () -> Unit) -> Unit,
    onUpdateMinThreshold: (String, Double) -> Unit,
    onRefreshFromCloud: (() -> Unit)? = null,
    onAddSku: ((name: String, section: String, type: String, unit: String, minThreshold: Double) -> Unit)? = null,
    modifier: Modifier = Modifier,
    todayDateKey: String = formatDateKey(System.currentTimeMillis())
) {
    val context = LocalContext.current
    var roleView by remember(isAdmin) {
        mutableStateOf(if (isAdmin) CafeRoleView.ADMIN else CafeRoleView.STAFF)
    }
    var staffTab by remember { mutableStateOf(StaffInventoryTab.STOCK_IN) }
    var adminTab by remember { mutableStateOf(AdminInventoryTab.OVERVIEW) }
    var adminFilter by remember { mutableStateOf(AdminInventoryFilter.ALL) }

    val stockInDrafts = remember { mutableStateMapOf<String, StockInDraft>() }
    val closingDrafts = remember { mutableStateMapOf<String, ClosingDraft>() }

    var editingThresholdSku by remember { mutableStateOf<CafeInventorySkuEntity?>(null) }
    var showAddSkuDialog by remember { mutableStateOf(false) }
    var isSubmitting by remember { mutableStateOf(false) }

    // Keep closing drafts synced when entering Closing tab or when SKUs update from cloud sync
    LaunchedEffect(skus, staffTab) {
        if (staffTab == StaffInventoryTab.CLOSING) {
            skus.forEach { s ->
                val existing = closingDrafts[s.id]
                if (existing == null || !existing.checked) {
                    closingDrafts[s.id] = ClosingDraft(
                        sealed = s.sealed,
                        unsealed = s.unsealed,
                        grams = s.grams,
                        status = s.status,
                        checked = false
                    )
                }
            }
        }
    }

    val effectiveIsStaff = !isAdmin || roleView == CafeRoleView.STAFF

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        // Top Header + Role Switcher + Sub-Tabs
        Surface(
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 2.dp,
            shadowElevation = 2.dp
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(30.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(CoffeeBrownPrimary),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "FC",
                                color = Color.White,
                                fontWeight = FontWeight.Black,
                                fontSize = 12.sp
                            )
                        }
                        Column {
                            Text(
                                text = "FILTR Inventory",
                                fontWeight = FontWeight.Bold,
                                fontSize = 15.sp
                            )
                            Text(
                                text = if (effectiveIsStaff) {
                                    if (staffTab == StaffInventoryTab.STOCK_IN) "Staff · Receiving Supplies" else "Staff · End-of-Day Count"
                                } else {
                                    "Owner View · 5-Sec Reorder Check"
                                },
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        if (isAdmin && onAddSku != null) {
                            IconButton(
                                onClick = { showAddSkuDialog = true },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Add,
                                    contentDescription = "Add Inventory Item",
                                    tint = CoffeeBrownPrimary,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }
                        if (onRefreshFromCloud != null) {
                            IconButton(
                                onClick = onRefreshFromCloud,
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Refresh,
                                    contentDescription = "Refresh Inventory",
                                    tint = MaterialTheme.colorScheme.onSurface,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                        if (isAdmin) {
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(MaterialTheme.colorScheme.background)
                                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(10.dp))
                                    .padding(2.dp)
                            ) {
                                RolePill(
                                    label = "Staff",
                                    selected = roleView == CafeRoleView.STAFF,
                                    onClick = { roleView = CafeRoleView.STAFF }
                                )
                                RolePill(
                                    label = "Admin",
                                    selected = roleView == CafeRoleView.ADMIN,
                                    onClick = { roleView = CafeRoleView.ADMIN }
                                )
                            }
                        }
                    }
                }

                if (effectiveIsStaff) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        SubTabButton(
                            label = "Stock In (Arrivals)",
                            selected = staffTab == StaffInventoryTab.STOCK_IN,
                            onClick = { staffTab = StaffInventoryTab.STOCK_IN },
                            modifier = Modifier.weight(1f)
                        )
                        SubTabButton(
                            label = "Closing Stock (EOD)",
                            selected = staffTab == StaffInventoryTab.CLOSING,
                            onClick = { staffTab = StaffInventoryTab.CLOSING },
                            modifier = Modifier.weight(1f)
                        )
                    }
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        SubTabButton(
                            label = "Stock & Reorder",
                            selected = adminTab == AdminInventoryTab.OVERVIEW,
                            onClick = { adminTab = AdminInventoryTab.OVERVIEW },
                            modifier = Modifier.weight(1f)
                        )
                        SubTabButton(
                            label = "Daily History / Audit",
                            selected = adminTab == AdminInventoryTab.HISTORY,
                            onClick = { adminTab = AdminInventoryTab.HISTORY },
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }

        // Sticky Closing Progress Bar
        if (effectiveIsStaff && staffTab == StaffInventoryTab.CLOSING) {
            val totalCount = skus.size.coerceAtLeast(1)
            val checkedCount = skus.count { closingDrafts[it.id]?.checked == true }
            val progress = checkedCount.toFloat() / totalCount.toFloat()

            Surface(
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(0.5.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Closing Check Progress", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        Text(
                            text = "$checkedCount / ${skus.size} checked",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = CoffeeBrownPrimary
                        )
                    }
                    LinearProgressIndicator(
                        progress = { progress },
                        color = CoffeeBrownPrimary,
                        trackColor = MaterialTheme.colorScheme.surfaceVariant,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .clip(RoundedCornerShape(3.dp))
                    )
                }
            }
        }

        // Body
        Box(modifier = Modifier.weight(1f)) {
            if (effectiveIsStaff) {
                if (staffTab == StaffInventoryTab.STOCK_IN) {
                    StaffStockInList(
                        skus = skus,
                        drafts = stockInDrafts,
                        onUpdateDraft = { id, draft -> stockInDrafts[id] = draft }
                    )
                } else {
                    StaffClosingList(
                        skus = skus,
                        drafts = closingDrafts,
                        onUpdateDraft = { id, draft -> closingDrafts[id] = draft }
                    )
                }
            } else {
                if (adminTab == AdminInventoryTab.OVERVIEW) {
                    AdminOverviewList(
                        skus = skus,
                        filter = adminFilter,
                        todayDateKey = todayDateKey,
                        onSelectFilter = { adminFilter = it },
                        onCopyOrderList = {
                            val text = CafeInventoryMath.formatWhatsAppOrderList(skus)
                            if (text.isBlank()) {
                                Toast.makeText(context, "Nothing to order — all stock sufficient!", Toast.LENGTH_SHORT).show()
                            } else {
                                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                clipboard.setPrimaryClip(ClipData.newPlainText("FILTR Order List", text))
                                Toast.makeText(context, "WhatsApp order list copied!", Toast.LENGTH_SHORT).show()
                            }
                        },
                        onEditThreshold = { editingThresholdSku = it }
                    )
                } else {
                    AdminHistoryList(logs = logs)
                }
            }
        }

        // Sticky Bottom Submit Bar (Staff Modes Only)
        if (effectiveIsStaff) {
            Surface(
                color = MaterialTheme.colorScheme.surface,
                tonalElevation = 4.dp,
                shadowElevation = 6.dp
            ) {
                Button(
                    enabled = !isSubmitting,
                    onClick = {
                        if (isSubmitting) return@Button
                        if (staffTab == StaffInventoryTab.STOCK_IN) {
                            val hasAnyStockIn = stockInDrafts.values.any {
                                it.addSealed > 0 || it.addUnsealed > 0.0 || it.addGrams > 0 || it.restocked
                            }
                            if (!hasAnyStockIn) {
                                Toast.makeText(
                                    context,
                                    "Enter at least 1 received item to submit Stock In.",
                                    Toast.LENGTH_SHORT
                                ).show()
                                return@Button
                            }
                            isSubmitting = true
                            onSubmitStockIn(stockInDrafts.toMap()) {
                                stockInDrafts.clear()
                                closingDrafts.clear()
                                isSubmitting = false
                            }
                        } else {
                            val checkedCount = skus.count { closingDrafts[it.id]?.checked == true }
                            if (checkedCount == 0) {
                                Toast.makeText(
                                    context,
                                    "Mark at least 1 item as checked before submitting",
                                    Toast.LENGTH_SHORT
                                ).show()
                                return@Button
                            }
                            isSubmitting = true
                            val fullDrafts = skus.associate { s ->
                                s.id to (closingDrafts[s.id] ?: ClosingDraft(
                                    sealed = s.sealed,
                                    unsealed = s.unsealed,
                                    grams = s.grams,
                                    status = s.status,
                                    checked = true
                                ))
                            }
                            onSubmitClosingStock(fullDrafts) {
                                closingDrafts.clear()
                                isSubmitting = false
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = CoffeeBrownPrimary),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp)
                        .height(48.dp)
                ) {
                    Text(
                        text = if (staffTab == StaffInventoryTab.STOCK_IN) {
                            "Save & Submit Stock In"
                        } else {
                            "Save & Submit Closing Stock"
                        },
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp
                    )
                }
            }
        }
    }

    // Admin Edit Min Threshold Dialog
    editingThresholdSku?.let { sku ->
        ThresholdEditDialog(
            sku = sku,
            onDismiss = { editingThresholdSku = null },
            onSave = { newMin ->
                onUpdateMinThreshold(sku.id, newMin)
                editingThresholdSku = null
            }
        )
    }

    // Admin Add Inventory Item Dialog
    if (showAddSkuDialog && isAdmin && onAddSku != null) {
        AddCafeSkuDialog(
            existingNames = skus.map { it.name.trim().lowercase() }.toSet(),
            onDismiss = { showAddSkuDialog = false },
            onSave = { name, section, type, unit, minThreshold ->
                onAddSku(name, section, type, unit, minThreshold)
                showAddSkuDialog = false
            }
        )
    }
}

@Composable
private fun RolePill(label: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(if (selected) CoffeeBrownPrimary else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 5.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            fontSize = 12.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = if (selected) Color.White else MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            softWrap = false
        )
    }
}

@Composable
private fun SubTabButton(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        onClick = onClick,
        color = if (selected) CoffeeBrownPrimary else MaterialTheme.colorScheme.background,
        contentColor = if (selected) Color.White else MaterialTheme.colorScheme.onSurface,
        shape = RoundedCornerShape(12.dp),
        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.height(38.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(
                text = label,
                fontSize = 12.sp,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

// =============================================================================
// STAFF: STOCK IN LIST
// =============================================================================

@Composable
private fun StaffStockInList(
    skus: List<CafeInventorySkuEntity>,
    drafts: Map<String, StockInDraft>,
    onUpdateDraft: (String, StockInDraft) -> Unit
) {
    val kitchenBlocks = remember(skus) { buildSectionBlocks(skus.filter { it.section == "KITCHEN" }) }
    val pkgBlocks = remember(skus) { buildSectionBlocks(skus.filter { it.section == "PACKAGING" }) }

    LazyColumn(
        contentPadding = PaddingValues(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        item {
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Text(
                    text = "Tap only items that arrived today. Blank/zero rows stay unchanged.",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp)
                )
            }
        }

        item { SectionHeader("SECTION A · CAFE & KITCHEN") }
        items(kitchenBlocks, key = { blockKey("si_k", it) }) { block ->
            StockInBlockView(block, drafts, onUpdateDraft)
        }

        item {
            Spacer(modifier = Modifier.height(6.dp))
            SectionHeader("SECTION B · PACKAGING")
        }
        items(pkgBlocks, key = { blockKey("si_p", it) }) { block ->
            StockInBlockView(block, drafts, onUpdateDraft)
        }
    }
}

private fun blockKey(prefix: String, block: SectionBlock): String = when (block) {
    is SectionBlock.Single -> "${prefix}_${block.sku.id}"
    is SectionBlock.Group -> "${prefix}_grp_${block.groupId}"
}

@Composable
private fun SectionHeader(title: String) {
    Text(
        text = title,
        fontSize = 11.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = 0.8.sp,
        color = CoffeeBrownPrimary,
        modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp)
    )
}

@Composable
private fun StockInBlockView(
    block: SectionBlock,
    drafts: Map<String, StockInDraft>,
    onUpdateDraft: (String, StockInDraft) -> Unit
) {
    when (block) {
        is SectionBlock.Single -> StockInSkuCard(
            sku = block.sku,
            draft = drafts[block.sku.id] ?: StockInDraft(),
            compact = false,
            onDraftChange = { onUpdateDraft(block.sku.id, it) }
        )

        is SectionBlock.Group -> {
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    block.skus.forEach { sku ->
                        Box(modifier = Modifier.weight(1f)) {
                            StockInSkuCard(
                                sku = sku,
                                draft = drafts[sku.id] ?: StockInDraft(),
                                compact = true,
                                onDraftChange = { onUpdateDraft(sku.id, it) }
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StockInSkuCard(
    sku: CafeInventorySkuEntity,
    draft: StockInDraft,
    compact: Boolean,
    onDraftChange: (StockInDraft) -> Unit
) {
    val containerColor = if (compact) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.surface
    val shape = RoundedCornerShape(if (compact) 12.dp else 16.dp)

    Surface(
        color = containerColor,
        shape = shape,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        when (sku.type) {
            "DUAL_MILK" -> {
                val newS = sku.sealed + draft.addSealed
                val newU = CafeInventoryMath.round2(sku.unsealed + draft.addUnsealed)
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(sku.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text(
                            text = "Current: ${sku.sealed} pkts · ${CafeInventoryMath.formatDecimal(sku.unsealed)} open",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(12.dp))
                                .background(MaterialTheme.colorScheme.background)
                                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(12.dp))
                                .padding(8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text("+ Sealed Pkts", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            IntStepperRow(
                                value = draft.addSealed,
                                placeholder = "0",
                                onValueChange = { onDraftChange(draft.copy(addSealed = it.coerceAtLeast(0))) },
                                step = 1
                            )
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(12.dp))
                                .background(MaterialTheme.colorScheme.background)
                                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(12.dp))
                                .padding(8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text("+ Unsealed Left", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            DecimalStepperRow(
                                value = draft.addUnsealed,
                                placeholder = "0",
                                onValueChange = { onDraftChange(draft.copy(addUnsealed = it.coerceAtLeast(0.0))) },
                                step = 0.5
                            )
                        }
                    }
                    if (draft.addSealed > 0 || draft.addUnsealed > 0.0) {
                        LivePreviewPill("Live Preview: ${sku.sealed} + ${draft.addSealed} = $newS sealed · ${CafeInventoryMath.formatDecimal(newU)} open")
                    }
                }
            }

            "GRAMS" -> {
                val newG = sku.grams + draft.addGrams
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(sku.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text("Current: ${sku.grams}g", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        QuickChip("-100g") { onDraftChange(draft.copy(addGrams = (draft.addGrams - 100).coerceAtLeast(0))) }
                        Box(modifier = Modifier.weight(1f)) {
                            NumericBoxInput(
                                text = if (draft.addGrams == 0) "" else draft.addGrams.toString(),
                                placeholder = "+ grams",
                                isDecimal = false,
                                onTextChange = { txt ->
                                    val parsed = txt.toIntOrNull() ?: 0
                                    onDraftChange(draft.copy(addGrams = parsed.coerceAtLeast(0)))
                                }
                            )
                        }
                        QuickChip("+100g") { onDraftChange(draft.copy(addGrams = draft.addGrams + 100)) }
                        QuickChip("+250g") { onDraftChange(draft.copy(addGrams = draft.addGrams + 250)) }
                        QuickChip("+500g") { onDraftChange(draft.copy(addGrams = draft.addGrams + 500)) }
                    }
                    if (draft.addGrams > 0) {
                        LivePreviewPill("${sku.grams}g + ${draft.addGrams}g = ${newG}g")
                    }
                }
            }

            "HYBRID" -> {
                val newS = sku.sealed + draft.addSealed
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(sku.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text(
                                text = "Current: ${if (sku.status == "SUFFICIENT") "Sufficient" else "Not Sufficient"} · ${sku.sealed} pkts",
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        RestockedButton(
                            restocked = draft.restocked,
                            onClick = { onDraftChange(draft.copy(restocked = !draft.restocked)) }
                        )
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("+ Sealed Pkts (optional)", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Box(modifier = Modifier.width(132.dp)) {
                            IntStepperRow(
                                value = draft.addSealed,
                                placeholder = "0",
                                onValueChange = { onDraftChange(draft.copy(addSealed = it.coerceAtLeast(0))) },
                                step = 1
                            )
                        }
                    }
                    if (draft.addSealed > 0) {
                        LivePreviewPill("${sku.sealed} + ${draft.addSealed} = $newS pkts")
                    }
                }
            }

            "STATUS" -> {
                val statusHint = when {
                    draft.restocked -> "Will set: Sufficient"
                    sku.status == "SUFFICIENT" -> "Current: Sufficient"
                    else -> "Current: Low / Order"
                }
                val hintColor = if (sku.status == "NOT_SUFFICIENT" && !draft.restocked) {
                    ErrorRed
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                }

                if (compact) {
                    Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(sku.name, fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(statusHint, fontSize = 10.sp, color = hintColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        RestockedButton(
                            restocked = draft.restocked,
                            onClick = { onDraftChange(draft.copy(restocked = !draft.restocked)) },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                } else {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(sku.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text(statusHint, fontSize = 11.sp, color = hintColor)
                        }
                        RestockedButton(
                            restocked = draft.restocked,
                            onClick = { onDraftChange(draft.copy(restocked = !draft.restocked)) }
                        )
                    }
                }
            }

            else -> { // SEALED
                val newVal = sku.sealed + draft.addSealed
                if (compact) {
                    Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(sku.name, fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            text = if (draft.addSealed > 0) "Cur: ${sku.sealed} → $newVal" else "Current: ${sku.sealed} ${sku.unit}",
                            fontSize = 11.sp,
                            fontWeight = if (draft.addSealed > 0) FontWeight.Bold else FontWeight.Normal,
                            color = if (draft.addSealed > 0) SuccessGreen else MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        IntStepperRow(
                            value = draft.addSealed,
                            placeholder = "0",
                            onValueChange = { onDraftChange(draft.copy(addSealed = it.coerceAtLeast(0))) },
                            step = 1
                        )
                    }
                } else {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(sku.name, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                text = if (draft.addSealed > 0) {
                                    "Current: ${sku.sealed} → ${sku.sealed} + ${draft.addSealed} = $newVal"
                                } else {
                                    "Current: ${sku.sealed} ${sku.unit}"
                                },
                                fontSize = 11.sp,
                                fontWeight = if (draft.addSealed > 0) FontWeight.Bold else FontWeight.Normal,
                                color = if (draft.addSealed > 0) SuccessGreen else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Box(modifier = Modifier.width(136.dp)) {
                            IntStepperRow(
                                value = draft.addSealed,
                                placeholder = "0",
                                onValueChange = { onDraftChange(draft.copy(addSealed = it.coerceAtLeast(0))) },
                                step = 1
                            )
                        }
                    }
                }
            }
        }
    }
}

// =============================================================================
// STAFF: CLOSING STOCK LIST
// =============================================================================

@Composable
private fun StaffClosingList(
    skus: List<CafeInventorySkuEntity>,
    drafts: Map<String, ClosingDraft>,
    onUpdateDraft: (String, ClosingDraft) -> Unit
) {
    val kitchenBlocks = remember(skus) { buildSectionBlocks(skus.filter { it.section == "KITCHEN" }) }
    val pkgBlocks = remember(skus) { buildSectionBlocks(skus.filter { it.section == "PACKAGING" }) }

    LazyColumn(
        contentPadding = PaddingValues(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        item {
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Text(
                    text = "Count physical remaining stock. Tap any card to confirm, or adjust with − / +.",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp)
                )
            }
        }

        item { SectionHeader("SECTION A · CAFE & KITCHEN") }
        items(kitchenBlocks, key = { blockKey("cl_k", it) }) { block ->
            ClosingBlockView(block, drafts, onUpdateDraft)
        }

        item {
            Spacer(modifier = Modifier.height(6.dp))
            SectionHeader("SECTION B · PACKAGING")
        }
        items(pkgBlocks, key = { blockKey("cl_p", it) }) { block ->
            ClosingBlockView(block, drafts, onUpdateDraft)
        }
    }
}

@Composable
private fun ClosingBlockView(
    block: SectionBlock,
    drafts: Map<String, ClosingDraft>,
    onUpdateDraft: (String, ClosingDraft) -> Unit
) {
    when (block) {
        is SectionBlock.Single -> ClosingSkuCard(
            sku = block.sku,
            draft = drafts[block.sku.id] ?: ClosingDraft(
                sealed = block.sku.sealed,
                unsealed = block.sku.unsealed,
                grams = block.sku.grams,
                status = block.sku.status,
                checked = false
            ),
            compact = false,
            onDraftChange = { onUpdateDraft(block.sku.id, it) }
        )

        is SectionBlock.Group -> {
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    block.skus.forEach { sku ->
                        Box(modifier = Modifier.weight(1f)) {
                            ClosingSkuCard(
                                sku = sku,
                                draft = drafts[sku.id] ?: ClosingDraft(
                                    sealed = sku.sealed,
                                    unsealed = sku.unsealed,
                                    grams = sku.grams,
                                    status = sku.status,
                                    checked = false
                                ),
                                compact = true,
                                onDraftChange = { onUpdateDraft(sku.id, it) }
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ClosingSkuCard(
    sku: CafeInventorySkuEntity,
    draft: ClosingDraft,
    compact: Boolean,
    onDraftChange: (ClosingDraft) -> Unit
) {
    val borderColor = if (draft.checked) SuccessGreen else MaterialTheme.colorScheme.outlineVariant
    val containerColor = if (compact) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.surface
    val prefix = if (draft.checked) "✓ " else "• "

    Surface(
        color = containerColor,
        shape = RoundedCornerShape(if (compact) 12.dp else 16.dp),
        border = BorderStroke(if (draft.checked) 1.5.dp else 1.dp, borderColor),
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onDraftChange(draft.copy(checked = !draft.checked)) }
    ) {
        when (sku.type) {
            "DUAL_MILK" -> {
                val used = sku.sealed - draft.sealed
                val higher = draft.sealed > sku.sealed
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("$prefix${sku.name}", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text(
                            text = "Expected: ${sku.sealed} · ${CafeInventoryMath.formatDecimal(sku.unsealed)} open",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(12.dp))
                                .background(MaterialTheme.colorScheme.background)
                                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(12.dp))
                                .padding(8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text("Sealed Left", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            IntStepperRow(
                                value = draft.sealed,
                                placeholder = "0",
                                onValueChange = { onDraftChange(draft.copy(sealed = it.coerceAtLeast(0), checked = true)) },
                                step = 1,
                                showZero = true
                            )
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(12.dp))
                                .background(MaterialTheme.colorScheme.background)
                                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(12.dp))
                                .padding(8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text("Unsealed Left", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            DecimalStepperRow(
                                value = draft.unsealed,
                                placeholder = "0",
                                onValueChange = { onDraftChange(draft.copy(unsealed = it.coerceAtLeast(0.0), checked = true)) },
                                step = 0.5,
                                showZero = true
                            )
                        }
                    }
                    Text(
                        text = if (higher) {
                            "⚠ Entered (${draft.sealed}) > Expected (${sku.sealed}) — verify count"
                        } else {
                            "Used Today: $used sealed pkts"
                        },
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (higher) WarningAmber else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            "GRAMS" -> {
                val used = sku.grams - draft.grams
                val higher = draft.grams > sku.grams
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("$prefix${sku.name}", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text("Expected: ${sku.grams}g", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        QuickChip("-250g") { onDraftChange(draft.copy(grams = (draft.grams - 250).coerceAtLeast(0), checked = true)) }
                        QuickChip("-100g") { onDraftChange(draft.copy(grams = (draft.grams - 100).coerceAtLeast(0), checked = true)) }
                        Box(modifier = Modifier.weight(1f)) {
                            NumericBoxInput(
                                text = draft.grams.toString(),
                                placeholder = "0",
                                isDecimal = false,
                                onTextChange = { txt ->
                                    val parsed = txt.toIntOrNull() ?: 0
                                    onDraftChange(draft.copy(grams = parsed.coerceAtLeast(0), checked = true))
                                }
                            )
                        }
                        QuickChip("+100g") { onDraftChange(draft.copy(grams = draft.grams + 100, checked = true)) }
                        QuickChip("+250g") { onDraftChange(draft.copy(grams = draft.grams + 250, checked = true)) }
                    }
                    Text(
                        text = if (higher) {
                            "⚠ Entered (${draft.grams}g) > Expected (${sku.grams}g) — verify count"
                        } else {
                            "Used Today: ${used}g"
                        },
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (higher) WarningAmber else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            "HYBRID" -> {
                val used = sku.sealed - draft.sealed
                val higher = draft.sealed > sku.sealed
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("$prefix${sku.name}", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text("Expected: ${sku.sealed} pkts", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        StatusTwoPillToggle(
                            status = draft.status,
                            lowLabel = "Low",
                            onSelect = { onDraftChange(draft.copy(status = it, checked = true)) }
                        )
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (higher) "⚠ > Expected (${sku.sealed})" else "Sealed Pkts Left (Used: $used)",
                            fontSize = 11.sp,
                            fontWeight = if (higher) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (higher) WarningAmber else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Box(modifier = Modifier.width(132.dp)) {
                            IntStepperRow(
                                value = draft.sealed,
                                placeholder = "0",
                                onValueChange = { onDraftChange(draft.copy(sealed = it.coerceAtLeast(0), checked = true)) },
                                step = 1,
                                showZero = true
                            )
                        }
                    }
                }
            }

            "STATUS" -> {
                if (compact) {
                    Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = "$prefix${sku.name}",
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        StatusTwoPillToggle(
                            status = draft.status,
                            lowLabel = "Order",
                            onSelect = { onDraftChange(draft.copy(status = it, checked = true)) },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                } else {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "$prefix${sku.name}",
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            modifier = Modifier.weight(1f).padding(end = 8.dp)
                        )
                        StatusTwoPillToggle(
                            status = draft.status,
                            lowLabel = "Order",
                            onSelect = { onDraftChange(draft.copy(status = it, checked = true)) }
                        )
                    }
                }
            }

            else -> { // SEALED
                val used = sku.sealed - draft.sealed
                val higher = draft.sealed > sku.sealed
                if (compact) {
                    Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("$prefix${sku.name}", fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            text = if (higher) "⚠ > Exp (${sku.sealed})" else "Exp: ${sku.sealed} · Used: $used",
                            fontSize = 11.sp,
                            color = if (higher) WarningAmber else MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        IntStepperRow(
                            value = draft.sealed,
                            placeholder = "0",
                            onValueChange = { onDraftChange(draft.copy(sealed = it.coerceAtLeast(0), checked = true)) },
                            step = 1,
                            showZero = true
                        )
                    }
                } else {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text("$prefix${sku.name}", fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                text = if (higher) {
                                    "⚠ Entered (${draft.sealed}) > Expected (${sku.sealed}) — verify count"
                                } else {
                                    "Expected: ${sku.sealed} · Used Today: $used"
                                },
                                fontSize = 11.sp,
                                color = if (higher) WarningAmber else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Box(modifier = Modifier.width(136.dp)) {
                            IntStepperRow(
                                value = draft.sealed,
                                placeholder = "0",
                                onValueChange = { onDraftChange(draft.copy(sealed = it.coerceAtLeast(0), checked = true)) },
                                step = 1,
                                showZero = true
                            )
                        }
                    }
                }
            }
        }
    }
}

// =============================================================================
// ADMIN: 5-SECOND GLANCE DASHBOARD & AUDIT HISTORY
// =============================================================================

@Composable
private fun AdminOverviewList(
    skus: List<CafeInventorySkuEntity>,
    filter: AdminInventoryFilter,
    todayDateKey: String,
    onSelectFilter: (AdminInventoryFilter) -> Unit,
    onCopyOrderList: () -> Unit,
    onEditThreshold: (CafeInventorySkuEntity) -> Unit
) {
    val lowItems = remember(skus) { skus.filter { CafeInventoryMath.isLow(it) } }
    val suffItems = remember(skus) { skus.filter { !CafeInventoryMath.isLow(it) } }

    val filteredSkus = remember(skus, lowItems, suffItems, filter) {
        when (filter) {
            AdminInventoryFilter.ALL -> skus
            AdminInventoryFilter.TO_ORDER -> lowItems
            AdminInventoryFilter.SUFFICIENT -> suffItems
            AdminInventoryFilter.KITCHEN -> skus.filter { it.section == "KITCHEN" }
            AdminInventoryFilter.PACKAGING -> skus.filter { it.section == "PACKAGING" }
        }
    }

    LazyColumn(
        contentPadding = PaddingValues(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        // Top "To Order" Summary Card
        item {
            Surface(
                color = ErrorRed.copy(alpha = 0.08f),
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.5.dp, ErrorRed)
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
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(
                                text = "TO ORDER RIGHT NOW (${lowItems.size})",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = ErrorRed
                            )
                            Text(
                                text = "Auto-flagged below min level or Not Sufficient",
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Button(
                            onClick = onCopyOrderList,
                            colors = ButtonDefaults.buttonColors(containerColor = ErrorRed),
                            shape = RoundedCornerShape(10.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(14.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Copy Order List", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    if (lowItems.isEmpty()) {
                        Text(
                            text = "All ${skus.size} SKUs are stocked above threshold!",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = SuccessGreen
                        )
                    } else {
                        val scrollState = rememberScrollState()
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(scrollState),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            lowItems.forEach { s ->
                                val qtyLabel = when (s.type) {
                                    "STATUS" -> "Low"
                                    "GRAMS" -> "${s.grams}g"
                                    else -> "${s.sealed} left"
                                }
                                Surface(
                                    color = MaterialTheme.colorScheme.surface,
                                    shape = RoundedCornerShape(8.dp),
                                    border = BorderStroke(1.dp, ErrorRed)
                                ) {
                                    Text(
                                        text = "${s.name} ($qtyLabel)",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = ErrorRed,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Quick Filter Pills
        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                FilterChipPill("All (${skus.size})", filter == AdminInventoryFilter.ALL) {
                    onSelectFilter(AdminInventoryFilter.ALL)
                }
                FilterChipPill("To Order (${lowItems.size})", filter == AdminInventoryFilter.TO_ORDER) {
                    onSelectFilter(AdminInventoryFilter.TO_ORDER)
                }
                FilterChipPill("Sufficient (${suffItems.size})", filter == AdminInventoryFilter.SUFFICIENT) {
                    onSelectFilter(AdminInventoryFilter.SUFFICIENT)
                }
                FilterChipPill("Kitchen", filter == AdminInventoryFilter.KITCHEN) {
                    onSelectFilter(AdminInventoryFilter.KITCHEN)
                }
                FilterChipPill("Packaging", filter == AdminInventoryFilter.PACKAGING) {
                    onSelectFilter(AdminInventoryFilter.PACKAGING)
                }
            }
        }

        // Strict Two-Row Stock Cards
        items(filteredSkus, key = { it.id }) { sku ->
            val low = CafeInventoryMath.isLow(sku)
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, if (low) ErrorRed else MaterialTheme.colorScheme.outlineVariant)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    // Row 1: SKU Name (left) | Bold Stock Left / Status Pill (right)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = sku.name,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f).padding(end = 8.dp)
                        )
                        when (sku.type) {
                            "GRAMS" -> Text(
                                text = "${sku.grams} g",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (low) ErrorRed else SuccessGreen
                            )

                            "STATUS" -> Surface(
                                color = if (low) ErrorRed else SuccessGreen,
                                shape = RoundedCornerShape(999.dp)
                            ) {
                                Text(
                                    text = if (low) "Order" else "Sufficient",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp)
                                )
                            }

                            "HYBRID" -> Text(
                                text = "${if (sku.status == "NOT_SUFFICIENT") "Order" else "Sufficient"} · ${sku.sealed} pkts",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (low) ErrorRed else SuccessGreen
                            )

                            else -> Text(
                                text = "${sku.sealed} ${sku.unit}",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (low) ErrorRed else SuccessGreen
                            )
                        }
                    }

                    // Row 2: Muted secondary info | ⚙ Min X edit icon (Admin only)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        val isUpdatedToday = sku.updatedAt > 0L && formatDateKey(sku.updatedAt) == todayDateKey
                        val displayUsedToday = if (isUpdatedToday) sku.usedToday.toInt().coerceAtLeast(0) else 0
                        val updatedStr = formatHHMM(sku.updatedAt)
                        val row2Left = when (sku.type) {
                            "DUAL_MILK" -> "Unsealed: ${CafeInventoryMath.formatDecimal(sku.unsealed)} · Used today: $displayUsedToday"
                            "STATUS" -> "Status check · Updated: $updatedStr"
                            "GRAMS" -> "Used today: ${displayUsedToday}g · Updated: $updatedStr"
                            else -> "Used today: $displayUsedToday · Updated: $updatedStr"
                        }
                        Text(
                            text = row2Left,
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f).padding(end = 8.dp)
                        )

                        if (sku.type != "STATUS") {
                            Surface(
                                onClick = { onEditThreshold(sku) },
                                color = MaterialTheme.colorScheme.background,
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Settings,
                                        contentDescription = "Edit Min Threshold",
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(12.dp)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = "Min ${sku.minThreshold.toInt()}${if (sku.type == "GRAMS") "g" else ""}",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                        } else {
                            Text(
                                text = if (sku.section == "KITCHEN") "Kitchen" else "Pkg",
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FilterChipPill(label: String, selected: Boolean, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        color = if (selected) CoffeeBrownPrimary else MaterialTheme.colorScheme.surface,
        contentColor = if (selected) Color.White else MaterialTheme.colorScheme.onSurface,
        shape = RoundedCornerShape(999.dp),
        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Text(
            text = label,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
        )
    }
}

@Composable
private fun AdminHistoryList(logs: List<CafeInventoryLogEntity>) {
    LazyColumn(
        contentPadding = PaddingValues(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        item {
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Text(
                    text = "Audit trail of Stock In, Closing Counts, and Daily Usage.",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp)
                )
            }
        }

        if (logs.isEmpty()) {
            item {
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Text(
                        text = "No Stock In or Closing Stock logs recorded yet.",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        textAlign = TextAlign.Center
                    )
                }
            }
        } else {
            items(logs.size, key = { logs[it].id }) { index ->
                val log = logs[index]
                var expanded by remember(log.id) { mutableStateOf(index == 0) }
                val entries = remember(log.entriesJson) { CafeInventoryMath.decodeLogEntries(log.entriesJson) }
                val typeLabel = if (log.eventType == "STOCK_IN") "Stock In" else "Closing Check"

                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { expanded = !expanded }
                            .padding(14.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "$typeLabel · ${formatLogTimestamp(log.timestamp)}",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "By ${log.actorName}",
                                    fontSize = 11.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Surface(
                                    color = MaterialTheme.colorScheme.background,
                                    shape = RoundedCornerShape(6.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                                ) {
                                    Text(
                                        text = "${entries.size} items",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                }
                                Icon(
                                    imageVector = if (expanded) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown,
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }

                        AnimatedVisibility(visible = expanded) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                entries.forEach { entry ->
                                    Column {
                                        Text(entry.name, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                        Text(
                                            text = entry.detail,
                                            fontSize = 11.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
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
}

// =============================================================================
// REUSABLE THUMB-FRIENDLY INPUT CONTROLS & THRESHOLD DIALOG
// =============================================================================

@Composable
private fun IntStepperRow(
    value: Int,
    placeholder: String,
    onValueChange: (Int) -> Unit,
    step: Int = 1,
    showZero: Boolean = false
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        StepperButton("−") { onValueChange((value - step).coerceAtLeast(0)) }
        Box(modifier = Modifier.weight(1f)) {
            NumericBoxInput(
                text = if (value == 0 && !showZero) "" else value.toString(),
                placeholder = placeholder,
                isDecimal = false,
                onTextChange = { txt ->
                    val parsed = txt.toIntOrNull() ?: 0
                    onValueChange(parsed.coerceAtLeast(0))
                }
            )
        }
        StepperButton("+") { onValueChange(value + step) }
    }
}

@Composable
private fun DecimalStepperRow(
    value: Double,
    placeholder: String,
    onValueChange: (Double) -> Unit,
    step: Double = 0.5,
    showZero: Boolean = false
) {
    val formatted = if (value == 0.0 && !showZero) "" else CafeInventoryMath.formatDecimal(value)
    var textState by remember { mutableStateOf(formatted) }
    LaunchedEffect(value, showZero) {
        val parsedLocal = textState.toDoubleOrNull()?.let { CafeInventoryMath.round2(it.coerceAtLeast(0.0)) }
        val target = CafeInventoryMath.round2(value)
        val keepLocal = (parsedLocal == target) || (textState.isEmpty() && target == 0.0)
        if (!keepLocal) {
            textState = formatted
        }
    }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        StepperButton("−") {
            val next = CafeInventoryMath.round2((value - step).coerceAtLeast(0.0))
            textState = if (next == 0.0 && !showZero) "" else CafeInventoryMath.formatDecimal(next)
            onValueChange(next)
        }
        Box(modifier = Modifier.weight(1f)) {
            NumericBoxInput(
                text = textState,
                placeholder = placeholder,
                isDecimal = true,
                onTextChange = { txt ->
                    val dotIdx = txt.indexOf('.')
                    val normalized = if (dotIdx >= 0) {
                        txt.substring(0, dotIdx + 1) + txt.substring(dotIdx + 1).replace(".", "")
                    } else {
                        txt
                    }
                    textState = normalized
                    val parsed = normalized.toDoubleOrNull() ?: 0.0
                    onValueChange(CafeInventoryMath.round2(parsed.coerceAtLeast(0.0)))
                }
            )
        }
        StepperButton("+") {
            val next = CafeInventoryMath.round2(value + step)
            textState = CafeInventoryMath.formatDecimal(next)
            onValueChange(next)
        }
    }
}

@Composable
private fun StepperButton(symbol: String, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        color = MaterialTheme.colorScheme.background,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.size(36.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(symbol, fontWeight = FontWeight.Bold, fontSize = 16.sp)
        }
    }
}

@Composable
private fun NumericBoxInput(
    text: String,
    placeholder: String,
    isDecimal: Boolean,
    onTextChange: (String) -> Unit
) {
    val keyboardType = if (isDecimal) KeyboardType.Decimal else KeyboardType.Number
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(36.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(MaterialTheme.colorScheme.background)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(10.dp))
            .padding(horizontal = 4.dp),
        contentAlignment = Alignment.Center
    ) {
        if (text.isEmpty()) {
            Text(
                text = placeholder,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f),
                textAlign = TextAlign.Center
            )
        }
        BasicTextField(
            value = text,
            onValueChange = { raw ->
                val filtered = if (isDecimal) {
                    raw.filter { it.isDigit() || it == '.' }
                } else {
                    raw.filter { it.isDigit() }
                }
                onTextChange(filtered)
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
            textStyle = TextStyle(
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = TextAlign.Center
            ),
            cursorBrush = SolidColor(CoffeeBrownPrimary),
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
private fun QuickChip(label: String, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        color = MaterialTheme.colorScheme.background,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.height(36.dp)
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 8.dp)) {
            Text(label, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun LivePreviewPill(text: String) {
    Surface(
        color = SuccessGreen.copy(alpha = 0.14f),
        shape = RoundedCornerShape(8.dp)
    ) {
        Text(
            text = text,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = SuccessGreen,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 5.dp)
        )
    }
}

@Composable
private fun RestockedButton(
    restocked: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        onClick = onClick,
        color = if (restocked) SuccessGreen else MaterialTheme.colorScheme.background,
        contentColor = if (restocked) Color.White else MaterialTheme.colorScheme.onSurface,
        shape = RoundedCornerShape(10.dp),
        border = if (restocked) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.height(36.dp)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier.padding(horizontal = 12.dp)
        ) {
            if (restocked) {
                Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(14.dp))
                Spacer(modifier = Modifier.width(4.dp))
            }
            Text(
                text = if (restocked) "Restocked" else "Restocked",
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold
            )
        }
    }
}

@Composable
private fun StatusTwoPillToggle(
    status: String,
    lowLabel: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val isSuff = status == "SUFFICIENT"
    Row(
        modifier = modifier
            .height(36.dp)
            .clip(RoundedCornerShape(10.dp))
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(10.dp))
    ) {
        Box(
            modifier = Modifier
                .weight(1f, fill = false)
                .background(if (isSuff) SuccessGreen else MaterialTheme.colorScheme.surface)
                .clickable { onSelect("SUFFICIENT") }
                .padding(horizontal = 10.dp, vertical = 8.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = "Sufficient",
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = if (isSuff) Color.White else MaterialTheme.colorScheme.onSurface
            )
        }
        Box(
            modifier = Modifier
                .weight(1f, fill = false)
                .background(if (!isSuff) ErrorRed else MaterialTheme.colorScheme.surface)
                .clickable { onSelect("NOT_SUFFICIENT") }
                .padding(horizontal = 10.dp, vertical = 8.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = lowLabel,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = if (!isSuff) Color.White else MaterialTheme.colorScheme.onSurface
            )
        }
    }
}

@Composable
private fun ThresholdEditDialog(
    sku: CafeInventorySkuEntity,
    onDismiss: () -> Unit,
    onSave: (Double) -> Unit
) {
    val step = if (sku.type == "GRAMS") 100 else 1
    var valueText by remember(sku.id) { mutableStateOf(sku.minThreshold.toInt().toString()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text("${sku.name} — Min Reorder", fontWeight = FontWeight.Bold, fontSize = 16.sp)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Flag \"To Order\" when ${sku.name} is at or below this ${if (sku.type == "GRAMS") "gram weight" else "packet count"}:",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = {
                            val cur = valueText.toIntOrNull() ?: 0
                            valueText = (cur - step).coerceAtLeast(0).toString()
                        },
                        modifier = Modifier.size(44.dp),
                        contentPadding = PaddingValues(0.dp)
                    ) {
                        Text("−", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    }
                    OutlinedTextField(
                        value = valueText,
                        onValueChange = { raw -> valueText = raw.filter { it.isDigit() } },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedButton(
                        onClick = {
                            val cur = valueText.toIntOrNull() ?: 0
                            valueText = (cur + step).toString()
                        },
                        modifier = Modifier.size(44.dp),
                        contentPadding = PaddingValues(0.dp)
                    ) {
                        Text("+", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave((valueText.toDoubleOrNull() ?: 0.0).coerceAtLeast(0.0)) },
                colors = ButtonDefaults.buttonColors(containerColor = CoffeeBrownPrimary)
            ) {
                Text("Save Threshold")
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
private fun AddCafeSkuDialog(
    existingNames: Set<String>,
    onDismiss: () -> Unit,
    onSave: (name: String, section: String, type: String, unit: String, minThreshold: Double) -> Unit
) {
    var nameText by remember { mutableStateOf("") }
    var section by remember { mutableStateOf("KITCHEN") }
    var type by remember { mutableStateOf("SEALED") }
    var unitText by remember { mutableStateOf("pkts") }
    var minText by remember { mutableStateOf("1") }
    var showError by remember { mutableStateOf(false) }

    val trimmed = nameText.trim()
    val isDuplicate = trimmed.isNotEmpty() && trimmed.lowercase() in existingNames
    val errorMsg = when {
        showError && trimmed.isBlank() -> "Enter item name"
        showError && isDuplicate -> "Item already exists"
        else -> null
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text("Add Inventory Item", fontWeight = FontWeight.Bold, fontSize = 16.sp)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = nameText,
                    onValueChange = {
                        nameText = it
                        showError = false
                    },
                    label = { Text("Item Name") },
                    placeholder = { Text("e.g. Fries Packet") },
                    singleLine = true,
                    isError = errorMsg != null,
                    supportingText = errorMsg?.let { msg ->
                        { Text(msg, color = ErrorRed, fontSize = 11.sp) }
                    },
                    modifier = Modifier.fillMaxWidth()
                )

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Section",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChipPill("Kitchen", section == "KITCHEN") { section = "KITCHEN" }
                        FilterChipPill("Packaging", section == "PACKAGING") { section = "PACKAGING" }
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Tracking Type",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChipPill("Count", type == "SEALED") {
                            type = "SEALED"
                            if (minText == "250" || minText.isBlank()) minText = "1"
                        }
                        FilterChipPill("Grams", type == "GRAMS") {
                            type = "GRAMS"
                            if (minText == "1" || minText.isBlank()) minText = "250"
                        }
                        FilterChipPill("Status", type == "STATUS") {
                            type = "STATUS"
                        }
                    }
                }

                if (type == "SEALED") {
                    OutlinedTextField(
                        value = unitText,
                        onValueChange = { unitText = it },
                        label = { Text("Unit (e.g. pkts, btls, jars, rolls)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                if (type != "STATUS") {
                    val unitLabel = if (type == "GRAMS") "g" else unitText.trim().ifBlank { "pkts" }
                    OutlinedTextField(
                        value = minText,
                        onValueChange = { raw -> minText = raw.filter { it.isDigit() } },
                        label = { Text("Min Reorder ($unitLabel)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (trimmed.isBlank() || isDuplicate) {
                        showError = true
                    } else {
                        val finalUnit = when (type) {
                            "SEALED" -> unitText.trim().ifBlank { "pkts" }
                            "GRAMS" -> "g"
                            else -> ""
                        }
                        val finalMin = if (type == "STATUS") {
                            0.0
                        } else {
                            (minText.toDoubleOrNull() ?: 0.0).coerceAtLeast(0.0)
                        }
                        onSave(trimmed, section, type, finalUnit, finalMin)
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = CoffeeBrownPrimary)
            ) {
                Text("Add Item")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}
