package com.example.data.entity

import androidx.room.Entity
import androidx.room.PrimaryKey
import java.util.Locale

@Entity(tableName = "inventory_items")
data class InventoryItemEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Int = 0,
    val name: String,
    val category: String = "",
    val unit: String = "kg", // kg, L, g, ml, pcs, pack
    val standardQuantity: Double = 1.0, // pack size (5kg brick = 5, 250g pack = 250)
    val defaultPrice: Double = 0.0, // price per pack
    val currentStock: Double = 0.0, // current stock in number of packs
    val isActive: Boolean = true
)

private val CONTAINER_UNITS = setOf("packet", "packets", "pack", "packs", "can", "cans", "tin", "tins", "box", "boxes", "bottle", "bottles", "btl", "btls", "jar", "jars", "pouch", "pouches", "bag", "bags", "case", "cases", "carton", "cartons")
private val KG_UNITS = setOf("kg", "kgs", "kilogram", "kilograms")
private val G_UNITS = setOf("g", "gm", "gms", "gram", "grams")
private val LITER_UNITS = setOf("l", "lt", "ltr", "ltrs", "liter", "liters", "litre", "litres")
private val ML_UNITS = setOf("ml", "mls", "milliliter", "milliliters", "millilitre", "millilitres")
private val PCS_UNITS = setOf("pcs", "pc", "piece", "pieces")

fun resolveCompatibleRecipeUnit(requestedUnit: String?, inventoryUnit: String?): String {
    val req = requestedUnit.orEmpty().trim().lowercase(Locale.US)
    val invU = inventoryUnit.orEmpty().trim().lowercase(Locale.US)
    return when {
        invU in LITER_UNITS || invU in ML_UNITS -> {
            if (req in LITER_UNITS || req in KG_UNITS) "L" else "ml"
        }
        invU in KG_UNITS || invU in G_UNITS -> {
            if (req in KG_UNITS || req in LITER_UNITS) "kg" else "g"
        }
        invU in CONTAINER_UNITS && invU !in PCS_UNITS -> {
            when {
                req in CONTAINER_UNITS && req !in PCS_UNITS -> "pack"
                req in KG_UNITS || req in LITER_UNITS -> "kg"
                else -> "g"
            }
        }
        invU in PCS_UNITS || invU.isBlank() -> "pcs"
        else -> inventoryUnit.orEmpty().trim().ifBlank { "pcs" }
    }
}

fun calculatePacksAndCost(
    quantity: Double,
    consumedUnit: String,
    item: InventoryItemEntity
): Pair<Double, Double> {
    if (quantity <= 0.0) return Pair(0.0, 0.0)

    val rawU1 = consumedUnit.trim().lowercase(Locale.US)
    val u2 = item.unit.trim().lowercase(Locale.US)
    val isExplicitContainer = rawU1 in CONTAINER_UNITS
    val isMetric1 = rawU1 in KG_UNITS || rawU1 in G_UNITS || rawU1 in LITER_UNITS || rawU1 in ML_UNITS
    val isMetricOrPack2 = u2 in KG_UNITS || u2 in G_UNITS || u2 in LITER_UNITS || u2 in ML_UNITS || u2 in CONTAINER_UNITS
    val u1 = if (!isExplicitContainer && rawU1 != u2 && !(isMetric1 && isMetricOrPack2)) {
        resolveCompatibleRecipeUnit(rawU1, u2).lowercase(Locale.US)
    } else {
        rawU1
    }
    val packSize = if (item.standardQuantity > 0.0) item.standardQuantity else 1.0
    val isPackItem = u2 in CONTAINER_UNITS

    val packs = when {
        // Explicit container unit (pack, box, bottle, etc.) represents whole packs directly
        u1 in CONTAINER_UNITS -> quantity
        // Same base unit or 1:1 density equivalent (kg<->L, g<->ml, pcs<->pcs): divide by packSize
        u1 == u2 ||
            (u1 in KG_UNITS && u2 in KG_UNITS) ||
            (u1 in LITER_UNITS && u2 in LITER_UNITS) ||
            (u1 in KG_UNITS && u2 in LITER_UNITS) ||
            (u1 in LITER_UNITS && u2 in KG_UNITS) ||
            (u1 in G_UNITS && u2 in ML_UNITS) ||
            (u1 in ML_UNITS && u2 in G_UNITS) ||
            (u1 in G_UNITS && u2 in G_UNITS) ||
            (u1 in ML_UNITS && u2 in ML_UNITS) ||
            (u1 in PCS_UNITS && u2 in PCS_UNITS) -> {
            quantity / packSize
        }
        (u1 in G_UNITS || u1 in ML_UNITS) && (u2 in KG_UNITS || u2 in LITER_UNITS) -> (quantity / 1000.0) / packSize
        (u1 in KG_UNITS || u1 in LITER_UNITS) && (u2 in G_UNITS || u2 in ML_UNITS) -> (quantity * 1000.0) / packSize
        isPackItem && (u1 in KG_UNITS || u1 in LITER_UNITS) -> {
            if (packSize > 10.0) (quantity * 1000.0) / packSize else quantity / packSize
        }
        isPackItem && (u1 in G_UNITS || u1 in ML_UNITS) -> {
            if (packSize > 10.0) quantity / packSize else (quantity / 1000.0) / packSize
        }
        else -> quantity / packSize
    }

    val cost = packs * item.defaultPrice
    return Pair(packs, cost)
}

