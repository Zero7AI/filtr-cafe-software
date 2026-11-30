package com.example.domain.kitchen

import com.example.data.entity.KitchenInventoryEntryEntity
import com.example.data.entity.KitchenInventoryItemEntity
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.round

enum class KitchenTrackingType(val id: String, val label: String) {
    PACKET("PACKET", "Packet"),
    WEIGHT("WEIGHT", "Weight")
}

data class KitchenBalanceV2(
    val skuId: String,
    val skuName: String,
    val trackingType: KitchenTrackingType,
    val sealedQty: Int = 0,
    val unsealedQty: Int = 0, // 0 or 1 ONLY for PACKET
    val weightQty: Double = 0.0, // in base unit for WEIGHT
    val unitLabel: String = "pcs",
    val updatedAt: Long = 0L,
    val updatedBy: String = "System"
) {
    val totalPackets: Int
        get() = if (trackingType == KitchenTrackingType.PACKET) {
            max(0, sealedQty) + (if (unsealedQty > 0) 1 else 0)
        } else {
            0
        }
}

data class KitchenStockInTxV2(
    val id: String,
    val idempotencyKey: String,
    val skuId: String,
    val skuName: String,
    val businessDate: String,
    val trackingType: KitchenTrackingType,
    val sealedReceived: Int = 0,
    val unsealedReceived: Int = 0, // 0 or 1
    val weightReceived: Double = 0.0,
    val unitLabel: String = "pcs",
    val supplierName: String = "",
    val staffName: String = "Staff",
    val timestamp: Long = 0L
)

enum class KitchenClosingStatus(val id: String) {
    DRAFT("DRAFT"),
    FINAL("FINAL")
}

data class KitchenClosingRecordV2(
    val id: String,
    val idempotencyKey: String,
    val skuId: String,
    val skuName: String,
    val businessDate: String,
    val trackingType: KitchenTrackingType,
    val status: KitchenClosingStatus,
    val openingSealed: Int = 0,
    val openingUnsealed: Int = 0,
    val openingWeight: Double = 0.0,
    val receivedSealed: Int = 0,
    val receivedUnsealed: Int = 0,
    val receivedWeight: Double = 0.0,
    val availableSealed: Int = 0,
    val availableUnsealed: Int = 0,
    val availableWeight: Double = 0.0,
    val closingSealed: Int = 0,
    val closingUnsealed: Int = 0,
    val closingWeight: Double = 0.0,
    val consumption: Double = 0.0,
    val staffName: String = "Staff",
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L
)

enum class KitchenAuditActionType(val id: String) {
    STOCK_IN("STOCK_IN"),
    DAILY_CLOSING("DAILY_CLOSING"),
    ADMIN_CORRECTION("ADMIN_CORRECTION")
}

data class KitchenAuditEntryV2(
    val id: String,
    val idempotencyKey: String,
    val skuId: String,
    val skuName: String,
    val businessDate: String,
    val actionType: KitchenAuditActionType,
    val previousBalance: KitchenBalanceV2,
    val newBalance: KitchenBalanceV2,
    val deltaSummary: String,
    val reason: String,
    val actorName: String,
    val actorRole: String, // STAFF or ADMIN
    val timestamp: Long
)

data class KitchenV2DailyRow(
    val item: KitchenInventoryItemEntity,
    val trackingType: KitchenTrackingType,
    val currentBalance: KitchenBalanceV2,
    val openingBalance: KitchenBalanceV2,
    val receivedSealed: Int,
    val receivedUnsealed: Int,
    val receivedWeight: Double,
    val availableSealed: Int,
    val availableUnsealed: Int,
    val availableWeight: Double,
    val closingRecord: KitchenClosingRecordV2?,
    val consumptionQty: Double?,
    val isLowStock: Boolean
)

data class DailyClosingV2Submission(
    val item: KitchenInventoryItemEntity,
    val closingSealed: Int = 0,
    val hasUnsealed: Boolean = false,
    val closingWeight: Double = 0.0
)

data class StockInBatchItemV2(
    val item: KitchenInventoryItemEntity,
    val sealedReceived: Int = 0,
    val weightReceived: Double = 0.0,
    val inputUnit: String = ""
)

/**
 * Deterministic domain rules for FILTR Coffee Kitchen Inventory V2.
 * Mirrors web/lib/domain/kitchen-ledger.ts across Web and Android.
 */
object KitchenInventoryLedger {

    private fun round2(value: Double): Double = round(value * 100.0) / 100.0

    fun getTrackingType(countingMode: String): KitchenTrackingType {
        return if (KitchenCountingMode.fromId(countingMode).usesSealedOpened) {
            KitchenTrackingType.PACKET
        } else {
            KitchenTrackingType.WEIGHT
        }
    }

    fun createEmptyBalance(
        item: KitchenInventoryItemEntity,
        now: Long = System.currentTimeMillis()
    ): KitchenBalanceV2 {
        return KitchenBalanceV2(
            skuId = item.id,
            skuName = item.name,
            trackingType = getTrackingType(item.countingMode),
            sealedQty = 0,
            unsealedQty = 0,
            weightQty = 0.0,
            unitLabel = item.unitLabel.ifBlank { "pcs" },
            updatedAt = now,
            updatedBy = "System"
        )
    }

    fun balanceFromLegacyEntry(
        item: KitchenInventoryItemEntity,
        entry: KitchenInventoryEntryEntity
    ): KitchenBalanceV2 {
        val trackingType = getTrackingType(item.countingMode)
        if (trackingType == KitchenTrackingType.PACKET) {
            val sealed = entry.sealedQty.coerceAtLeast(0)
            val hasUnsealed = entry.openedQty > 0 && entry.openedRemainingQty > 0.001
            return KitchenBalanceV2(
                skuId = item.id,
                skuName = item.name,
                trackingType = KitchenTrackingType.PACKET,
                sealedQty = sealed,
                unsealedQty = if (hasUnsealed) 1 else 0,
                weightQty = 0.0,
                unitLabel = item.unitLabel.ifBlank { "pcs" },
                updatedAt = if (entry.checkedAt > 0L) entry.checkedAt else System.currentTimeMillis(),
                updatedBy = entry.checkedBy.ifBlank { "Carry Forward" }
            )
        }
        return KitchenBalanceV2(
            skuId = item.id,
            skuName = item.name,
            trackingType = KitchenTrackingType.WEIGHT,
            sealedQty = 0,
            unsealedQty = 0,
            weightQty = round2(entry.totalUsableQty.coerceAtLeast(0.0)),
            unitLabel = item.unitLabel.ifBlank { "g" },
            updatedAt = if (entry.checkedAt > 0L) entry.checkedAt else System.currentTimeMillis(),
            updatedBy = entry.checkedBy.ifBlank { "Carry Forward" }
        )
    }

    fun normalizeReceivedWeight(qty: Double, inputUnit: String?, baseUnit: String): Double {
        if (qty.isNaN() || qty.isInfinite() || qty <= 0.0) return 0.0
        val inU = (inputUnit ?: baseUnit).trim().lowercase()
        val baseU = baseUnit.trim().lowercase()
        if ((baseU == "g" || baseU == "gm" || baseU == "grams") && inU == "kg") {
            return round2(qty * 1000.0)
        }
        if (baseU == "kg" && (inU == "g" || inU == "gm" || inU == "grams")) {
            return round2(qty / 1000.0)
        }
        if (baseU == "ml" && inU == "l") {
            return round2(qty * 1000.0)
        }
        if (baseU == "l" && inU == "ml") {
            return round2(qty / 1000.0)
        }
        return round2(qty)
    }

    data class StockInOutcome(
        val nextBalance: KitchenBalanceV2,
        val addedSealed: Int = 0,
        val addedUnsealed: Int = 0,
        val addedWeight: Double = 0.0,
        val error: String? = null
    )

    fun applyStockIn(
        current: KitchenBalanceV2,
        sealedReceived: Int = 0,
        unsealedReceived: Int = 0,
        weightReceived: Double = 0.0,
        inputUnit: String? = null,
        actorName: String = "Staff",
        timestamp: Long = System.currentTimeMillis()
    ): StockInOutcome {
        if (current.trackingType == KitchenTrackingType.PACKET) {
            if (sealedReceived < 0) {
                return StockInOutcome(current, error = "Sealed packets received cannot be negative.")
            }
            if (unsealedReceived != 0 && unsealedReceived != 1) {
                return StockInOutcome(current, error = "Unsealed packets received can only be 0 or 1.")
            }
            if (sealedReceived == 0 && unsealedReceived == 0) {
                return StockInOutcome(current, error = "Enter at least 1 sealed or unsealed packet received.")
            }
            // Enforce max ONE unsealed packet per SKU and NEVER overwrite existing unsealed packet
            val nextSealed = max(0, current.sealedQty) + sealedReceived
            val nextUnsealed = if (current.unsealedQty == 1 || unsealedReceived == 1) 1 else 0
            return StockInOutcome(
                nextBalance = current.copy(
                    sealedQty = nextSealed,
                    unsealedQty = nextUnsealed,
                    weightQty = 0.0,
                    updatedAt = timestamp,
                    updatedBy = actorName
                ),
                addedSealed = sealedReceived,
                addedUnsealed = unsealedReceived
            )
        }

        if (weightReceived.isNaN() || weightReceived.isInfinite() || weightReceived <= 0.0) {
            return StockInOutcome(current, error = "Received weight must be greater than 0.")
        }
        val normalized = normalizeReceivedWeight(weightReceived, inputUnit, current.unitLabel)
        if (normalized <= 0.0) {
            return StockInOutcome(current, error = "Received weight must be greater than 0.")
        }
        return StockInOutcome(
            nextBalance = current.copy(
                sealedQty = 0,
                unsealedQty = 0,
                weightQty = round2(max(0.0, current.weightQty) + normalized),
                updatedAt = timestamp,
                updatedBy = actorName
            ),
            addedWeight = normalized
        )
    }

    data class DailyClosingOutcome(
        val availableSealed: Int = 0,
        val availableUnsealed: Int = 0,
        val availableWeight: Double = 0.0,
        val closingSealed: Int = 0,
        val closingUnsealed: Int = 0,
        val closingWeight: Double = 0.0,
        val consumption: Double = 0.0,
        val nextBalance: KitchenBalanceV2,
        val error: String? = null
    )

    fun computeDailyClosing(
        opening: KitchenBalanceV2,
        receivedSealed: Int = 0,
        receivedUnsealed: Int = 0,
        receivedWeight: Double = 0.0,
        closingSealed: Int = 0,
        hasUnsealed: Boolean = false,
        closingWeight: Double = 0.0,
        allowExceedAvailable: Boolean = false,
        actorName: String = "Staff",
        timestamp: Long = System.currentTimeMillis()
    ): DailyClosingOutcome {
        if (opening.trackingType == KitchenTrackingType.PACKET) {
            val openSealed = max(0, opening.sealedQty)
            val openUnsealed = if (opening.unsealedQty > 0) 1 else 0
            val availSealed = openSealed + max(0, receivedSealed)
            val availUnsealed = if (openUnsealed == 1 || receivedUnsealed == 1) 1 else 0
            val availTotal = availSealed + availUnsealed

            if (closingSealed < 0) {
                return DailyClosingOutcome(nextBalance = opening, error = "Remaining sealed packets cannot be negative.")
            }
            val closeUnsealed = if (hasUnsealed) 1 else 0
            val closingTotal = closingSealed + closeUnsealed
            if (!allowExceedAvailable && closingTotal > availTotal) {
                return DailyClosingOutcome(
                    availableSealed = availSealed,
                    availableUnsealed = availUnsealed,
                    closingSealed = closingSealed,
                    closingUnsealed = closeUnsealed,
                    nextBalance = opening,
                    error = "Closing packet count ($closingTotal) exceeds available stock ($availTotal)."
                )
            }
            val consumption = max(0, availTotal - closingTotal).toDouble()
            return DailyClosingOutcome(
                availableSealed = availSealed,
                availableUnsealed = availUnsealed,
                closingSealed = closingSealed,
                closingUnsealed = closeUnsealed,
                consumption = consumption,
                nextBalance = opening.copy(
                    sealedQty = closingSealed,
                    unsealedQty = closeUnsealed,
                    weightQty = 0.0,
                    updatedAt = timestamp,
                    updatedBy = actorName
                )
            )
        }

        val availWeight = round2(max(0.0, opening.weightQty) + max(0.0, receivedWeight))
        if (closingWeight.isNaN() || closingWeight.isInfinite() || closingWeight < 0.0) {
            return DailyClosingOutcome(nextBalance = opening, error = "Closing weight cannot be negative.")
        }
        val roundedClosing = round2(closingWeight)
        if (!allowExceedAvailable && roundedClosing > availWeight + 0.001) {
            return DailyClosingOutcome(
                availableWeight = availWeight,
                closingWeight = roundedClosing,
                nextBalance = opening,
                error = "Closing weight ($roundedClosing ${opening.unitLabel}) exceeds available stock ($availWeight ${opening.unitLabel})."
            )
        }
        val consumption = round2(max(0.0, availWeight - roundedClosing))
        return DailyClosingOutcome(
            availableWeight = availWeight,
            closingWeight = roundedClosing,
            consumption = consumption,
            nextBalance = opening.copy(
                sealedQty = 0,
                unsealedQty = 0,
                weightQty = roundedClosing,
                updatedAt = timestamp,
                updatedBy = actorName
            )
        )
    }

    data class CorrectionOutcome(
        val nextBalance: KitchenBalanceV2,
        val error: String? = null
    )

    fun applyAdminCorrection(
        current: KitchenBalanceV2,
        sealedQty: Int? = null,
        hasUnsealed: Boolean? = null,
        weightQty: Double? = null,
        reason: String,
        adminName: String,
        timestamp: Long = System.currentTimeMillis()
    ): CorrectionOutcome {
        if (reason.isBlank()) {
            return CorrectionOutcome(current, error = "A reason is required for Admin stock corrections.")
        }
        if (current.trackingType == KitchenTrackingType.PACKET) {
            val nextSealed = sealedQty ?: current.sealedQty
            val nextUnsealed = if (hasUnsealed != null) (if (hasUnsealed) 1 else 0) else current.unsealedQty
            if (nextSealed < 0) {
                return CorrectionOutcome(current, error = "Sealed packet count cannot be negative.")
            }
            return CorrectionOutcome(
                nextBalance = current.copy(
                    sealedQty = nextSealed,
                    unsealedQty = nextUnsealed,
                    weightQty = 0.0,
                    updatedAt = timestamp,
                    updatedBy = adminName
                )
            )
        }

        val nextWeight = weightQty ?: current.weightQty
        if (nextWeight.isNaN() || nextWeight.isInfinite() || nextWeight < 0.0) {
            return CorrectionOutcome(current, error = "Weight quantity cannot be negative.")
        }
        return CorrectionOutcome(
            nextBalance = current.copy(
                sealedQty = 0,
                unsealedQty = 0,
                weightQty = round2(nextWeight),
                updatedAt = timestamp,
                updatedBy = adminName
            )
        )
    }

    fun formatBalanceSummary(balance: KitchenBalanceV2): String {
        return if (balance.trackingType == KitchenTrackingType.PACKET) {
            "${balance.sealedQty} sealed + ${balance.unsealedQty} unsealed (${balance.totalPackets} total)"
        } else {
            val rounded = if (abs(balance.weightQty - balance.weightQty.toLong()) < 0.01) {
                balance.weightQty.toLong().toString()
            } else {
                round2(balance.weightQty).toString()
            }
            "$rounded ${balance.unitLabel}"
        }
    }

    fun isLowStock(
        item: KitchenInventoryItemEntity,
        balance: KitchenBalanceV2,
        alertRule: KitchenAlertRule? = null
    ): Boolean {
        if (balance.trackingType == KitchenTrackingType.PACKET) {
            if (balance.totalPackets <= 0) return true
            val minSealed = alertRule?.alertMinSealedPacks ?: item.minStockThreshold.toInt()
            return balance.sealedQty <= max(0, minSealed) && balance.sealedQty == 0
        }
        if (balance.weightQty <= 0.001) return true
        val threshold = alertRule?.alertThresholdQty ?: item.minStockThreshold
        return threshold > 0.0 && balance.weightQty < threshold
    }
}

/**
 * Pure stateful in-memory store engine backing Android repository & JVM unit tests.
 * Handles idempotency keys, permission checks (STAFF vs ADMIN), carry-forward, and double-submit locking.
 */
class KitchenV2Engine {
    val balances = mutableMapOf<String, KitchenBalanceV2>()
    val stockInTxs = mutableListOf<KitchenStockInTxV2>()
    val closingRecords = mutableListOf<KitchenClosingRecordV2>()
    val auditLog = mutableListOf<KitchenAuditEntryV2>()
    val processedIdempotencyKeys = mutableSetOf<String>()

    fun seedItemBalance(item: KitchenInventoryItemEntity, balance: KitchenBalanceV2) {
        balances[item.id] = balance
    }

    data class ApiResult(
        val ok: Boolean,
        val statusCode: Int,
        val error: String? = null,
        val duplicate: Boolean = false
    )

    fun recordStockIn(
        item: KitchenInventoryItemEntity,
        businessDate: String,
        idempotencyKey: String,
        sealedReceived: Int = 0,
        unsealedReceived: Int = 0,
        weightReceived: Double = 0.0,
        inputUnit: String? = null,
        supplierName: String = "",
        actorName: String,
        actorRole: String,
        timestamp: Long = System.currentTimeMillis()
    ): ApiResult {
        if (idempotencyKey.isBlank()) return ApiResult(false, 400, "idempotencyKey is required")
        if (!item.isActive) return ApiResult(false, 404, "SKU is inactive")
        if (processedIdempotencyKeys.contains(idempotencyKey)) {
            return ApiResult(true, 200, duplicate = true)
        }

        val current = balances[item.id] ?: KitchenInventoryLedger.createEmptyBalance(item, timestamp)
        val outcome = KitchenInventoryLedger.applyStockIn(
            current = current,
            sealedReceived = sealedReceived,
            unsealedReceived = unsealedReceived,
            weightReceived = weightReceived,
            inputUnit = inputUnit,
            actorName = actorName,
            timestamp = timestamp
        )
        if (outcome.error != null) {
            return ApiResult(false, 400, outcome.error)
        }

        balances[item.id] = outcome.nextBalance
        stockInTxs.add(
            0,
            KitchenStockInTxV2(
                id = "tx_${timestamp}_${item.id}",
                idempotencyKey = idempotencyKey,
                skuId = item.id,
                skuName = item.name,
                businessDate = businessDate,
                trackingType = current.trackingType,
                sealedReceived = outcome.addedSealed,
                unsealedReceived = outcome.addedUnsealed,
                weightReceived = outcome.addedWeight,
                unitLabel = current.unitLabel,
                supplierName = supplierName,
                staffName = actorName,
                timestamp = timestamp
            )
        )
        auditLog.add(
            0,
            KitchenAuditEntryV2(
                id = "aud_${timestamp}_${item.id}",
                idempotencyKey = idempotencyKey,
                skuId = item.id,
                skuName = item.name,
                businessDate = businessDate,
                actionType = KitchenAuditActionType.STOCK_IN,
                previousBalance = current,
                newBalance = outcome.nextBalance,
                deltaSummary = "${KitchenInventoryLedger.formatBalanceSummary(current)} -> ${KitchenInventoryLedger.formatBalanceSummary(outcome.nextBalance)}",
                reason = supplierName.ifBlank { "Supplier Stock In" },
                actorName = actorName,
                actorRole = actorRole,
                timestamp = timestamp
            )
        )
        processedIdempotencyKeys.add(idempotencyKey)
        return ApiResult(true, 200)
    }

    fun getOpeningForDate(item: KitchenInventoryItemEntity, businessDate: String): KitchenBalanceV2 {
        val current = balances[item.id] ?: KitchenInventoryLedger.createEmptyBalance(item)
        val priorFinal = closingRecords
            .filter { it.skuId == item.id && it.businessDate < businessDate && it.status == KitchenClosingStatus.FINAL }
            .maxByOrNull { it.businessDate }
        if (priorFinal != null) {
            return KitchenBalanceV2(
                skuId = item.id,
                skuName = item.name,
                trackingType = priorFinal.trackingType,
                sealedQty = priorFinal.closingSealed,
                unsealedQty = priorFinal.closingUnsealed,
                weightQty = priorFinal.closingWeight,
                unitLabel = item.unitLabel.ifBlank { "pcs" },
                updatedAt = priorFinal.updatedAt,
                updatedBy = priorFinal.staffName
            )
        }
        return current
    }

    fun submitDailyClosing(
        item: KitchenInventoryItemEntity,
        businessDate: String,
        idempotencyKey: String,
        status: KitchenClosingStatus,
        closingSealed: Int = 0,
        hasUnsealed: Boolean = false,
        closingWeight: Double = 0.0,
        actorName: String,
        actorRole: String,
        timestamp: Long = System.currentTimeMillis()
    ): ApiResult {
        if (idempotencyKey.isBlank()) return ApiResult(false, 400, "idempotencyKey is required")
        if (processedIdempotencyKeys.contains(idempotencyKey)) {
            return ApiResult(true, 200, duplicate = true)
        }

        val alreadyFinal = closingRecords.any {
            it.skuId == item.id && it.businessDate == businessDate && it.status == KitchenClosingStatus.FINAL
        }
        if (alreadyFinal) {
            return ApiResult(false, 409, "Daily closing already finalized for ${item.name} on $businessDate")
        }

        val current = balances[item.id] ?: KitchenInventoryLedger.createEmptyBalance(item, timestamp)
        val existingDayFinal = closingRecords.firstOrNull {
            it.skuId == item.id && it.businessDate == businessDate
        }
        val txsToday = stockInTxs.filter { it.skuId == item.id && it.businessDate == businessDate }
        val recSealed = txsToday.sumOf { it.sealedReceived }
        val recUnsealed = if (txsToday.any { it.unsealedReceived == 1 }) 1 else 0
        val recWeight = txsToday.sumOf { it.weightReceived }

        val opening = if (existingDayFinal != null) {
            KitchenBalanceV2(
                skuId = item.id,
                skuName = item.name,
                trackingType = current.trackingType,
                sealedQty = existingDayFinal.openingSealed,
                unsealedQty = existingDayFinal.openingUnsealed,
                weightQty = existingDayFinal.openingWeight,
                unitLabel = item.unitLabel
            )
        } else if (current.trackingType == KitchenTrackingType.PACKET) {
            // Reconstruct opening before today's stock-ins if no prior day finalized record exists
            val priorFinal = closingRecords
                .filter { it.skuId == item.id && it.businessDate < businessDate && it.status == KitchenClosingStatus.FINAL }
                .maxByOrNull { it.businessDate }
            priorFinal?.let {
                KitchenBalanceV2(
                    skuId = item.id,
                    skuName = item.name,
                    trackingType = current.trackingType,
                    sealedQty = it.closingSealed,
                    unsealedQty = it.closingUnsealed,
                    weightQty = 0.0,
                    unitLabel = item.unitLabel
                )
            } ?: current.copy(
                sealedQty = max(0, current.sealedQty - recSealed),
                unsealedQty = if (recUnsealed == 1 && txsToday.isNotEmpty() && current.unsealedQty == 1) current.unsealedQty else current.unsealedQty
            )
        } else {
            val priorFinal = closingRecords
                .filter { it.skuId == item.id && it.businessDate < businessDate && it.status == KitchenClosingStatus.FINAL }
                .maxByOrNull { it.businessDate }
            priorFinal?.let {
                KitchenBalanceV2(
                    skuId = item.id,
                    skuName = item.name,
                    trackingType = current.trackingType,
                    weightQty = it.closingWeight,
                    unitLabel = item.unitLabel
                )
            } ?: current.copy(weightQty = max(0.0, current.weightQty - recWeight))
        }

        // Direct current balance already includes today's Stock Ins if bootstrapped in-session
        val effectiveOpening = if (current.trackingType == KitchenTrackingType.PACKET && current.totalPackets >= recSealed) {
            // Ensure avail = current if prior closing didn't exist and opening had no prior closing
            if (closingRecords.none { it.skuId == item.id && it.businessDate < businessDate }) {
                current.copy(
                    sealedQty = max(0, current.sealedQty - recSealed),
                    unsealedQty = if (recUnsealed == 1 && current.unsealedQty == 1) 0 else current.unsealedQty
                )
            } else opening
        } else opening

        val calc = KitchenInventoryLedger.computeDailyClosing(
            opening = effectiveOpening,
            receivedSealed = recSealed,
            receivedUnsealed = recUnsealed,
            receivedWeight = recWeight,
            closingSealed = closingSealed,
            hasUnsealed = hasUnsealed,
            closingWeight = closingWeight,
            allowExceedAvailable = false,
            actorName = actorName,
            timestamp = timestamp
        )
        if (calc.error != null) {
            return ApiResult(false, 400, calc.error)
        }

        val rec = KitchenClosingRecordV2(
            id = "dc_${businessDate}_${item.id}",
            idempotencyKey = idempotencyKey,
            skuId = item.id,
            skuName = item.name,
            businessDate = businessDate,
            trackingType = current.trackingType,
            status = status,
            openingSealed = effectiveOpening.sealedQty,
            openingUnsealed = effectiveOpening.unsealedQty,
            openingWeight = effectiveOpening.weightQty,
            receivedSealed = recSealed,
            receivedUnsealed = recUnsealed,
            receivedWeight = recWeight,
            availableSealed = calc.availableSealed,
            availableUnsealed = calc.availableUnsealed,
            availableWeight = calc.availableWeight,
            closingSealed = calc.closingSealed,
            closingUnsealed = calc.closingUnsealed,
            closingWeight = calc.closingWeight,
            consumption = calc.consumption,
            staffName = actorName,
            createdAt = timestamp,
            updatedAt = timestamp
        )
        closingRecords.removeAll { it.skuId == item.id && it.businessDate == businessDate }
        closingRecords.add(rec)

        if (status == KitchenClosingStatus.FINAL) {
            balances[item.id] = calc.nextBalance
            auditLog.add(
                0,
                KitchenAuditEntryV2(
                    id = "aud_dc_${timestamp}_${item.id}",
                    idempotencyKey = idempotencyKey,
                    skuId = item.id,
                    skuName = item.name,
                    businessDate = businessDate,
                    actionType = KitchenAuditActionType.DAILY_CLOSING,
                    previousBalance = current,
                    newBalance = calc.nextBalance,
                    deltaSummary = "${KitchenInventoryLedger.formatBalanceSummary(current)} -> ${KitchenInventoryLedger.formatBalanceSummary(calc.nextBalance)}",
                    reason = "Daily Closing Submitted (Consumed ${calc.consumption})",
                    actorName = actorName,
                    actorRole = actorRole,
                    timestamp = timestamp
                )
            )
            processedIdempotencyKeys.add(idempotencyKey)
        }
        return ApiResult(true, 200)
    }

    fun recordAdminCorrection(
        item: KitchenInventoryItemEntity,
        businessDate: String,
        idempotencyKey: String,
        sealedQty: Int? = null,
        hasUnsealed: Boolean? = null,
        weightQty: Double? = null,
        reason: String,
        actorName: String,
        actorRole: String,
        timestamp: Long = System.currentTimeMillis()
    ): ApiResult {
        if (!actorRole.equals("ADMIN", ignoreCase = true)) {
            return ApiResult(false, 403, "Admin permissions required for stock corrections.")
        }
        if (idempotencyKey.isBlank()) return ApiResult(false, 400, "idempotencyKey is required")
        if (processedIdempotencyKeys.contains(idempotencyKey)) {
            return ApiResult(true, 200, duplicate = true)
        }

        val current = balances[item.id] ?: KitchenInventoryLedger.createEmptyBalance(item, timestamp)
        val outcome = KitchenInventoryLedger.applyAdminCorrection(
            current = current,
            sealedQty = sealedQty,
            hasUnsealed = hasUnsealed,
            weightQty = weightQty,
            reason = reason,
            adminName = actorName,
            timestamp = timestamp
        )
        if (outcome.error != null) {
            return ApiResult(false, 400, outcome.error)
        }

        balances[item.id] = outcome.nextBalance
        auditLog.add(
            0,
            KitchenAuditEntryV2(
                id = "aud_adj_${timestamp}_${item.id}",
                idempotencyKey = idempotencyKey,
                skuId = item.id,
                skuName = item.name,
                businessDate = businessDate,
                actionType = KitchenAuditActionType.ADMIN_CORRECTION,
                previousBalance = current,
                newBalance = outcome.nextBalance,
                deltaSummary = "${KitchenInventoryLedger.formatBalanceSummary(current)} -> ${KitchenInventoryLedger.formatBalanceSummary(outcome.nextBalance)}",
                reason = reason.trim(),
                actorName = actorName,
                actorRole = "ADMIN",
                timestamp = timestamp
            )
        )
        processedIdempotencyKeys.add(idempotencyKey)
        return ApiResult(true, 200)
    }
}
