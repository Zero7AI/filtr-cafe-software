package com.example.data.entity

import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Single-source-of-truth live stock record for each of the 41 hard-coded Cafe & Packaging SKUs.
 */
@Entity(tableName = "cafe_inventory_skus")
data class CafeInventorySkuEntity(
    @PrimaryKey
    val id: String,
    val name: String,
    val section: String, // "KITCHEN" | "PACKAGING"
    val type: String, // "DUAL_MILK" | "SEALED" | "GRAMS" | "HYBRID" | "STATUS"
    val pairGroup: String? = null,
    val unit: String = "",
    val orderIndex: Int = 0,
    val sealed: Int = 0,
    val unsealed: Double = 0.0,
    val grams: Int = 0,
    val status: String = "SUFFICIENT", // "SUFFICIENT" | "NOT_SUFFICIENT"
    val minThreshold: Double = 0.0,
    val usedToday: Double = 0.0,
    val openingSealed: Int = 0,
    val openingGrams: Int = 0,
    val stockInTodaySealed: Int = 0,
    val stockInTodayGrams: Int = 0,
    val updatedAt: Long = 0L
)

/**
 * Timestamped audit log entry for Stock In arrivals and End-of-Day Closing Stock submissions.
 */
@Entity(tableName = "cafe_inventory_logs")
data class CafeInventoryLogEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0L,
    val dateKey: String, // yyyy-MM-dd
    val timestamp: Long,
    val eventType: String, // "STOCK_IN" | "CLOSING"
    val actorName: String,
    val entriesJson: String
)
