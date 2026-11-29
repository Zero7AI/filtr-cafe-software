package com.example.ui

import com.example.data.entity.KitchenInventoryEntryEntity
import com.example.data.entity.KitchenInventoryItemEntity
import com.example.data.entity.KitchenInventoryShiftEntity
import com.example.domain.kitchen.KitchenInternalUsageEntry
import com.example.domain.kitchen.KitchenReorderRecommendation
import com.example.domain.kitchen.KitchenSection
import com.example.domain.kitchen.KitchenShiftType
import com.example.domain.kitchen.KitchenStockStatus
import com.example.domain.kitchen.KitchenVarianceRow

data class KitchenSectionProgress(
    val section: KitchenSection,
    val totalItems: Int,
    val checkedItems: Int,
    val lowStockCount: Int,
    val outOfStockCount: Int
) {
    val isPending: Boolean get() = totalItems > 0 && checkedItems < totalItems
    val isCompleted: Boolean get() = totalItems > 0 && checkedItems >= totalItems
}

data class KitchenStockInEvent(
    val id: String,
    val orderId: String,
    val timestamp: Long,
    val dateKey: String,
    val dateTimeLabel: String,
    val kitchenItemId: String,
    val itemName: String,
    val iconEmoji: String,
    val supplierName: String,
    val rawQty: Double,
    val rawUnit: String,
    val addedQty: Double,
    val addedPacks: Double,
    val packLabel: String,
    val displaySummary: String
)

data class KitchenInventoryDashboardSummary(
    val dateKey: String,
    val formattedDate: String,
    val staffName: String,
    val totalActiveItems: Int,
    val openingShift: KitchenInventoryShiftEntity?,
    val closingShift: KitchenInventoryShiftEntity?,
    val openingCheckedCount: Int,
    val closingCheckedCount: Int,
    val lowStockCount: Int,
    val outOfStockCount: Int,
    val openingPendingSections: List<KitchenSection>,
    val closingPendingSections: List<KitchenSection>,
    val reorderList: List<KitchenReorderRecommendation>,
    val varianceRows: List<KitchenVarianceRow>,
    val carryoverFromDate: String? = null,
    val stockInCountToday: Int = 0,
    val internalUsageCountToday: Int = 0,
    val internalEntriesToday: List<KitchenInternalUsageEntry> = emptyList(),
    val stockInEventsToday: List<KitchenStockInEvent> = emptyList(),
    val recentStockInEvents: List<KitchenStockInEvent> = emptyList()
) {
    val activeShiftProgressPercent: Int
        get() {
            if (totalActiveItems <= 0) return 0
            val checked = maxOf(openingCheckedCount, closingCheckedCount)
            return ((checked * 100) / totalActiveItems).coerceIn(0, 100)
        }
}

sealed class KitchenInventoryViewRoute {
    data object Dashboard : KitchenInventoryViewRoute()
    data class ShiftOverview(val shiftType: KitchenShiftType) : KitchenInventoryViewRoute()
    data class SectionCounting(
        val shiftType: KitchenShiftType,
        val sectionId: String?,
        val selectedItemId: String? = null
    ) : KitchenInventoryViewRoute()
    data class ShiftSubmittedConfirmation(val shiftType: KitchenShiftType) : KitchenInventoryViewRoute()
    data object ManagerHub : KitchenInventoryViewRoute()
}
