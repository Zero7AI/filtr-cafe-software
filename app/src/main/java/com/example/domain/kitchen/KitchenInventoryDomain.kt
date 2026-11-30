package com.example.domain.kitchen

import com.example.data.entity.InventoryItemEntity
import com.example.data.entity.KitchenInventoryEntryEntity
import com.example.data.entity.KitchenInventoryItemEntity
import com.example.data.entity.KitchenInventoryShiftEntity
import java.util.Locale
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToInt

enum class KitchenSection(
    val id: String,
    val title: String,
    val shortTitle: String,
    val iconEmoji: String,
    val orderIndex: Int,
    val isConfigurableEmptyDefault: Boolean = false
) {
    DEEP_FREEZER(
        id = "DEEP_FREEZER",
        title = "Deep Freezer",
        shortTitle = "Deep Freezer",
        iconEmoji = "❄️",
        orderIndex = 1
    ),
    REFRIGERATOR_FREEZER(
        id = "REFRIGERATOR_FREEZER",
        title = "Refrigerator / Freezer",
        shortTitle = "Fridge",
        iconEmoji = "🧊",
        orderIndex = 2
    ),
    OUTSIDE_FREEZER(
        id = "OUTSIDE_FREEZER",
        title = "Outside Freezer",
        shortTitle = "Outside Freezer",
        iconEmoji = "🌡️",
        orderIndex = 3,
        isConfigurableEmptyDefault = true
    ),
    NORMAL_TEMPERATURE(
        id = "NORMAL_TEMPERATURE",
        title = "Normal Temperature Storage",
        shortTitle = "Normal Storage",
        iconEmoji = "🧺",
        orderIndex = 4
    );

    companion object {
        fun fromId(id: String): KitchenSection =
            entries.firstOrNull { it.id == id } ?: NORMAL_TEMPERATURE
    }
}

enum class KitchenCountingMode(
    val id: String,
    val displayLabel: String,
    val usesSealedOpened: Boolean
) {
    SEALED_AND_PERCENTAGE("SEALED_AND_PERCENTAGE", "Sealed + Opened (% left)", true),
    SEALED_AND_GRAMS("SEALED_AND_GRAMS", "Sealed + Opened (grams)", true),
    SEALED_AND_ML("SEALED_AND_ML", "Sealed + Opened (ml)", true),
    SEALED_AND_PIECES("SEALED_AND_PIECES", "Sealed + Opened (pcs)", true),
    DIRECT_GRAMS("DIRECT_GRAMS", "Total Remaining (grams)", false),
    DIRECT_ML("DIRECT_ML", "Total Remaining (ml)", false),
    DIRECT_PIECES("DIRECT_PIECES", "Total Pieces", false);

    companion object {
        fun fromId(id: String): KitchenCountingMode =
            entries.firstOrNull { it.id == id } ?: DIRECT_PIECES
    }
}

enum class KitchenShiftType(val id: String, val label: String) {
    OPENING("OPENING", "Opening Check"),
    CLOSING("CLOSING", "Closing Check");

    companion object {
        fun fromId(id: String): KitchenShiftType =
            if (id.equals("CLOSING", ignoreCase = true)) CLOSING else OPENING
    }
}

enum class KitchenStockStatus(val id: String, val label: String) {
    GREEN("GREEN", "Sufficient"),
    ORANGE("ORANGE", "Low Stock"),
    RED("RED", "Out of Stock");

    companion object {
        fun fromId(id: String): KitchenStockStatus =
            entries.firstOrNull { it.id == id } ?: GREEN
    }
}

data class KitchenAlertRule(
    val itemId: String,
    val alertThresholdQty: Double? = null,
    val alertMinSealedPacks: Int? = null,
    val supplierName: String = "",
    val notifyEnabled: Boolean = true,
    val priorityTier: Int = 2, // 1 = Major, 2 = Medium, 3 = Minor
    val updatedAt: Long = 0L
)

data class KitchenReorderRecommendation(
    val item: KitchenInventoryItemEntity,
    val currentStock: Double,
    val minimumRequiredStock: Double,
    val suggestedPurchaseQty: Double,
    val suggestedPacksToOrder: Int,
    val status: KitchenStockStatus,
    val orderStatusLabel: String,
    val alertReason: String = "",
    val supplierName: String = "",
    val sealedPacksRemaining: Int = 0,
    val priorityTier: Int = 2,
    val notifyEnabled: Boolean = true
)

data class KitchenInternalUsageEntry(
    val id: String,
    val dateKey: String,
    val timestamp: Long,
    val category: String, // STAFF, TESTING, SAMPLE, WASTAGE
    val sourceType: String, // MENU_ITEM or INGREDIENT
    val menuItemName: String = "",
    val menuQty: Double = 1.0,
    val kitchenItemId: String,
    val kitchenItemName: String,
    val quantity: Double,
    val unitLabel: String,
    val staffName: String = "",
    val note: String = ""
)

data class KitchenVarianceRow(
    val item: KitchenInventoryItemEntity,
    val openingQty: Double?,
    val closingQty: Double?,
    val wastageQty: Double,
    val wastageReason: String,
    val consumedQty: Double?,
    val latestStatus: KitchenStockStatus,
    val carryoverFromDate: String? = null,
    val cartonSize: Int = 0,
    val cartonLabel: String = "cartons",
    val openingSealedQty: Int = 0,
    val openingOpenedQty: Int = 0,
    val openingOpenedRemainingQty: Double = 0.0,
    val purchasedInQty: Double = 0.0,
    val purchasedInPacks: Double = 0.0,
    val availableQty: Double? = null,
    val closingSealedQty: Int? = null,
    val closingOpenedQty: Int? = null,
    val closingOpenedRemainingQty: Double? = null,
    val posExpectedUsed: Double? = null,
    val posExpectedPacks: Double? = null,
    val internalUsedQty: Double = 0.0,
    val algoRemainingQty: Double? = null,
    val presentStockQty: Double? = null,
    val presentStockSource: String = "UNSET",
    val doubleCheckDiff: Double? = null,
    val diffSeverity: String = "NONE",
    val totalOutQty: Double = 0.0,
    val priorityTier: Int = 2,
    val supplierName: String = "",
    val alertReason: String = ""
)

object KitchenInventoryCalculator {

    fun buildShiftId(dateKey: String, shiftType: KitchenShiftType): String =
        "${dateKey}_${shiftType.id}"

    /**
     * Computes usable stock quantity in the item's unitLabel.
     * - Percentage mode (e.g. Ice Cream): sealedQty * packSize + openedQty * packSize * (pct / 100.0)
     * - Sealed + grams/ml/pcs: (sealedQty * packSize) + openedRemainingQty (when openedQty > 0)
     * - Direct grams/ml/pcs: directRemainingQty (ignoring unused sealed/opened fields)
     */
    fun calculateTotalUsableQty(
        countingMode: String,
        packSize: Double,
        sealedQty: Int,
        openedQty: Int,
        openedRemainingQty: Double
    ): Double {
        val safePack = if (packSize > 0.0) packSize else 1.0
        val safeSealed = sealedQty.coerceAtLeast(0)
        val safeOpened = openedQty.coerceAtLeast(0)
        val safeRem = openedRemainingQty.coerceAtLeast(0.0)

        val raw = when (KitchenCountingMode.fromId(countingMode)) {
            KitchenCountingMode.SEALED_AND_PERCENTAGE -> {
                val pctFraction = (safeRem.coerceIn(0.0, 100.0)) / 100.0
                val openedPart = if (safeOpened > 0) safeOpened * safePack * pctFraction else 0.0
                (safeSealed * safePack) + openedPart
            }
            KitchenCountingMode.SEALED_AND_GRAMS,
            KitchenCountingMode.SEALED_AND_ML,
            KitchenCountingMode.SEALED_AND_PIECES -> {
                val openedPart = if (safeOpened > 0) safeRem else 0.0
                (safeSealed * safePack) + openedPart
            }
            KitchenCountingMode.DIRECT_GRAMS,
            KitchenCountingMode.DIRECT_ML,
            KitchenCountingMode.DIRECT_PIECES -> {
                safeRem
            }
        }
        return roundTo2Decimals(raw)
    }

    fun evaluateStockStatus(
        totalUsableQty: Double,
        minStockThreshold: Double
    ): KitchenStockStatus {
        val usable = totalUsableQty.coerceAtLeast(0.0)
        val minReq = minStockThreshold.coerceAtLeast(0.0)
        return when {
            usable <= 0.0001 -> KitchenStockStatus.RED
            minReq > 0.0 && usable < minReq -> KitchenStockStatus.ORANGE
            else -> KitchenStockStatus.GREEN
        }
    }

    fun computeReorderRecommendation(
        item: KitchenInventoryItemEntity,
        currentStock: Double
    ): KitchenReorderRecommendation? {
        val status = evaluateStockStatus(currentStock, item.minStockThreshold)
        if (status == KitchenStockStatus.GREEN) return null

        val target = max(item.targetStockLevel, item.minStockThreshold * 1.5)
        val deficit = max(target - currentStock.coerceAtLeast(0.0), item.minStockThreshold)
        val safePack = if (item.packSize > 0.0) item.packSize else 1.0
        val packsNeeded = if (KitchenCountingMode.fromId(item.countingMode).usesSealedOpened) {
            max(1, ceil(deficit / safePack).toInt())
        } else {
            0
        }
        val suggestedQty = if (packsNeeded > 0) {
            roundTo2Decimals(packsNeeded * safePack)
        } else {
            roundTo2Decimals(deficit)
        }
        val orderStatus = if (status == KitchenStockStatus.RED) {
            "URGENT — OUT OF STOCK"
        } else {
            "REORDER SOON"
        }

        return KitchenReorderRecommendation(
            item = item,
            currentStock = roundTo2Decimals(currentStock.coerceAtLeast(0.0)),
            minimumRequiredStock = roundTo2Decimals(item.minStockThreshold),
            suggestedPurchaseQty = suggestedQty,
            suggestedPacksToOrder = packsNeeded,
            status = status,
            orderStatusLabel = orderStatus
        )
    }

    private val KITCHEN_TO_MASTER_ALIASES: List<Pair<Regex, String>> = listOf(
        Regex("\\buht\\s*milk(\\s*tetrapak)?\\b", RegexOption.IGNORE_CASE) to "milk (nandini gold)",
        Regex("\\bcoffee\\s*packets?\\b", RegexOption.IGNORE_CASE) to "roasted coffee beans",
        Regex("\\bmelted\\s*cheese\\s*sauce\\b", RegexOption.IGNORE_CASE) to "cheese sauce / dip",
        Regex("\\bthousand\\s*island\\s*sauce\\b", RegexOption.IGNORE_CASE) to "veeba thousand island dressing 1kg",
        Regex("\\bhot\\s*cups?\\b", RegexOption.IGNORE_CASE) to "hot paper cup 8oz",
        Regex("\\bcold\\s*cups?\\b", RegexOption.IGNORE_CASE) to "drink packaging (350ml cup+lid+straw+tissue)",
        Regex("\\bsandwich\\s*box(es)?\\b", RegexOption.IGNORE_CASE) to "sandwich paper wrap / box",
        Regex("\\bfries\\s*box(es)?\\b", RegexOption.IGNORE_CASE) to "fries pouch / box",
        Regex("\\bperi\\s*[-]?\\s*peri\\s*masala\\b", RegexOption.IGNORE_CASE) to "peri peri seasoning",
        Regex("\\bhazelnut\\s*monin(\\s*syrup)?\\b", RegexOption.IGNORE_CASE) to "monin hazelnut syrup",
        Regex("\\bvanilla\\s*monin(\\s*syrup)?\\b", RegexOption.IGNORE_CASE) to "monin vanilla syrup",
        Regex("\\bcaramel\\s*monin(\\s*syrup)?\\b", RegexOption.IGNORE_CASE) to "monin caramel syrup",
        Regex("^ice$", RegexOption.IGNORE_CASE) to "ice cubes",
        Regex("^paneer$", RegexOption.IGNORE_CASE) to "fresh paneer",
        Regex("^bread$", RegexOption.IGNORE_CASE) to "sandwich bread",
        Regex("^butter$", RegexOption.IGNORE_CASE) to "butter (nutralite)",
        Regex("\\boil\\s*packets?\\b", RegexOption.IGNORE_CASE) to "sunflower oil",
        Regex("^ice\\s*cream$", RegexOption.IGNORE_CASE) to "vanilla base ice cream",
        Regex("\\bwhipped\\s*cream\\b", RegexOption.IGNORE_CASE) to "whipping cream",
        Regex("^cranberry\\s*juice$", RegexOption.IGNORE_CASE) to "cranberry juice / drink",
        Regex("^lemon\\s*ice(d)?\\s*tea$", RegexOption.IGNORE_CASE) to "lemon iced tea sachet",
        Regex("^peach\\s*ice(d)?\\s*tea$", RegexOption.IGNORE_CASE) to "peach iced tea",
        Regex("^honey$", RegexOption.IGNORE_CASE) to "honey",
        Regex("^cinnamon$", RegexOption.IGNORE_CASE) to "cinnamon",
        Regex("^banana$", RegexOption.IGNORE_CASE) to "banana",
        Regex("^peanut\\s*butter$", RegexOption.IGNORE_CASE) to "peanut butter",
        Regex("^nutella(\\s*spread)?$", RegexOption.IGNORE_CASE) to "nutella spread",
        Regex("^(lotus\\s*)?biscoff(\\s*spread)?$", RegexOption.IGNORE_CASE) to "lotus biscoff spread",
        Regex("^(black\\s*)?olives$", RegexOption.IGNORE_CASE) to "olives",
        Regex("^jalapenos?$", RegexOption.IGNORE_CASE) to "jalapeno",
        Regex("^onion$", RegexOption.IGNORE_CASE) to "onion",
        Regex("^cucumber$", RegexOption.IGNORE_CASE) to "cucumber",
        Regex("^shimla\\s*mirch$", RegexOption.IGNORE_CASE) to "shimla mirch",
        Regex("^chaat\\s*masala$", RegexOption.IGNORE_CASE) to "chaat masala",
        Regex("\\btomato\\s*sauce\\s*sachets?\\b", RegexOption.IGNORE_CASE) to "tomato ketchup sachet",
        Regex("\\bsugar\\s*sachets?\\b", RegexOption.IGNORE_CASE) to "sugar sachet"
    )

    fun matchKitchenNameToMasterCatalog(
        kitchenItemName: String,
        masterItems: List<InventoryItemEntity>,
        skuLinks: Map<String, com.example.domain.inventory.SkuLinkTarget> = emptyMap(),
        kitchenItemId: String? = null
    ): InventoryItemEntity? {
        val clean = kitchenItemName.trim()
        if ((clean.isBlank() && kitchenItemId.isNullOrBlank()) || masterItems.isEmpty()) return null
        if (skuLinks.isNotEmpty()) {
            if (!kitchenItemId.isNullOrBlank()) {
                val byKitchen = skuLinks.values.firstOrNull {
                    it.kitchenItemId == kitchenItemId && (it.masterItemId != null || !it.masterItemName.isNullOrBlank())
                }
                if (byKitchen != null) {
                    byKitchen.masterItemId?.let { id ->
                        masterItems.firstOrNull { it.id == id }?.let { return it }
                    }
                    byKitchen.masterItemName?.let { name ->
                        masterItems.firstOrNull { it.name.trim().equals(name.trim(), ignoreCase = true) }?.let { return it }
                    }
                }
            }
            val link = skuLinks[com.example.domain.inventory.RawMaterialReceiptParser.normalizeSkuLinkKey(clean)]
            if (link != null) {
                link.masterItemId?.let { id ->
                    masterItems.firstOrNull { it.id == id }?.let { return it }
                }
                link.masterItemName?.let { name ->
                    masterItems.firstOrNull { it.name.trim().equals(name.trim(), ignoreCase = true) }?.let { return it }
                }
            }
        }
        com.example.domain.inventory.RawMaterialReceiptParser.matchCatalogItem(clean, masterItems, skuLinks)
            ?.let { return it }
        for ((pattern, targetName) in KITCHEN_TO_MASTER_ALIASES) {
            if (pattern.containsMatchIn(clean)) {
                com.example.domain.inventory.RawMaterialReceiptParser.matchCatalogItem(targetName, masterItems, skuLinks)
                    ?.let { return it }
            }
        }
        return null
    }

    fun matchBillLineToKitchenItem(
        rawLineName: String,
        catalog: List<KitchenInventoryItemEntity>,
        masterItems: List<InventoryItemEntity> = emptyList(),
        skuLinks: Map<String, com.example.domain.inventory.SkuLinkTarget> = emptyMap()
    ): KitchenInventoryItemEntity? {
        val clean = rawLineName.trim()
        if (clean.isBlank() || catalog.isEmpty()) return null
        if (skuLinks.isNotEmpty()) {
            val rawKey = com.example.domain.inventory.RawMaterialReceiptParser.normalizeSkuLinkKey(clean)
            val normKey = com.example.domain.inventory.RawMaterialReceiptParser.normalizeSkuLinkKey(
                com.example.domain.inventory.RawMaterialReceiptParser.normalizeSkuMatchText(clean)
            )
            val link = skuLinks[rawKey] ?: if (normKey.isNotEmpty()) skuLinks[normKey] else null
            link?.kitchenItemId?.let { kid ->
                catalog.firstOrNull { it.id == kid }?.let { return it }
            }
        }
        catalog.firstOrNull { it.name.trim().equals(clean, ignoreCase = true) }?.let { return it }
        val lineMaster = if (masterItems.isNotEmpty()) {
            com.example.domain.inventory.RawMaterialReceiptParser.matchCatalogItem(clean, masterItems, skuLinks)
        } else null
        if (lineMaster != null) {
            catalog.firstOrNull { k ->
                matchKitchenNameToMasterCatalog(k.name, masterItems, skuLinks, k.id)?.id == lineMaster.id
            }?.let { return it }
        }
        val syntheticCatalog = catalog.mapIndexed { idx, k ->
            InventoryItemEntity(
                id = -(idx + 1),
                name = k.name,
                category = k.sectionId,
                unit = k.unitLabel.ifBlank { "pcs" },
                standardQuantity = if (k.packSize > 0.0) k.packSize else 1.0,
                defaultPrice = 0.0,
                currentStock = 0.0,
                isActive = k.isActive
            )
        }
        com.example.domain.inventory.RawMaterialReceiptParser.matchCatalogItem(clean, syntheticCatalog, skuLinks)
            ?.let { matchedSynth ->
                catalog.firstOrNull { it.name == matchedSynth.name }?.let { return it }
            }
        return null
    }

    fun convertQtyToTargetUnit(qty: Double, fromUnitRaw: String, toUnitRaw: String): Double {
        val fromU = fromUnitRaw.trim().lowercase(Locale.US)
        val toU = toUnitRaw.trim().lowercase(Locale.US)
        if (fromU.isBlank() || toU.isBlank() || fromU == toU) return roundTo2Decimals(qty)
        if (fromU == "kg" && toU == "g") return roundTo2Decimals(qty * 1000.0)
        if (fromU == "g" && toU == "kg") return roundTo2Decimals(qty / 1000.0)
        if (fromU == "l" && toU == "ml") return roundTo2Decimals(qty * 1000.0)
        if (fromU == "ml" && toU == "l") return roundTo2Decimals(qty / 1000.0)
        return roundTo2Decimals(qty)
    }

    fun formatHumanUnitQty(qty: Double, unitLabel: String): String {
        val safe = qty.coerceAtLeast(0.0)
        val u = unitLabel.trim().ifBlank { "pcs" }
        val lower = u.lowercase(Locale.US)
        if (lower == "g" && safe >= 1000.0) return formatQty(roundTo2Decimals(safe / 1000.0), "kg")
        if (lower == "ml" && safe >= 1000.0) return formatQty(roundTo2Decimals(safe / 1000.0), "L")
        return formatQty(roundTo2Decimals(safe), u)
    }

    fun decomposeUsableToSealedOpened(
        item: KitchenInventoryItemEntity,
        totalUsableQty: Double
    ): Triple<Int, Int, Double> {
        val safeTotal = totalUsableQty.coerceAtLeast(0.0)
        val mode = KitchenCountingMode.fromId(item.countingMode)
        val safePack = if (item.packSize > 0.0) item.packSize else 1.0
        if (!mode.usesSealedOpened || safePack <= 0.0) {
            return Triple(0, 0, roundTo2Decimals(safeTotal))
        }
        if (mode == KitchenCountingMode.SEALED_AND_PERCENTAGE) {
            val sealed = floor(safeTotal + 1e-6).toInt().coerceAtLeast(0)
            val pctRem = roundTo2Decimals(((safeTotal - sealed) * 100.0).coerceIn(0.0, 100.0))
            val openCount = if (pctRem > 0.5) 1 else 0
            return Triple(sealed, openCount, pctRem)
        }
        val sealed = floor((safeTotal + 1e-6) / safePack).toInt().coerceAtLeast(0)
        val openRem = roundTo2Decimals((safeTotal - sealed * safePack).coerceAtLeast(0.0))
        val openCount = if (openRem > 0.01) 1 else 0
        return Triple(sealed, openCount, openRem)
    }

    fun formatSealedAndOpenedBreakdown(
        item: KitchenInventoryItemEntity,
        totalUsableQty: Double,
        explicitSealed: Int? = null,
        explicitOpenedQty: Int? = null,
        explicitOpenedRem: Double? = null
    ): String {
        val safeTotal = roundTo2Decimals(totalUsableQty.coerceAtLeast(0.0))
        val mode = KitchenCountingMode.fromId(item.countingMode)
        val safePack = if (item.packSize > 0.0) item.packSize else 1.0
        val packWord = item.containerLabel.trim().ifBlank { "packs" }
        if (mode.usesSealedOpened && safePack > 0.0) {
            val (sealed, openedCount, openedRemaining) = if (explicitSealed != null) {
                Triple(
                    explicitSealed.coerceAtLeast(0),
                    (explicitOpenedQty ?: 0).coerceAtLeast(0),
                    roundTo2Decimals((explicitOpenedRem ?: 0.0).coerceAtLeast(0.0))
                )
            } else {
                decomposeUsableToSealedOpened(item, safeTotal)
            }
            val openPart = if (openedCount > 0 && openedRemaining > 0.01) {
                if (mode == KitchenCountingMode.SEALED_AND_PERCENTAGE) {
                    " + $openedCount open (${formatQty(openedRemaining, "%")})"
                } else {
                    " + $openedCount open (${formatHumanUnitQty(openedRemaining, item.unitLabel)})"
                }
            } else ""
            return "$sealed $packWord$openPart"
        }
        return formatHumanUnitQty(safeTotal, item.unitLabel)
    }

    fun computeDiffSeverity(
        item: KitchenInventoryItemEntity,
        diff: Double?,
        availableQty: Double?
    ): String {
        if (diff == null) return "NONE"
        val absDiff = abs(diff)
        val u = item.unitLabel.trim().lowercase(Locale.US)
        val unitTol = when (u) {
            "g" -> 25.0
            "ml" -> 150.0
            "kg" -> 0.025
            "l" -> 0.15
            else -> 2.0
        }
        val avail = (availableQty ?: 0.0).coerceAtLeast(0.0)
        val pct = if (avail > 0.0) (absDiff / avail) * 100.0 else 0.0
        if (absDiff <= unitTol || (avail > 0.0 && pct <= 5.0)) return "OK"
        if (pct <= 15.0 || absDiff <= unitTol * 3.0) return "WARNING"
        return "HIGH"
    }

    fun resolveCartonSpec(item: KitchenInventoryItemEntity): Pair<Int, String> {
        val byId = when (item.id) {
            "custom_out_milk" -> 12 to "cartons"
            "df_french_fries" -> 4 to "cartons"
            "nt_condensed_milk" -> 24 to "cartons"
            "df_whipped_cream" -> 12 to "cartons"
            "nt_cranberry_juice" -> 12 to "cartons"
            else -> null
        }
        if (byId != null) return byId
        val n = item.name.lowercase(Locale.US)
        return when {
            Regex("\\buht\\s*milk|\\bnandini\\b.*\\bmilk\\b|\\bmilk\\s*tetrapak", RegexOption.IGNORE_CASE).containsMatchIn(n) ->
                12 to "cartons"
            n.contains("french fries") -> 4 to "cartons"
            n.contains("condensed milk") -> 24 to "cartons"
            n.contains("whipped cream") || n.contains("whipping cream") -> 12 to "cartons"
            n.contains("cranberry juice") -> 12 to "cartons"
            n.contains("water bottle") -> 24 to "cases"
            else -> 0 to "cartons"
        }
    }

    fun formatThreeTierRelation(item: KitchenInventoryItemEntity): String {
        val mode = KitchenCountingMode.fromId(item.countingMode)
        val packWord = item.containerLabel.trim().removeSuffix("s").ifBlank { "pack" }
        return if (mode.usesSealedOpened && item.packSize > 1.0) {
            "1 $packWord = ${formatHumanUnitQty(item.packSize, item.unitLabel)}"
        } else {
            "Unit: ${item.unitLabel}"
        }
    }

    fun formatCartonPackSummary(
        item: KitchenInventoryItemEntity,
        totalUsableQty: Double,
        explicitSealed: Int? = null,
        explicitOpenedQty: Int? = null,
        explicitOpenedRem: Double? = null
    ): String {
        return formatSealedAndOpenedBreakdown(
            item = item,
            totalUsableQty = totalUsableQty,
            explicitSealed = explicitSealed,
            explicitOpenedQty = explicitOpenedQty,
            explicitOpenedRem = explicitOpenedRem
        )
    }

    fun formatStockInDisplay(
        item: KitchenInventoryItemEntity,
        addedQty: Double,
        addedPacks: Double = 0.0
    ): String {
        val safeAdded = addedQty.coerceAtLeast(0.0)
        if (safeAdded <= 0.0) return "—"
        val humanQty = formatHumanUnitQty(safeAdded, item.unitLabel)
        val mode = KitchenCountingMode.fromId(item.countingMode)
        if (!mode.usesSealedOpened || item.packSize <= 1.0) {
            return "+$humanQty"
        }
        val packs = if (addedPacks > 0.0) roundTo2Decimals(addedPacks) else roundTo2Decimals(safeAdded / item.packSize)
        if (packs <= 0.0) return "+$humanQty"
        val packStr = if (packs % 1.0 == 0.0) packs.toLong().toString() else packs.toString()
        val packWord = item.containerLabel.trim().ifBlank { "packs" }
        return "+$packStr $packWord ($humanQty)"
    }

    fun defaultAlertRuleForItem(item: KitchenInventoryItemEntity): KitchenAlertRule {
        val id = item.id
        val n = item.name.lowercase(Locale.US)
        return when {
            id == "df_french_fries" || n.contains("french fries") -> KitchenAlertRule(
                itemId = id, alertThresholdQty = item.minStockThreshold, alertMinSealedPacks = 1, priorityTier = 1
            )
            id == "rf_paneer" || n.contains("paneer") -> KitchenAlertRule(
                itemId = id, alertThresholdQty = 200.0, alertMinSealedPacks = null, priorityTier = 1
            )
            id == "df_ice" || id == "df_ice_cubes" || Regex("\\bice\\b").containsMatchIn(n) -> KitchenAlertRule(
                itemId = id, alertThresholdQty = 2000.0, alertMinSealedPacks = null, priorityTier = 1
            )
            id == "nt_condensed_milk" || n.contains("condensed milk") -> KitchenAlertRule(
                itemId = id, alertThresholdQty = 2100.0, alertMinSealedPacks = null, priorityTier = 1
            )
            id == "custom_out_milk" || Regex("\\buht\\s*milk|\\bnandini\\b.*\\bmilk\\b|\\bmilk\\b").containsMatchIn(n) &&
                !n.contains("condensed") -> KitchenAlertRule(
                itemId = id, alertThresholdQty = 5000.0, alertMinSealedPacks = 1, priorityTier = 1
            )
            id in setOf("nt_hazelnut_monin_syrup", "nt_vanilla_monin_syrup", "nt_caramel_monin_syrup") ||
                n.contains("syrup") -> KitchenAlertRule(
                itemId = id, alertThresholdQty = 701.0, alertMinSealedPacks = 1, priorityTier = 1
            )
            id == "nt_coffee_packets" || n.contains("coffee packet") || n.contains("coffee beans") -> KitchenAlertRule(
                itemId = id, alertThresholdQty = 6000.0, alertMinSealedPacks = null, priorityTier = 1
            )
            id in setOf("df_ice_cream", "df_whipped_cream", "df_mozzarella_cheese", "rf_butter", "nt_bread") -> KitchenAlertRule(
                itemId = id, alertThresholdQty = item.minStockThreshold, alertMinSealedPacks = null, priorityTier = 1
            )
            item.countingMode == KitchenCountingMode.DIRECT_PIECES.id &&
                (n.contains("cup") || n.contains("straw") || n.contains("spoon") || n.contains("tissue") || n.contains("bag") || n.contains("glove") || n.contains("cap") || n.contains("sachet")) -> KitchenAlertRule(
                itemId = id, alertThresholdQty = item.minStockThreshold, alertMinSealedPacks = null, priorityTier = 3
            )
            else -> KitchenAlertRule(
                itemId = id, alertThresholdQty = item.minStockThreshold, alertMinSealedPacks = null, priorityTier = 2
            )
        }
    }

    fun computeReorderWithRule(
        item: KitchenInventoryItemEntity,
        currentStock: Double,
        customRule: KitchenAlertRule? = null,
        explicitSealed: Int? = null,
        fallbackSupplier: String = ""
    ): KitchenReorderRecommendation? {
        val defaultRule = defaultAlertRuleForItem(item)
        val effMinQty = customRule?.alertThresholdQty ?: defaultRule.alertThresholdQty ?: item.minStockThreshold
        val effMinSealed = customRule?.alertMinSealedPacks ?: defaultRule.alertMinSealedPacks
        val effTier = customRule?.priorityTier ?: defaultRule.priorityTier
        val effSupplier = customRule?.supplierName?.trim().orEmpty().ifBlank { fallbackSupplier.trim() }
        val notifyEnabled = customRule?.notifyEnabled ?: true

        val mode = KitchenCountingMode.fromId(item.countingMode)
        val safeUsable = currentStock.coerceAtLeast(0.0)
        val sealedCount = if (mode.usesSealedOpened) {
            explicitSealed ?: decomposeUsableToSealedOpened(item, safeUsable).first
        } else 0

        val qtyStatus = evaluateStockStatus(safeUsable, effMinQty)
        val sealedTriggered = mode.usesSealedOpened && effMinSealed != null && effMinSealed > 0 && sealedCount <= effMinSealed
        val isZeroSealedUrgent = mode.usesSealedOpened && effMinSealed != null && effMinSealed > 0 && sealedCount == 0

        val finalStatus = when {
            safeUsable <= 0.0001 || (isZeroSealedUrgent && effTier == 1 && (item.name.contains("milk", ignoreCase = true) && !item.name.contains("condensed", ignoreCase = true))) -> KitchenStockStatus.RED
            qtyStatus == KitchenStockStatus.RED -> KitchenStockStatus.RED
            qtyStatus == KitchenStockStatus.ORANGE || sealedTriggered -> KitchenStockStatus.ORANGE
            else -> KitchenStockStatus.GREEN
        }
        if (finalStatus == KitchenStockStatus.GREEN) return null

        val reason = when {
            safeUsable <= 0.0001 -> "Out of stock"
            isZeroSealedUrgent -> "0 sealed ${item.containerLabel.ifBlank { "packs" }} left"
            sealedTriggered -> "Only $sealedCount sealed ${item.containerLabel.ifBlank { "pack" }} left (order @ ≤$effMinSealed)"
            else -> "Below ${formatHumanUnitQty(effMinQty, item.unitLabel)}"
        }

        val target = max(item.targetStockLevel, effMinQty * 1.5)
        val deficit = max(target - safeUsable, effMinQty)
        val safePack = if (item.packSize > 0.0) item.packSize else 1.0
        val packsNeeded = if (mode.usesSealedOpened) {
            max(1, ceil(deficit / safePack).toInt())
        } else 0
        val suggestedQty = if (packsNeeded > 0) {
            roundTo2Decimals(packsNeeded * safePack)
        } else {
            roundTo2Decimals(deficit)
        }
        val orderStatus = if (finalStatus == KitchenStockStatus.RED) "URGENT — ORDER NOW" else "REORDER SOON"

        return KitchenReorderRecommendation(
            item = item,
            currentStock = roundTo2Decimals(safeUsable),
            minimumRequiredStock = roundTo2Decimals(effMinQty),
            suggestedPurchaseQty = suggestedQty,
            suggestedPacksToOrder = packsNeeded,
            status = finalStatus,
            orderStatusLabel = orderStatus,
            alertReason = reason,
            supplierName = effSupplier,
            sealedPacksRemaining = sealedCount,
            priorityTier = effTier,
            notifyEnabled = notifyEnabled
        )
    }

    fun computeVarianceRows(
        items: List<KitchenInventoryItemEntity>,
        openingEntries: List<KitchenInventoryEntryEntity>,
        closingEntries: List<KitchenInventoryEntryEntity>,
        posUsageByKitchenId: Map<String, Double> = emptyMap(),
        purchasedInByKitchenId: Map<String, Pair<Double, Double>> = emptyMap(),
        carryoverFromDate: String? = null,
        internalUsageByKitchenId: Map<String, Double> = emptyMap(),
        alertRulesById: Map<String, KitchenAlertRule> = emptyMap(),
        lastSupplierByKitchenId: Map<String, String> = emptyMap()
    ): List<KitchenVarianceRow> {
        val openingByItem = openingEntries.associateBy { it.itemId }
        val closingByItem = closingEntries.associateBy { it.itemId }

        return items.filter { it.isActive }.map { item ->
            val openEntry = openingByItem[item.id]
            val closeEntry = closingByItem[item.id]
            val mode = KitchenCountingMode.fromId(item.countingMode)
            val (cartonSize, cartonLabel) = resolveCartonSpec(item)
            val openQty = openEntry?.let { entry ->
                if (mode.usesSealedOpened &&
                    entry.packSizeSnapshot > 0.0 &&
                    item.packSize > 0.0 &&
                    abs(entry.packSizeSnapshot - item.packSize) > 0.01
                ) {
                    calculateTotalUsableQty(
                        countingMode = item.countingMode,
                        packSize = item.packSize,
                        sealedQty = entry.sealedQty,
                        openedQty = entry.openedQty,
                        openedRemainingQty = entry.openedRemainingQty
                    )
                } else {
                    entry.totalUsableQty
                }
            }
            val inPair = purchasedInByKitchenId[item.id]
            val purchasedInQty = roundTo2Decimals((inPair?.first ?: 0.0).coerceAtLeast(0.0))
            val purchasedInPacks = roundTo2Decimals((inPair?.second ?: 0.0).coerceAtLeast(0.0))
            val availableQty = when {
                openQty != null -> roundTo2Decimals(openQty + purchasedInQty)
                purchasedInQty > 0.0 -> purchasedInQty
                else -> null
            }
            val closeQty = closeEntry?.totalUsableQty
            val waste = closeEntry?.wastageQty ?: 0.0
            val internalOnly = (internalUsageByKitchenId[item.id] ?: 0.0).coerceAtLeast(0.0)
            val internalUsedQty = roundTo2Decimals(internalOnly + waste)
            val consumed = if (availableQty != null && closeQty != null) {
                roundTo2Decimals((availableQty - closeQty - waste).coerceAtLeast(0.0))
            } else null

            val posVal = posUsageByKitchenId[item.id]
            val posExpectedUsed = posVal?.let { roundTo2Decimals(it) }
            val posExpectedPacks = if (posExpectedUsed != null && mode.usesSealedOpened && item.packSize > 0.0) {
                roundTo2Decimals(posExpectedUsed / item.packSize)
            } else null

            val algoRemainingQty = availableQty?.let {
                roundTo2Decimals((it - (posExpectedUsed ?: 0.0) - internalUsedQty).coerceAtLeast(0.0))
            }
            val presentStockQty = closeQty ?: algoRemainingQty
            val presentStockSource = when {
                closeQty != null -> "VERIFIED"
                algoRemainingQty != null -> "LIVE_ALGO"
                else -> "UNSET"
            }
            val doubleCheckDiff = if (closeQty != null && algoRemainingQty != null) {
                roundTo2Decimals(closeQty - algoRemainingQty)
            } else null
            val diffSeverity = computeDiffSeverity(item, doubleCheckDiff, availableQty)

            val totalOutQty = roundTo2Decimals((posExpectedUsed ?: 0.0) + internalUsedQty)
            val customRule = alertRulesById[item.id]
            val defaultRule = defaultAlertRuleForItem(item)
            val effTier = customRule?.priorityTier ?: defaultRule.priorityTier
            val effSupplier = customRule?.supplierName?.trim().orEmpty()
                .ifBlank { lastSupplierByKitchenId[item.id].orEmpty() }
            val explicitSealed = closeEntry?.sealedQty
            val alertCheck = presentStockQty?.let {
                computeReorderWithRule(item, it, customRule, explicitSealed, effSupplier)
            }
            val status = when {
                alertCheck != null -> alertCheck.status
                closeEntry != null -> KitchenStockStatus.fromId(closeEntry.stockStatus)
                algoRemainingQty != null -> evaluateStockStatus(algoRemainingQty, customRule?.alertThresholdQty ?: item.minStockThreshold)
                openEntry != null -> KitchenStockStatus.fromId(openEntry.stockStatus)
                else -> KitchenStockStatus.GREEN
            }
            KitchenVarianceRow(
                item = item,
                openingQty = openQty,
                closingQty = closeQty,
                wastageQty = roundTo2Decimals(waste),
                wastageReason = closeEntry?.wastageReason.orEmpty(),
                consumedQty = consumed,
                latestStatus = status,
                carryoverFromDate = carryoverFromDate,
                cartonSize = cartonSize,
                cartonLabel = cartonLabel,
                openingSealedQty = openEntry?.sealedQty ?: 0,
                openingOpenedQty = openEntry?.openedQty ?: 0,
                openingOpenedRemainingQty = openEntry?.openedRemainingQty ?: 0.0,
                purchasedInQty = purchasedInQty,
                purchasedInPacks = purchasedInPacks,
                availableQty = availableQty,
                closingSealedQty = closeEntry?.sealedQty,
                closingOpenedQty = closeEntry?.openedQty,
                closingOpenedRemainingQty = closeEntry?.openedRemainingQty,
                posExpectedUsed = posExpectedUsed,
                posExpectedPacks = posExpectedPacks,
                internalUsedQty = internalUsedQty,
                algoRemainingQty = algoRemainingQty,
                presentStockQty = presentStockQty,
                presentStockSource = presentStockSource,
                doubleCheckDiff = doubleCheckDiff,
                diffSeverity = diffSeverity,
                totalOutQty = totalOutQty,
                priorityTier = effTier,
                supplierName = effSupplier,
                alertReason = alertCheck?.alertReason.orEmpty()
            )
        }
    }

    fun canSubmitShift(existingShift: KitchenInventoryShiftEntity?): Boolean {
        return existingShift?.status != "SUBMITTED"
    }

    fun formatQty(qty: Double, unitLabel: String): String {
        val rounded = if (qty % 1.0 == 0.0) {
            qty.toLong().toString()
        } else {
            String.format(Locale.US, "%.1f", qty).trimEnd('0').trimEnd('.')
        }
        return if (unitLabel.isBlank()) rounded else "$rounded $unitLabel"
    }

    fun roundTo2Decimals(value: Double): Double =
        (value * 100.0).roundToInt() / 100.0
}

/**
 * Exact 47 configured items across 3 populated storage zones plus the configurable empty
 * Outside Freezer category (0 items seeded by design).
 */
object KitchenInventorySeedCatalog {

    private fun item(
        id: String,
        name: String,
        emoji: String,
        section: KitchenSection,
        mode: KitchenCountingMode,
        unit: String,
        container: String,
        packSize: Double,
        minThreshold: Double,
        targetLevel: Double,
        orderIndex: Int
    ) = KitchenInventoryItemEntity(
        id = id,
        name = name,
        iconEmoji = emoji,
        sectionId = section.id,
        countingMode = mode.id,
        unitLabel = unit,
        containerLabel = container,
        packSize = packSize,
        minStockThreshold = minThreshold,
        targetStockLevel = targetLevel,
        orderIndex = orderIndex,
        isDefault = true,
        isActive = true,
        updatedAt = 0L
    )

    fun defaultItems(): List<KitchenInventoryItemEntity> = listOf(
        // ==================== 1. DEEP FREEZER (6 items) ====================
        item("df_french_fries", "French Fries", "🍟", KitchenSection.DEEP_FREEZER, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 2500.0, 2500.0, 7500.0, 1),
        item("df_ice_cream", "Ice Cream", "🍨", KitchenSection.DEEP_FREEZER, KitchenCountingMode.SEALED_AND_PERCENTAGE, "tubs", "tubs", 1.0, 1.5, 4.0, 2),
        item("df_whipped_cream", "Whipped Cream", "🥛", KitchenSection.DEEP_FREEZER, KitchenCountingMode.SEALED_AND_ML, "ml", "packets", 1000.0, 1000.0, 3000.0, 3),
        item("df_mozzarella_cheese", "Mozzarella Cheese", "🧀", KitchenSection.DEEP_FREEZER, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 1000.0, 1000.0, 2000.0, 4),
        item("df_ice", "Ice", "🧊", KitchenSection.DEEP_FREEZER, KitchenCountingMode.DIRECT_GRAMS, "g", "", 1.0, 2000.0, 5000.0, 5),
        item("df_sweet_corn", "Sweet Corn", "🌽", KitchenSection.DEEP_FREEZER, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 1000.0, 1000.0, 2000.0, 6),

        // ==================== 2. REFRIGERATOR / FREEZER (8 items) ====================
        item("rf_paneer", "Paneer", "🧈", KitchenSection.REFRIGERATOR_FREEZER, KitchenCountingMode.DIRECT_GRAMS, "g", "", 1.0, 200.0, 1000.0, 1),
        item("rf_thousand_island_sauce", "Thousand Island Sauce", "🥣", KitchenSection.REFRIGERATOR_FREEZER, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 1000.0, 500.0, 2000.0, 2),
        item("rf_melted_cheese_sauce", "Melted Cheese Sauce", "🧀", KitchenSection.REFRIGERATOR_FREEZER, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 1000.0, 500.0, 2000.0, 3),
        item("rf_butter", "Butter", "🧈", KitchenSection.REFRIGERATOR_FREEZER, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 500.0, 500.0, 1500.0, 4),
        item("rf_cucumber", "Cucumber", "🥒", KitchenSection.REFRIGERATOR_FREEZER, KitchenCountingMode.DIRECT_GRAMS, "g", "", 1.0, 500.0, 1500.0, 5),
        item("rf_shimla_mirch", "Shimla Mirch", "🫑", KitchenSection.REFRIGERATOR_FREEZER, KitchenCountingMode.DIRECT_GRAMS, "g", "", 1.0, 400.0, 1000.0, 6),
        item("rf_olives", "Olives", "🫒", KitchenSection.REFRIGERATOR_FREEZER, KitchenCountingMode.SEALED_AND_GRAMS, "g", "jars", 450.0, 300.0, 900.0, 7),
        item("rf_jalapeno", "Jalapeno", "🌶️", KitchenSection.REFRIGERATOR_FREEZER, KitchenCountingMode.SEALED_AND_GRAMS, "g", "jars", 450.0, 300.0, 900.0, 8),

        // ==================== 3. OUTSIDE FREEZER (0 items — configurable empty category) ====================

        // ==================== 4. NORMAL TEMPERATURE STORAGE (33 items) ====================
        item("nt_onion", "Onion", "🧅", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_GRAMS, "g", "", 1.0, 1000.0, 3000.0, 1),
        item("nt_peanut_butter", "Peanut Butter", "🥜", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "jars", 1000.0, 500.0, 2000.0, 2),
        item("nt_nutella_spread", "Nutella Spread", "🍫", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "jars", 750.0, 400.0, 1500.0, 3),
        item("nt_lotus_biscoff_spread", "Lotus Biscoff Spread", "🍪", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "jars", 400.0, 300.0, 800.0, 4),
        item("nt_honey", "Honey", "🍯", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 500.0, 300.0, 1000.0, 5),
        item("nt_peach_ice_tea", "Peach Ice Tea", "🍑", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 500.0, 500.0, 1500.0, 6),
        item("nt_lemon_ice_tea", "Lemon Ice Tea", "🍋", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 500.0, 500.0, 1500.0, 7),
        item("nt_chaat_masala", "Chaat Masala", "🧂", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 100.0, 100.0, 300.0, 8),
        item("nt_hot_cups", "Hot Cups", "☕", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 50.0, 200.0, 9),
        item("nt_cold_cups", "Cold Cups", "🥤", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 50.0, 200.0, 10),
        item("nt_cinnamon", "Cinnamon", "🪵", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 100.0, 100.0, 300.0, 11),
        item("nt_condensed_milk", "Condensed Milk", "🥛", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 210.0, 2100.0, 6300.0, 12),
        item("nt_dustbin_bags", "Dustbin Bags", "🗑️", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 15.0, 50.0, 13),
        item("nt_bread", "Bread", "🍞", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 20.0, 60.0, 14),
        item("nt_coffee_packets", "Coffee Packets", "☕", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 1000.0, 6000.0, 12000.0, 15),
        item("nt_tissue_paper", "Tissue Paper", "🧻", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 100.0, 500.0, 16),
        item("nt_sandwich_boxes", "Sandwich Boxes", "🥪", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 30.0, 100.0, 17),
        item("nt_fries_boxes", "Fries Boxes", "🍟", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 30.0, 100.0, 18),
        item("nt_hand_wash", "Hand Wash", "🧼", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 500.0, 300.0, 1000.0, 19),
        item("nt_hand_sanitizer", "Hand Sanitizer", "🧴", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 500.0, 300.0, 1000.0, 20),
        item("nt_cranberry_juice", "Cranberry Juice", "🧃", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 1000.0, 1000.0, 3000.0, 21),
        item("nt_peri_peri_masala", "Peri Peri Masala", "🌶️", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_GRAMS, "g", "packets", 250.0, 200.0, 500.0, 22),
        item("nt_hazelnut_monin_syrup", "Hazelnut Monin Syrup", "🌰", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 700.0, 701.0, 2100.0, 23),
        item("nt_vanilla_monin_syrup", "Vanilla Monin Syrup", "🌼", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 700.0, 701.0, 2100.0, 24),
        item("nt_caramel_monin_syrup", "Caramel Monin Syrup", "🍮", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_ML, "ml", "bottles", 700.0, 701.0, 2100.0, 25),
        item("nt_tomato_sauce_sachets", "Tomato Sauce Sachets", "🍅", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 50.0, 200.0, 26),
        item("nt_sugar_sachets", "Sugar Sachets", "🍬", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 50.0, 200.0, 27),
        item("nt_oil_packets", "Oil Packets", "🫗", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.SEALED_AND_ML, "ml", "packets", 1000.0, 1000.0, 3000.0, 28),
        item("nt_banana", "Banana", "🍌", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 6.0, 18.0, 29),
        item("nt_gloves", "Gloves", "🧤", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 20.0, 100.0, 30),
        item("nt_shower_caps", "Shower Caps", "🧢", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 20.0, 100.0, 31),
        item("nt_straws", "Straws", "🥤", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 50.0, 200.0, 32),
        item("nt_spoons", "Spoons", "🥄", KitchenSection.NORMAL_TEMPERATURE, KitchenCountingMode.DIRECT_PIECES, "pcs", "", 1.0, 50.0, 200.0, 33)
    )
}
