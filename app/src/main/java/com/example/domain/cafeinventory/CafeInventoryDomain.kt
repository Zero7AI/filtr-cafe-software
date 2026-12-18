package com.example.domain.cafeinventory

import com.example.data.entity.CafeInventorySkuEntity
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

data class StockInDraft(
    val addSealed: Int = 0,
    val addUnsealed: Double = 0.0,
    val addGrams: Int = 0,
    val restocked: Boolean = false
)

data class ClosingDraft(
    val sealed: Int = 0,
    val unsealed: Double = 0.0,
    val grams: Int = 0,
    val status: String = "SUFFICIENT",
    val checked: Boolean = false
)

data class CafeLogEntryItem(
    val skuId: String,
    val name: String,
    val detail: String
)

data class StockInSubmitResult(
    val updatedSkus: List<CafeInventorySkuEntity>,
    val logEntries: List<CafeLogEntryItem>
)

data class ClosingSubmitResult(
    val updatedSkus: List<CafeInventorySkuEntity>,
    val logEntries: List<CafeLogEntryItem>
)

object CafeInventoryCatalog {

    fun defaultSkus(nowMs: Long = 0L): List<CafeInventorySkuEntity> {
        var idx = 0
        fun sku(
            id: String,
            name: String,
            section: String,
            type: String,
            pairGroup: String? = null,
            unit: String = "",
            minThreshold: Double = 0.0
        ): CafeInventorySkuEntity = CafeInventorySkuEntity(
            id = id,
            name = name,
            section = section,
            type = type,
            pairGroup = pairGroup,
            unit = unit,
            orderIndex = idx++,
            sealed = 0,
            unsealed = 0.0,
            grams = 0,
            status = "SUFFICIENT",
            minThreshold = minThreshold,
            usedToday = 0.0,
            openingSealed = 0,
            openingGrams = 0,
            stockInTodaySealed = 0,
            stockInTodayGrams = 0,
            updatedAt = nowMs
        )

        return listOf(
            // SECTION A: CAFE & KITCHEN (34 base + 2 added SKUs)
            sku("milk", "Milk", "KITCHEN", "DUAL_MILK", unit = "pkts", minThreshold = 4.0),
            sku("condensed_milk", "Condensed Milk", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 3.0),
            sku("whipped_cream", "Whipped Cream", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 2.0),
            sku("sweet_corn", "Sweet Corn", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 2.0),
            sku("ice_cream", "Ice Cream", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 2.0),
            sku("ice", "Ice", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 2.0),
            sku("honey", "Honey", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 1.0),
            sku("choc_syrup", "Chocolate Syrup", "KITCHEN", "SEALED", unit = "btls", minThreshold = 1.0),
            sku("biscoff", "Biscoff", "KITCHEN", "SEALED", unit = "jars", minThreshold = 1.0),
            sku("nutella", "Nutella Spread", "KITCHEN", "SEALED", unit = "jars", minThreshold = 1.0),
            sku("hazelnut_syrup", "Hazelnut Syrup", "KITCHEN", "SEALED", unit = "btls", minThreshold = 2.0),
            sku("vanilla_syrup", "Vanilla Syrup", "KITCHEN", "SEALED", unit = "btls", minThreshold = 2.0),
            sku("caramel_syrup", "Caramel Syrup", "KITCHEN", "SEALED", unit = "btls", minThreshold = 2.0),
            sku("coffee_packet", "Coffee Packet", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 4.0),
            sku("tiramisu_syrup", "Tiramisu Syrup", "KITCHEN", "SEALED", unit = "btls", minThreshold = 1.0),
            sku("coconut_syrup", "Coconut Syrup", "KITCHEN", "SEALED", unit = "btls", minThreshold = 1.0),
            sku("peach_iced_tea", "Peach Iced Tea", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 2.0),
            sku("lemon_iced_tea", "Lemon Iced Tea", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 2.0),
            sku("peanut_butter", "Peanut Butter", "KITCHEN", "SEALED", unit = "jars", minThreshold = 1.0),
            sku("water_bottle", "Water Packaged Bottle", "KITCHEN", "SEALED", unit = "packs", minThreshold = 2.0),
            sku("olives", "Olives", "KITCHEN", "SEALED", pairGroup = "olives_jalapeno", unit = "pkts", minThreshold = 1.0),
            sku("jalapeno", "Jalapeño", "KITCHEN", "SEALED", pairGroup = "olives_jalapeno", unit = "pkts", minThreshold = 1.0),
            sku("thousand_island", "Thousand Island Dressing", "KITCHEN", "SEALED", pairGroup = "dressings", unit = "pkts", minThreshold = 1.0),
            sku("cheese_dip", "Cheese Dip Dressing", "KITCHEN", "SEALED", pairGroup = "dressings", unit = "pkts", minThreshold = 1.0),
            sku("paneer", "Paneer", "KITCHEN", "GRAMS", unit = "g", minThreshold = 500.0),
            sku("green_chutney", "Green Chutney", "KITCHEN", "HYBRID", unit = "pkts", minThreshold = 1.0),
            sku("sugar_pouch", "Sugar Pouch", "KITCHEN", "STATUS"),
            sku("sauce_pouch", "Sauce Pouch", "KITCHEN", "STATUS"),
            sku("onion", "Onion", "KITCHEN", "STATUS", pairGroup = "veg_pair"),
            sku("cucumber", "Cucumber", "KITCHEN", "STATUS", pairGroup = "veg_pair"),
            sku("oregano", "Oregano", "KITCHEN", "STATUS", pairGroup = "spice_trio"),
            sku("chilli_flakes", "Chilli Flakes", "KITCHEN", "STATUS", pairGroup = "spice_trio"),
            sku("chaat_masala", "Chaat Masala", "KITCHEN", "STATUS", pairGroup = "spice_trio"),
            sku("bread", "Bread", "KITCHEN", "STATUS"),

            // SECTION B: PACKAGING (7 SKUs)
            sku("fries_plate", "Fries Plate", "PACKAGING", "STATUS"),
            sku("sandwich_plate", "Sandwich Plate", "PACKAGING", "STATUS"),
            sku("straw_6mm", "Straw 6mm", "PACKAGING", "SEALED", pairGroup = "straws", unit = "pkts", minThreshold = 2.0),
            sku("straw_8mm", "Straw 8mm", "PACKAGING", "SEALED", pairGroup = "straws", unit = "pkts", minThreshold = 2.0),
            sku("tissue", "Tissue", "PACKAGING", "SEALED", unit = "pkts", minThreshold = 2.0),
            sku("bill_paper", "Bill Rolling Paper", "PACKAGING", "SEALED", unit = "rolls", minThreshold = 2.0),
            sku("dustbin_bags", "Dustbin Bags", "PACKAGING", "SEALED", unit = "rolls", minThreshold = 2.0),

            // Added SKUs (appended so existing 0..40 orderIndex values never collide on upgraded devices)
            sku("fries_packet", "Fries Packet", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 2.0),
            sku("peri_peri_masala", "Peri Peri Masala", "KITCHEN", "SEALED", unit = "pkts", minThreshold = 1.0)
        )
    }

    fun generateSkuId(name: String, existingIds: Set<String>): String {
        val baseSlug = name.trim()
            .lowercase()
            .replace(Regex("[^a-z0-9]+"), "_")
            .trim('_')
        val normalized = if (baseSlug.isBlank() || !baseSlug.first().isLetter()) {
            if (baseSlug.isBlank()) "custom_item" else "custom_$baseSlug"
        } else {
            baseSlug
        }
        if (normalized !in existingIds) return normalized
        var suffix = 2
        while ("${normalized}_$suffix" in existingIds) {
            suffix++
        }
        return "${normalized}_$suffix"
    }
}

object CafeInventoryMath {

    fun round2(value: Double): Double = (value * 100.0).roundToInt() / 100.0

    fun formatDecimal(value: Double): String {
        val rounded = round2(value)
        return if (rounded % 1.0 == 0.0) {
            rounded.toInt().toString()
        } else {
            rounded.toString()
        }
    }

    fun isLow(sku: CafeInventorySkuEntity): Boolean {
        return when (sku.type) {
            "STATUS" -> sku.status == "NOT_SUFFICIENT"
            "HYBRID" -> sku.status == "NOT_SUFFICIENT" || sku.sealed <= sku.minThreshold.toInt()
            "GRAMS" -> sku.grams <= sku.minThreshold.toInt()
            else -> sku.sealed <= sku.minThreshold.toInt()
        }
    }

    fun applyStockIn(
        skus: List<CafeInventorySkuEntity>,
        drafts: Map<String, StockInDraft>,
        nowMs: Long
    ): StockInSubmitResult {
        val updatedSkus = mutableListOf<CafeInventorySkuEntity>()
        val logEntries = mutableListOf<CafeLogEntryItem>()

        skus.forEach { sku ->
            val draft = drafts[sku.id]
            if (draft == null) {
                updatedSkus.add(sku)
                return@forEach
            }

            when (sku.type) {
                "DUAL_MILK" -> {
                    val addS = draft.addSealed.coerceAtLeast(0)
                    val addU = round2(draft.addUnsealed.coerceAtLeast(0.0))
                    if (addS > 0 || addU > 0.0) {
                        val newS = sku.sealed + addS
                        val newU = round2(sku.unsealed + addU)
                        updatedSkus.add(
                            sku.copy(
                                sealed = newS,
                                unsealed = newU,
                                stockInTodaySealed = sku.stockInTodaySealed + addS,
                                updatedAt = nowMs
                            )
                        )
                        logEntries.add(
                            CafeLogEntryItem(
                                skuId = sku.id,
                                name = sku.name,
                                detail = "Stock In: ${sku.sealed} + $addS = $newS sealed (${formatDecimal(newU)} open)"
                            )
                        )
                    } else {
                        updatedSkus.add(sku)
                    }
                }

                "GRAMS" -> {
                    val addG = draft.addGrams.coerceAtLeast(0)
                    if (addG > 0) {
                        val newG = sku.grams + addG
                        updatedSkus.add(
                            sku.copy(
                                grams = newG,
                                stockInTodayGrams = sku.stockInTodayGrams + addG,
                                updatedAt = nowMs
                            )
                        )
                        logEntries.add(
                            CafeLogEntryItem(
                                skuId = sku.id,
                                name = sku.name,
                                detail = "Stock In: ${sku.grams}g + ${addG}g = ${newG}g"
                            )
                        )
                    } else {
                        updatedSkus.add(sku)
                    }
                }

                "HYBRID" -> {
                    val addS = draft.addSealed.coerceAtLeast(0)
                    if (draft.restocked || addS > 0) {
                        val newS = sku.sealed + addS
                        val newStatus = if (draft.restocked || addS > 0) "SUFFICIENT" else sku.status
                        updatedSkus.add(
                            sku.copy(
                                sealed = newS,
                                status = newStatus,
                                stockInTodaySealed = sku.stockInTodaySealed + addS,
                                updatedAt = nowMs
                            )
                        )
                        logEntries.add(
                            CafeLogEntryItem(
                                skuId = sku.id,
                                name = sku.name,
                                detail = "Stock In: ${sku.sealed} + $addS = $newS pkts · Status ${if (newStatus == "SUFFICIENT") "Sufficient" else "Low"}"
                            )
                        )
                    } else {
                        updatedSkus.add(sku)
                    }
                }

                "STATUS" -> {
                    if (draft.restocked) {
                        updatedSkus.add(
                            sku.copy(
                                status = "SUFFICIENT",
                                updatedAt = nowMs
                            )
                        )
                        logEntries.add(
                            CafeLogEntryItem(
                                skuId = sku.id,
                                name = sku.name,
                                detail = "Restocked → Marked Sufficient"
                            )
                        )
                    } else {
                        updatedSkus.add(sku)
                    }
                }

                else -> { // SEALED
                    val addS = draft.addSealed.coerceAtLeast(0)
                    if (addS > 0) {
                        val newS = sku.sealed + addS
                        updatedSkus.add(
                            sku.copy(
                                sealed = newS,
                                stockInTodaySealed = sku.stockInTodaySealed + addS,
                                updatedAt = nowMs
                            )
                        )
                        logEntries.add(
                            CafeLogEntryItem(
                                skuId = sku.id,
                                name = sku.name,
                                detail = "Stock In: ${sku.sealed} + $addS = $newS ${sku.unit}"
                            )
                        )
                    } else {
                        updatedSkus.add(sku)
                    }
                }
            }
        }

        return StockInSubmitResult(updatedSkus = updatedSkus, logEntries = logEntries)
    }

    fun applyClosingStock(
        skus: List<CafeInventorySkuEntity>,
        drafts: Map<String, ClosingDraft>,
        nowMs: Long
    ): ClosingSubmitResult {
        val updatedSkus = mutableListOf<CafeInventorySkuEntity>()
        val logEntries = mutableListOf<CafeLogEntryItem>()

        skus.forEach { sku ->
            val draft = drafts[sku.id]
            val closingSealed = (draft?.sealed ?: sku.sealed).coerceAtLeast(0)
            val closingUnsealed = round2((draft?.unsealed ?: sku.unsealed).coerceAtLeast(0.0))
            val closingGrams = (draft?.grams ?: sku.grams).coerceAtLeast(0)
            val closingStatus = draft?.status ?: sku.status

            when (sku.type) {
                "DUAL_MILK" -> {
                    val used = (sku.sealed - closingSealed).coerceAtLeast(0).toDouble()
                    val openCycle = sku.openingSealed
                    val stockInCycle = sku.stockInTodaySealed
                    updatedSkus.add(
                        sku.copy(
                            sealed = closingSealed,
                            unsealed = closingUnsealed,
                            usedToday = used,
                            openingSealed = closingSealed,
                            stockInTodaySealed = 0,
                            updatedAt = nowMs
                        )
                    )
                    logEntries.add(
                        CafeLogEntryItem(
                            skuId = sku.id,
                            name = sku.name,
                            detail = "Opening $openCycle + Stock In $stockInCycle − Closing $closingSealed = Used ${used.toInt()} pkts (Open: ${formatDecimal(closingUnsealed)})"
                        )
                    )
                }

                "GRAMS" -> {
                    val used = (sku.grams - closingGrams).coerceAtLeast(0).toDouble()
                    val openCycle = sku.openingGrams
                    val stockInCycle = sku.stockInTodayGrams
                    updatedSkus.add(
                        sku.copy(
                            grams = closingGrams,
                            usedToday = used,
                            openingGrams = closingGrams,
                            stockInTodayGrams = 0,
                            updatedAt = nowMs
                        )
                    )
                    logEntries.add(
                        CafeLogEntryItem(
                            skuId = sku.id,
                            name = sku.name,
                            detail = "Opening ${openCycle}g + Stock In ${stockInCycle}g − Closing ${closingGrams}g = Used ${used.toInt()}g"
                        )
                    )
                }

                "HYBRID" -> {
                    val used = (sku.sealed - closingSealed).coerceAtLeast(0).toDouble()
                    updatedSkus.add(
                        sku.copy(
                            sealed = closingSealed,
                            status = closingStatus,
                            usedToday = used,
                            openingSealed = closingSealed,
                            stockInTodaySealed = 0,
                            updatedAt = nowMs
                        )
                    )
                    logEntries.add(
                        CafeLogEntryItem(
                            skuId = sku.id,
                            name = sku.name,
                            detail = "Status ${if (closingStatus == "SUFFICIENT") "Sufficient" else "Low"} · Closing $closingSealed pkts (Used: ${used.toInt()})"
                        )
                    )
                }

                "STATUS" -> {
                    updatedSkus.add(
                        sku.copy(
                            status = closingStatus,
                            usedToday = 0.0,
                            updatedAt = nowMs
                        )
                    )
                    logEntries.add(
                        CafeLogEntryItem(
                            skuId = sku.id,
                            name = sku.name,
                            detail = "Closing Status: ${if (closingStatus == "SUFFICIENT") "Sufficient" else "Not Sufficient"}"
                        )
                    )
                }

                else -> { // SEALED
                    val used = (sku.sealed - closingSealed).coerceAtLeast(0).toDouble()
                    val openCycle = sku.openingSealed
                    val stockInCycle = sku.stockInTodaySealed
                    updatedSkus.add(
                        sku.copy(
                            sealed = closingSealed,
                            usedToday = used,
                            openingSealed = closingSealed,
                            stockInTodaySealed = 0,
                            updatedAt = nowMs
                        )
                    )
                    logEntries.add(
                        CafeLogEntryItem(
                            skuId = sku.id,
                            name = sku.name,
                            detail = "Opening $openCycle + Stock In $stockInCycle − Closing $closingSealed = Used ${used.toInt()} ${sku.unit}"
                        )
                    )
                }
            }
        }

        return ClosingSubmitResult(updatedSkus = updatedSkus, logEntries = logEntries)
    }

    fun formatWhatsAppOrderList(skus: List<CafeInventorySkuEntity>): String {
        val lowItems = skus.filter { isLow(it) }
        if (lowItems.isEmpty()) return ""
        val lines = mutableListOf("*FILTR COFFEE — ORDER LIST*")
        lowItems.forEach { s ->
            when (s.type) {
                "STATUS" -> lines.add("• ${s.name}: Restock needed")
                "GRAMS" -> lines.add("• ${s.name}: ${s.grams}g left (Min ${s.minThreshold.toInt()}g)")
                else -> lines.add("• ${s.name}: ${s.sealed} ${s.unit} left (Min ${s.minThreshold.toInt()})")
            }
        }
        return lines.joinToString("\n")
    }

    fun encodeLogEntries(entries: List<CafeLogEntryItem>): String {
        val arr = JSONArray()
        entries.forEach { e ->
            arr.put(
                JSONObject().apply {
                    put("skuId", e.skuId)
                    put("name", e.name)
                    put("detail", e.detail)
                }
            )
        }
        return arr.toString()
    }

    fun decodeLogEntries(json: String): List<CafeLogEntryItem> {
        if (json.isBlank()) return emptyList()
        return try {
            val arr = JSONArray(json)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    add(
                        CafeLogEntryItem(
                            skuId = obj.optString("skuId", ""),
                            name = obj.optString("name", ""),
                            detail = obj.optString("detail", "")
                        )
                    )
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }
}
