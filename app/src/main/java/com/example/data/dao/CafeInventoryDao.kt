package com.example.data.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.example.data.entity.CafeInventoryLogEntity
import com.example.data.entity.CafeInventorySkuEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface CafeInventoryDao {

    @Query("SELECT * FROM cafe_inventory_skus ORDER BY orderIndex ASC")
    fun getAllSkus(): Flow<List<CafeInventorySkuEntity>>

    @Query("SELECT * FROM cafe_inventory_skus ORDER BY orderIndex ASC")
    suspend fun getAllSkusSync(): List<CafeInventorySkuEntity>

    @Query("SELECT COUNT(*) FROM cafe_inventory_skus")
    suspend fun getSkuCountSync(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSkus(skus: List<CafeInventorySkuEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSku(sku: CafeInventorySkuEntity)

    @Query("UPDATE cafe_inventory_skus SET minThreshold = :minThreshold, updatedAt = :updatedAt WHERE id = :id")
    suspend fun updateMinThreshold(id: String, minThreshold: Double, updatedAt: Long)

    @Query("SELECT * FROM cafe_inventory_logs ORDER BY timestamp DESC")
    fun getAllLogs(): Flow<List<CafeInventoryLogEntity>>

    @Query("SELECT * FROM cafe_inventory_logs ORDER BY timestamp DESC")
    suspend fun getAllLogsSync(): List<CafeInventoryLogEntity>

    @Insert
    suspend fun insertLog(log: CafeInventoryLogEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertLogs(logs: List<CafeInventoryLogEntity>)
}
