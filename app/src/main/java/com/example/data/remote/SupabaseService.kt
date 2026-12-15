package com.example.data.remote

import android.util.Log
import com.example.BuildConfig
import com.example.data.entity.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.logging.HttpLoggingInterceptor
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.Calendar
import java.util.concurrent.TimeUnit

class SupabaseService private constructor() {

    companion object {
        private const val TAG = "SupabaseService"
        private const val SUPABASE_URL = "https://bpeqfynknwuaqfjjqmlh.supabase.co"
        private const val SERVICE_ROLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJwZXFmeW5rbnd1YXFmampxbWxoIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4Njk0MTcxMiwiZXhwIjoyMTAyNTE3NzEyfQ.FpXVlPZsro_Lvsw3UFKho_LLEH2Kqy4JOstP2VVCJAM"
        internal const val TURSO_URL = "https://filtr-backup-db-filtr-coffee.aws-ap-south-1.turso.io/v2/pipeline"
        internal const val TURSO_TOKEN = "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3OTQ5MDc0NzMsImlkIjoiMDFhMWU4ZDEtZDIwMS03NDY2LTgyZTEtZjlhZGJjOTljYzkzIiwia2lkIjoidFdRNTFoaFNrcGJpN19CMms4bWlQWklGVGV3bE1fTGt2VVl0UldVQWhpcyIsInJpZCI6ImZkMTgwNmQzLTJlMGYtNDNlNS1hODg4LWZmNjk4YjUzZjMzYSJ9.9Gxe_yTP8gOYtWOZ2QyPh_T6XIluOAJbfN8S0LF7ludxFGyKVqsOmVBhMswXbGoKb7nx_joW7zbxlygq-7RQAQ"

        @Volatile
        private var INSTANCE: SupabaseService? = null

        fun getInstance(): SupabaseService = INSTANCE ?: synchronized(this) {
            INSTANCE ?: SupabaseService().also { INSTANCE = it }
        }

        fun resolveDeviceAccessStatus(remoteStatus: String?, localStatus: String): String {
            return when {
                remoteStatus == "REVOKED" -> "REVOKED"
                remoteStatus == "PENDING" -> "PENDING"
                remoteStatus == "ACTIVE" && (localStatus == "PENDING" || localStatus == "REVOKED") -> "ACTIVE"
                else -> localStatus
            }
        }

        fun resolveDeviceRole(
            remoteRole: String?,
            remoteRoleUpdatedAtMs: Long,
            localRole: String,
            localRoleUpdatedAtMs: Long
        ): Pair<String, Long> {
            val normalizedRemote = remoteRole?.uppercase()?.takeIf { it == "ADMIN" || it == "STAFF" }
            val normalizedLocal = if (localRole.equals("ADMIN", ignoreCase = true)) "ADMIN" else "STAFF"
            return if (normalizedRemote != null && remoteRoleUpdatedAtMs > localRoleUpdatedAtMs) {
                normalizedRemote to remoteRoleUpdatedAtMs
            } else {
                normalizedLocal to maxOf(localRoleUpdatedAtMs, remoteRoleUpdatedAtMs)
            }
        }

        fun resolveDeviceMemberLink(
            remoteMemberId: String?,
            remoteMemberName: String?,
            remoteUpdatedAtMs: Long,
            localMemberId: String,
            localMemberName: String,
            localUpdatedAtMs: Long
        ): Triple<String, String, Long> {
            val rId = remoteMemberId?.trim().orEmpty()
            val rName = remoteMemberName?.trim().orEmpty()
            val lId = localMemberId.trim()
            val lName = localMemberName.trim()
            return if (rId.isNotBlank() && remoteUpdatedAtMs >= localUpdatedAtMs) {
                Triple(rId, rName, remoteUpdatedAtMs)
            } else if (lId.isNotBlank()) {
                Triple(lId, lName, maxOf(localUpdatedAtMs, remoteUpdatedAtMs))
            } else if (rId.isNotBlank()) {
                Triple(rId, rName, remoteUpdatedAtMs)
            } else {
                Triple("", "", maxOf(localUpdatedAtMs, remoteUpdatedAtMs))
            }
        }

        /**
         * Enforces organization roster constraints on a device:
         * - Inactive (offboarded) linked member => lock out device ("REVOKED") & drop to "STAFF".
         * - Active linked member with orgRole == "STAFF" => lock device role to "STAFF" (prevents Staff-phone Admin elevation).
         */
        fun enforceMemberRosterPolicy(
            currentRole: String,
            currentStatus: String,
            linkedMember: StaffRosterEntity?
        ): Pair<String, String> {
            if (linkedMember == null) return currentRole to currentStatus
            if (!linkedMember.isActive) return "STAFF" to "REVOKED"
            if (linkedMember.orgRole.equals("STAFF", ignoreCase = true)) {
                return "STAFF" to currentStatus
            }
            return currentRole to currentStatus
        }
    }

    private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
    private var client: OkHttpClient? = null
    private val turso: TursoHttpClient by lazy {
        TursoHttpClient(
            tursoUrl = TURSO_URL,
            authToken = TURSO_TOKEN,
            onHttpOutcome = { code, body -> recordHttpOutcome(code, body) },
            clientProvider = { client }
        )
    }

    private var _isInitialized = false
    val isInitialized: Boolean get() = _isInitialized

    private val _cloudRestrictionReason = MutableStateFlow<String?>(null)
    val cloudRestrictionReason: StateFlow<String?> = _cloudRestrictionReason.asStateFlow()

    @Volatile
    private var quotaCooldownUntilMs: Long = 0L

    fun isInQuotaCooldown(nowMs: Long = System.currentTimeMillis()): Boolean = nowMs < quotaCooldownUntilMs

    internal fun recordHttpOutcome(code: Int, body: String, nowMs: Long = System.currentTimeMillis()) {
        if (code in 200..299) {
            quotaCooldownUntilMs = 0L
            _cloudRestrictionReason.value = null
        } else if (
            code == 402 ||
            body.contains("exceed_egress_quota", ignoreCase = true) ||
            (code == 403 && body.contains("restricted", ignoreCase = true))
        ) {
            quotaCooldownUntilMs = nowMs + 5 * 60_000L
            _cloudRestrictionReason.value =
                "Supabase egress quota exceeded — cloud sync paused (offline POS active)"
        }
    }

    internal fun clearQuotaStateForTest() {
        quotaCooldownUntilMs = 0L
        _cloudRestrictionReason.value = null
    }

    fun initialize(): Boolean {
        if (_isInitialized) return true
        return try {
            val builder = OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .writeTimeout(30, TimeUnit.SECONDS)
            if (BuildConfig.DEBUG) {
                val logging = HttpLoggingInterceptor().apply {
                    level = HttpLoggingInterceptor.Level.BASIC
                }
                builder.addInterceptor(logging)
            }
            client = builder.build()

            _isInitialized = true
            Log.d(TAG, "Supabase initialized successfully")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Supabase initialization failed: ${e.message}")
            false
        }
    }

    private fun executeRequest(request: Request): Response? {
        return try {
            client?.newCall(request)?.execute()
        } catch (e: Exception) {
            Log.e(TAG, "HTTP Request Failed: ${e.message}")
            null
        }
    }

    private fun executeMutation(request: Request, actionLabel: String): Result<Unit> {
        if (isInQuotaCooldown()) {
            return Result.failure(Exception("$actionLabel skipped: Supabase quota cooldown active"))
        }
        val resp = executeRequest(request)
            ?: return Result.failure(Exception("$actionLabel: network request failed"))
        return resp.use { r ->
            if (r.isSuccessful) {
                recordHttpOutcome(r.code, "")
                Result.success(Unit)
            } else {
                val errBody = r.body?.string().orEmpty().take(300)
                recordHttpOutcome(r.code, errBody)
                Log.w(TAG, "$actionLabel failed: HTTP ${r.code} $errBody")
                Result.failure(Exception("$actionLabel failed with HTTP ${r.code}"))
            }
        }
    }

    private fun executeJsonArrayGet(request: Request, actionLabel: String): Result<JSONArray> {
        if (isInQuotaCooldown()) {
            return Result.failure(Exception("$actionLabel skipped: Supabase quota cooldown active"))
        }
        val resp = executeRequest(request)
            ?: return Result.failure(Exception("$actionLabel: network request failed"))
        return resp.use { r ->
            val bodyStr = r.body?.string().orEmpty()
            if (!r.isSuccessful) {
                recordHttpOutcome(r.code, bodyStr)
                Log.w(TAG, "$actionLabel failed: HTTP ${r.code} ${bodyStr.take(200)}")
                Result.failure(Exception("$actionLabel failed with HTTP ${r.code}"))
            } else if (bodyStr.isBlank()) {
                recordHttpOutcome(r.code, "")
                Result.success(JSONArray())
            } else {
                recordHttpOutcome(r.code, "")
                try {
                    Result.success(JSONArray(bodyStr))
                } catch (e: Exception) {
                    Log.w(TAG, "$actionLabel invalid JSON array: ${e.message}")
                    Result.failure(e)
                }
            }
        }
    }

    private fun encodeQueryParam(value: String): String =
        URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    private fun JSONObject.optNonNullString(key: String, fallback: String = ""): String {
        if (isNull(key)) return fallback
        val value = optString(key, fallback)
        return if (value == "null") fallback else value
    }

    // ==================== ORDER OPERATIONS ====================

    private fun tursoRowToOrderEntity(row: Map<String, String?>): OrderEntity = OrderEntity(
        orderId = row.tursoString("order_id"),
        customerName = row.tursoString("customer_name", "Walk-in").ifBlank { "Walk-in" },
        contactNumber = row.tursoString("contact_number"),
        totalAmount = row.tursoDouble("total_amount", 0.0),
        timestamp = row.tursoLong("timestamp", 0L),
        isMade = row.tursoBool("is_made", false),
        isPaid = row.tursoBool("is_paid", false),
        isDelivered = row.tursoBool("is_delivered", false),
        syncStatus = "SYNCED",
        notes = row.tursoString("notes"),
        paymentMode = row.tursoString("payment_mode", "UNPAID").ifBlank { "UNPAID" },
        completedTimestamp = row.tursoLong("completed_timestamp", 0L)
    )

    private fun tursoRowToOrderItemEntity(row: Map<String, String?>): OrderItemEntity = OrderItemEntity(
        id = row.tursoInt("id", 0),
        orderId = row.tursoString("order_id"),
        menuItemId = row.tursoInt("menu_item_id", 0),
        itemName = row.tursoString("item_name"),
        itemPrice = row.tursoDouble("item_price", 0.0),
        quantity = row.tursoInt("quantity", 1),
        subtotal = row.tursoDouble("subtotal", 0.0),
        completedQuantity = row.tursoInt("completed_quantity", 0),
        completedTimestamp = row.tursoLong("completed_timestamp", 0L)
    )

    private fun fetchOrderItemsForOrderIds(orderIds: List<String>): Result<Map<String, List<OrderItemEntity>>> {
        if (orderIds.isEmpty()) return Result.success(emptyMap())
        val grouped = LinkedHashMap<String, MutableList<OrderItemEntity>>()
        for (chunk in orderIds.chunked(100)) {
            val placeholders = chunk.joinToString(",") { "?" }
            val res = turso.execute(
                "SELECT id, order_id, menu_item_id, item_name, item_price, quantity, subtotal, completed_quantity, completed_timestamp FROM order_items WHERE order_id IN ($placeholders) ORDER BY id ASC",
                chunk,
                "fetchOrderItems"
            )
            if (res.isFailure) {
                return Result.failure(res.exceptionOrNull() ?: Exception("Failed to fetch order_items"))
            }
            for (row in res.getOrThrow().rows) {
                val item = tursoRowToOrderItemEntity(row)
                grouped.getOrPut(item.orderId) { mutableListOf() }.add(item)
            }
        }
        return Result.success(grouped)
    }

    suspend fun saveOrder(orderWithItems: OrderWithItems): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("saveOrder skipped: quota cooldown active"))
        try {
            val order = orderWithItems.order
            val stmts = mutableListOf<TursoStmt>()
            stmts.add(
                TursoStmt(
                    sql = """
                        INSERT INTO orders (order_id, customer_name, contact_number, total_amount, timestamp, is_made, is_paid, is_delivered, sync_status, notes, payment_mode, completed_timestamp)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(order_id) DO UPDATE SET
                            customer_name = excluded.customer_name,
                            contact_number = excluded.contact_number,
                            total_amount = excluded.total_amount,
                            timestamp = excluded.timestamp,
                            is_made = excluded.is_made,
                            is_paid = excluded.is_paid,
                            is_delivered = excluded.is_delivered,
                            sync_status = excluded.sync_status,
                            notes = excluded.notes,
                            payment_mode = excluded.payment_mode,
                            completed_timestamp = excluded.completed_timestamp
                    """.trimIndent(),
                    args = listOf(
                        order.orderId,
                        order.customerName,
                        order.contactNumber,
                        order.totalAmount,
                        order.timestamp,
                        order.isMade,
                        order.isPaid,
                        order.isDelivered,
                        order.syncStatus,
                        order.notes,
                        order.paymentMode,
                        order.completedTimestamp
                    )
                )
            )
            stmts.add(TursoStmt("DELETE FROM order_items WHERE order_id = ?", listOf(order.orderId)))
            for (item in orderWithItems.items) {
                stmts.add(
                    TursoStmt(
                        sql = "INSERT INTO order_items (order_id, menu_item_id, item_name, item_price, quantity, subtotal, completed_quantity, completed_timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        args = listOf(
                            order.orderId,
                            item.menuItemId,
                            item.itemName,
                            item.itemPrice,
                            item.quantity,
                            item.subtotal,
                            item.completedQuantity,
                            item.completedTimestamp
                        )
                    )
                )
            }
            turso.executeBatch(stmts, "saveOrder(${order.orderId})").map { "Order saved" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun updateOrderFields(orderId: String, fields: Map<String, Any>): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("updateOrderFields skipped: quota cooldown active"))
        try {
            val allowedCols = setOf(
                "customer_name", "contact_number", "total_amount", "is_made", "is_paid",
                "is_delivered", "sync_status", "notes", "payment_mode", "completed_timestamp"
            )
            val setClauses = mutableListOf<String>()
            val args = mutableListOf<Any?>()
            for ((k, v) in fields) {
                val snakeKey = when (k) {
                    "isMade" -> "is_made"
                    "isPaid" -> "is_paid"
                    "isDelivered" -> "is_delivered"
                    "paymentMode" -> "payment_mode"
                    "completedTimestamp" -> "completed_timestamp"
                    "syncStatus" -> "sync_status"
                    else -> k
                }
                if (snakeKey in allowedCols) {
                    setClauses.add("$snakeKey = ?")
                    args.add(v)
                }
            }
            if (setClauses.isEmpty()) return@withContext Result.success("No valid fields to update")
            args.add(orderId)
            turso.execute(
                "UPDATE orders SET ${setClauses.joinToString(", ")} WHERE order_id = ?",
                args,
                "updateOrderFields($orderId)"
            ).map { "Order fields updated" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun updateOrderItemCompletion(
        orderId: String,
        itemName: String,
        completedQuantity: Int,
        completedTimestamp: Long
    ): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("updateOrderItemCompletion skipped: quota cooldown active"))
        try {
            turso.execute(
                "UPDATE order_items SET completed_quantity = ?, completed_timestamp = ? WHERE order_id = ? AND item_name = ?",
                listOf(completedQuantity, completedTimestamp, orderId, itemName),
                "updateOrderItemCompletion($orderId, $itemName)"
            ).map { "Order item completion updated" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun updateAllOrderItemsCompletion(
        orderId: String,
        completedQuantity: Int,
        completedTimestamp: Long
    ): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("updateAllOrderItemsCompletion skipped: quota cooldown active"))
        try {
            turso.execute(
                "UPDATE order_items SET completed_quantity = ?, completed_timestamp = ? WHERE order_id = ?",
                listOf(completedQuantity, completedTimestamp, orderId),
                "updateAllOrderItemsCompletion($orderId)"
            ).map { "Order items completion updated" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteOrder(orderId: String): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("deleteOrder skipped: quota cooldown active"))
        try {
            turso.executeBatch(
                listOf(
                    TursoStmt("DELETE FROM order_items WHERE order_id = ?", listOf(orderId)),
                    TursoStmt("DELETE FROM orders WHERE order_id = ?", listOf(orderId))
                ),
                "deleteOrder($orderId)"
            ).map { "Order deleted" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchOrdersForDateRange(startMs: Long, endMs: Long): List<OrderWithItems> = withContext(Dispatchers.IO) {
        if (!isInitialized || isInQuotaCooldown()) return@withContext emptyList()
        try {
            val ordersRes = turso.execute(
                "SELECT order_id, customer_name, contact_number, total_amount, timestamp, is_made, is_paid, is_delivered, sync_status, notes, payment_mode, completed_timestamp FROM orders WHERE timestamp >= ? AND timestamp <= ? ORDER BY timestamp DESC LIMIT 5000",
                listOf(startMs, endMs),
                "fetchOrdersForDateRange"
            )
            val rows = ordersRes.getOrNull()?.rows ?: return@withContext emptyList()
            val orders = rows.map(::tursoRowToOrderEntity)
            val itemsMap = fetchOrderItemsForOrderIds(orders.map { it.orderId }).getOrNull().orEmpty()
            orders.map { OrderWithItems(it, itemsMap[it.orderId].orEmpty()) }
        } catch (e: Exception) {
            Log.e(TAG, "fetchOrdersForDateRange failed: ${e.message}")
            emptyList()
        }
    }

    suspend fun getOrderWithItems(orderId: String): OrderWithItems? = withContext(Dispatchers.IO) {
        if (!isInitialized || isInQuotaCooldown()) return@withContext null
        try {
            val batchRes = turso.executeBatch(
                listOf(
                    TursoStmt(
                        "SELECT order_id, customer_name, contact_number, total_amount, timestamp, is_made, is_paid, is_delivered, sync_status, notes, payment_mode, completed_timestamp FROM orders WHERE order_id = ? LIMIT 1",
                        listOf(orderId)
                    ),
                    TursoStmt(
                        "SELECT id, order_id, menu_item_id, item_name, item_price, quantity, subtotal, completed_quantity, completed_timestamp FROM order_items WHERE order_id = ? ORDER BY id ASC",
                        listOf(orderId)
                    )
                ),
                "getOrderWithItems($orderId)"
            ).getOrNull() ?: return@withContext null
            val orderRow = batchRes.getOrNull(0)?.firstOrNull() ?: return@withContext null
            val order = tursoRowToOrderEntity(orderRow)
            val items = batchRes.getOrNull(1)?.rows.orEmpty().map(::tursoRowToOrderItemEntity)
            OrderWithItems(order, items)
        } catch (e: Exception) {
            Log.e(TAG, "getOrderWithItems failed: ${e.message}")
            null
        }
    }

    data class RemoteOrdersSnapshot(
        val orders: List<OrderWithItems>,
        val windowStartMs: Long,
        val isTruncated: Boolean
    )

    suspend fun fetchOrdersSnapshot(
        syncWindowMs: Long = defaultTodayStartMs(),
        maxTotal: Int = 600
    ): Result<RemoteOrdersSnapshot> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Turso not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("fetchOrdersSnapshot skipped: quota cooldown active"))
        val pageSize = 200
        val orders = mutableListOf<OrderEntity>()
        var offset = 0

        while (offset < maxTotal) {
            val pageRes = turso.execute(
                "SELECT order_id, customer_name, contact_number, total_amount, timestamp, is_made, is_paid, is_delivered, sync_status, notes, payment_mode, completed_timestamp FROM orders WHERE timestamp >= ? ORDER BY timestamp DESC LIMIT ? OFFSET ?",
                listOf(syncWindowMs, pageSize, offset),
                "fetchOrdersSnapshot"
            )
            if (pageRes.isFailure) {
                return@withContext Result.failure(
                    pageRes.exceptionOrNull() ?: Exception("Failed to fetch orders snapshot")
                )
            }
            val rows = pageRes.getOrThrow().rows
            for (row in rows) {
                orders.add(tursoRowToOrderEntity(row))
            }
            if (rows.size < pageSize) break
            offset += pageSize
        }

        val itemsRes = fetchOrderItemsForOrderIds(orders.map { it.orderId })
        if (itemsRes.isFailure) {
            return@withContext Result.failure(
                itemsRes.exceptionOrNull() ?: Exception("Failed to fetch snapshot order_items")
            )
        }
        val itemsMap = itemsRes.getOrThrow()
        val combined = orders.map { OrderWithItems(it, itemsMap[it.orderId].orEmpty()) }
        val isTruncated = combined.size >= maxTotal
        Result.success(
            RemoteOrdersSnapshot(
                orders = combined,
                windowStartMs = syncWindowMs,
                isTruncated = isTruncated
            )
        )
    }

    private fun defaultTodayStartMs(): Long = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, 0)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    fun listenToOrdersSnapshots(intervalMs: Long = 10_000L): Flow<RemoteOrdersSnapshot> = flow {
        var cycle = 0
        while (true) {
            if (isInitialized && !isInQuotaCooldown()) {
                try {
                    cycle++
                    // Frequent cycles (every 10s): poll today's orders (starting midnight today).
                    // Every 60 cycles (~10 min): expand to 48 hours for cross-day reconciliation.
                    val isFullReconcile = cycle % 60 == 0
                    val syncWindowMs = if (isFullReconcile) {
                        System.currentTimeMillis() - (48L * 60 * 60 * 1000)
                    } else {
                        defaultTodayStartMs()
                    }
                    val maxTotal = if (isFullReconcile) 1000 else 600
                    fetchOrdersSnapshot(syncWindowMs = syncWindowMs, maxTotal = maxTotal)
                        .onSuccess { snapshot -> emit(snapshot) }
                } catch (e: Exception) {
                    Log.e(TAG, "listenToOrders error: ${e.message}")
                }
            }
            delay(intervalMs) // 10 seconds to conserve Supabase egress while keeping POS live
        }
    }.flowOn(Dispatchers.IO)

    fun listenToOrders(): Flow<List<OrderWithItems>> = flow {
        listenToOrdersSnapshots().collect { snapshot ->
            emit(snapshot.orders)
        }
    }.flowOn(Dispatchers.IO)

    // ==================== SEQUENCE GENERATION ====================

    suspend fun getNextOrderSequence(datePart: String): Result<Int> = withContext(Dispatchers.IO) {
        if (!isInitialized || isInQuotaCooldown()) return@withContext Result.failure(Exception("Not initialized or quota cooldown"))
        try {
            val todayMax = getTodayMaxOrderSequence(datePart)
            val initSeq = maxOf(1001, todayMax + 1)
            val res = turso.execute(
                """
                INSERT INTO order_sequences (date_part, last_seq)
                VALUES (?, ?)
                ON CONFLICT(date_part) DO UPDATE SET last_seq = MAX(last_seq, ?) + 1
                RETURNING last_seq
                """.trimIndent(),
                listOf(datePart, initSeq, todayMax),
                "getNextOrderSequence($datePart)"
            )
            if (res.isFailure) {
                return@withContext Result.failure(res.exceptionOrNull() ?: Exception("Sequence query failed"))
            }
            val seq = res.getOrThrow().firstOrNull()?.tursoInt("last_seq", 0) ?: 0
            if (seq <= 0) {
                return@withContext Result.failure(Exception("Invalid sequence returned from Turso"))
            }
            Result.success(seq)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getCurrentMaxSequence(datePart: String): Int = withContext(Dispatchers.IO) {
        if (!isInitialized || isInQuotaCooldown()) return@withContext 1000
        try {
            val res = turso.execute(
                "SELECT last_seq FROM order_sequences WHERE date_part = ? LIMIT 1",
                listOf(datePart),
                "getCurrentMaxSequence"
            ).getOrNull()
            val seq = res?.firstOrNull()?.tursoInt("last_seq", 0) ?: 0
            if (seq > 0) return@withContext seq
            val metaRes = turso.execute(
                "SELECT value FROM sync_metadata WHERE key = ? LIMIT 1",
                listOf(datePart),
                "getCurrentMaxSequenceMeta"
            ).getOrNull()
            metaRes?.firstOrNull()?.tursoString("value")?.toIntOrNull() ?: 1000
        } catch (_: Exception) {
            1000
        }
    }

    suspend fun getTodayMaxOrderSequence(datePart: String): Int = withContext(Dispatchers.IO) {
        if (!isInitialized || isInQuotaCooldown()) return@withContext 1000
        try {
            val res = turso.execute(
                "SELECT order_id FROM orders WHERE order_id LIKE ? LIMIT 5000",
                listOf("FLT-$datePart-%"),
                "getTodayMaxOrderSequence"
            ).getOrNull() ?: return@withContext 1000
            var maxSeq = 1000
            for (row in res.rows) {
                val orderId = row.tursoString("order_id")
                val seq = orderId.substringAfterLast("-", "").toIntOrNull()
                if (seq != null && seq > maxSeq) maxSeq = seq
            }
            maxSeq
        } catch (_: Exception) {
            1000
        }
    }

    suspend fun getTodayMaxInventoryOrderSequence(datePrefix: String): Int = withContext(Dispatchers.IO) {
        if (!isInitialized || isInQuotaCooldown()) return@withContext 0
        try {
            val res = turso.execute(
                "SELECT order_id FROM inventory_orders WHERE order_id LIKE ? LIMIT 5000",
                listOf("INV-$datePrefix-%"),
                "getTodayMaxInventoryOrderSequence"
            ).getOrNull() ?: return@withContext 0
            var maxSeq = 0
            for (row in res.rows) {
                val orderId = row.tursoString("order_id")
                val seq = orderId.substringAfterLast("-", "").toIntOrNull()
                if (seq != null && seq > maxSeq) maxSeq = seq
            }
            maxSeq
        } catch (_: Exception) {
            0
        }
    }

    // ==================== MENU ITEM OPERATIONS ====================

    private fun menuItemUpsertStmt(item: MenuItemEntity): TursoStmt =
        if (item.id != 0) {
            TursoStmt(
                sql = """
                    INSERT INTO menu_items (id, name, category, price, description, is_available)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        category = excluded.category,
                        price = excluded.price,
                        description = excluded.description,
                        is_available = excluded.is_available
                """.trimIndent(),
                args = listOf(item.id, item.name, item.category, item.price, item.description, item.isAvailable)
            )
        } else {
            TursoStmt(
                sql = "INSERT INTO menu_items (name, category, price, description, is_available) VALUES (?, ?, ?, ?, ?)",
                args = listOf(item.name, item.category, item.price, item.description, item.isAvailable)
            )
        }

    suspend fun saveMenuItem(item: MenuItemEntity): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("saveMenuItem skipped: quota cooldown active"))
        try {
            turso.executeBatch(listOf(menuItemUpsertStmt(item)), "saveMenuItem(${item.name})")
                .map { "Menu item saved" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteMenuItem(itemId: Int): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("deleteMenuItem skipped: quota cooldown active"))
        try {
            turso.execute("DELETE FROM menu_items WHERE id = ?", listOf(itemId), "deleteMenuItem($itemId)")
                .map { "Menu item deleted" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun syncAllMenuItems(items: List<MenuItemEntity>): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("syncAllMenuItems skipped: quota cooldown active"))
        try {
            val stmts = items.map(::menuItemUpsertStmt)
            for (chunk in stmts.chunked(100)) {
                val res = turso.executeBatch(chunk, "syncAllMenuItems")
                if (res.isFailure) {
                    return@withContext Result.failure(res.exceptionOrNull() ?: Exception("syncAllMenuItems failed"))
                }
            }
            Result.success("All menu items synced")
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun listenToMenuItems(): Flow<List<MenuItemEntity>> = flow {
        while (true) {
            if (isInitialized && !isInQuotaCooldown()) {
                try {
                    val res = turso.execute(
                        "SELECT id, name, category, price, description, is_available FROM menu_items ORDER BY id ASC",
                        emptyList(),
                        "listenToMenuItems"
                    ).getOrNull()
                    if (res != null) {
                        val list = res.rows.map { row ->
                            MenuItemEntity(
                                id = row.tursoInt("id", 0),
                                name = row.tursoString("name"),
                                category = row.tursoString("category"),
                                price = row.tursoDouble("price", 0.0),
                                description = row.tursoString("description"),
                                isAvailable = row.tursoBool("is_available", true)
                            )
                        }
                        emit(list)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "listenToMenuItems error: ${e.message}")
                }
            }
            delay(300_000)
        }
    }.flowOn(Dispatchers.IO)

    // ==================== UPI ACCOUNT OPERATIONS ====================

    suspend fun saveUpiAccount(account: UpiAccountEntity): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("saveUpiAccount skipped: quota cooldown active"))
        try {
            val stmt = if (account.id != 0) {
                TursoStmt(
                    sql = """
                        INSERT INTO upi_accounts (id, vpa, payee_name, is_default, note)
                        VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            vpa = excluded.vpa,
                            payee_name = excluded.payee_name,
                            is_default = excluded.is_default,
                            note = excluded.note
                    """.trimIndent(),
                    args = listOf(account.id, account.vpa, account.payeeName, account.isDefault, account.note)
                )
            } else {
                TursoStmt(
                    sql = "INSERT INTO upi_accounts (vpa, payee_name, is_default, note) VALUES (?, ?, ?, ?)",
                    args = listOf(account.vpa, account.payeeName, account.isDefault, account.note)
                )
            }
            turso.executeBatch(listOf(stmt), "saveUpiAccount").map { "UPI account saved" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteUpiAccount(accountId: Int): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("deleteUpiAccount skipped: quota cooldown active"))
        try {
            turso.execute("DELETE FROM upi_accounts WHERE id = ?", listOf(accountId), "deleteUpiAccount($accountId)")
                .map { "UPI account deleted" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun listenToUpiAccounts(): Flow<List<UpiAccountEntity>> = flow {
        while (true) {
            if (isInitialized && !isInQuotaCooldown()) {
                try {
                    val res = turso.execute(
                        "SELECT id, vpa, payee_name, is_default, note FROM upi_accounts ORDER BY id ASC",
                        emptyList(),
                        "listenToUpiAccounts"
                    ).getOrNull()
                    if (res != null) {
                        val list = res.rows.map { row ->
                            UpiAccountEntity(
                                id = row.tursoInt("id", 0),
                                vpa = row.tursoString("vpa"),
                                payeeName = row.tursoString("payee_name"),
                                isDefault = row.tursoBool("is_default", false),
                                note = row.tursoString("note")
                            )
                        }
                        emit(list)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "listenToUpiAccounts error: ${e.message}")
                }
            }
            delay(600_000)
        }
    }.flowOn(Dispatchers.IO)

    // ==================== INVENTORY OPERATIONS ====================

    suspend fun saveInventoryItem(item: InventoryItemEntity): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("saveInventoryItem skipped: quota cooldown active"))
        try {
            val stmt = if (item.id != 0) {
                TursoStmt(
                    sql = """
                        INSERT INTO inventory_items (id, name, category, unit, standard_quantity, default_price, current_stock, is_active)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            name = excluded.name,
                            category = excluded.category,
                            unit = excluded.unit,
                            standard_quantity = excluded.standard_quantity,
                            default_price = excluded.default_price,
                            current_stock = excluded.current_stock,
                            is_active = excluded.is_active
                    """.trimIndent(),
                    args = listOf(item.id, item.name, item.category, item.unit, item.standardQuantity, item.defaultPrice, item.currentStock, item.isActive)
                )
            } else {
                TursoStmt(
                    sql = "INSERT INTO inventory_items (name, category, unit, standard_quantity, default_price, current_stock, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    args = listOf(item.name, item.category, item.unit, item.standardQuantity, item.defaultPrice, item.currentStock, item.isActive)
                )
            }
            turso.executeBatch(listOf(stmt), "saveInventoryItem(${item.name})").map { "Inventory item saved" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteInventoryItem(itemId: Int): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("deleteInventoryItem skipped: quota cooldown active"))
        try {
            turso.execute("DELETE FROM inventory_items WHERE id = ?", listOf(itemId), "deleteInventoryItem($itemId)")
                .map { "Inventory item deleted" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun updateInventoryStock(itemId: Int, newStock: Double): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("updateInventoryStock skipped: quota cooldown active"))
        try {
            turso.execute("UPDATE inventory_items SET current_stock = ? WHERE id = ?", listOf(newStock, itemId), "updateInventoryStock($itemId)")
                .map { "Inventory stock updated" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun saveInventoryOrder(order: InventoryOrderEntity, items: List<InventoryOrderItemEntity>): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("saveInventoryOrder skipped: quota cooldown active"))
        try {
            val stmts = mutableListOf<TursoStmt>()
            stmts.add(
                TursoStmt(
                    sql = """
                        INSERT INTO inventory_orders (order_id, timestamp, supplier_name, total_amount, notes, sync_status)
                        VALUES (?, ?, ?, ?, ?, ?)
                        ON CONFLICT(order_id) DO UPDATE SET
                            timestamp = excluded.timestamp,
                            supplier_name = excluded.supplier_name,
                            total_amount = excluded.total_amount,
                            notes = excluded.notes,
                            sync_status = excluded.sync_status
                    """.trimIndent(),
                    args = listOf(order.orderId, order.timestamp, order.supplierName, order.totalAmount, order.notes, order.syncStatus)
                )
            )
            stmts.add(TursoStmt("DELETE FROM inventory_order_items WHERE order_id = ?", listOf(order.orderId)))
            for (item in items) {
                stmts.add(
                    TursoStmt(
                        sql = "INSERT INTO inventory_order_items (order_id, item_name, quantity, unit, unit_price, subtotal) VALUES (?, ?, ?, ?, ?, ?)",
                        args = listOf(order.orderId, item.itemName, item.quantity, item.unit, item.unitPrice, item.subtotal)
                    )
                )
            }
            turso.executeBatch(stmts, "saveInventoryOrder(${order.orderId})").map { "Inventory order saved" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteInventoryOrder(orderId: String): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("deleteInventoryOrder skipped: quota cooldown active"))
        try {
            turso.executeBatch(
                listOf(
                    TursoStmt("DELETE FROM inventory_order_items WHERE order_id = ?", listOf(orderId)),
                    TursoStmt("DELETE FROM inventory_orders WHERE order_id = ?", listOf(orderId))
                ),
                "deleteInventoryOrder($orderId)"
            ).map { "Inventory order deleted" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun saveInventoryUsage(usage: InventoryUsageEntity): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("saveInventoryUsage skipped: quota cooldown active"))
        try {
            val stmt = if (usage.id != 0) {
                TursoStmt(
                    sql = """
                        INSERT INTO inventory_usage (id, menu_item_id, menu_item_name, inventory_item_id, inventory_item_name, quantity_used, unit)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            menu_item_id = excluded.menu_item_id,
                            menu_item_name = excluded.menu_item_name,
                            inventory_item_id = excluded.inventory_item_id,
                            inventory_item_name = excluded.inventory_item_name,
                            quantity_used = excluded.quantity_used,
                            unit = excluded.unit
                    """.trimIndent(),
                    args = listOf(usage.id, usage.menuItemId, usage.menuItemName, usage.inventoryItemId, usage.inventoryItemName, usage.quantityUsed, usage.unit)
                )
            } else {
                TursoStmt(
                    sql = "INSERT INTO inventory_usage (menu_item_id, menu_item_name, inventory_item_id, inventory_item_name, quantity_used, unit) VALUES (?, ?, ?, ?, ?, ?)",
                    args = listOf(usage.menuItemId, usage.menuItemName, usage.inventoryItemId, usage.inventoryItemName, usage.quantityUsed, usage.unit)
                )
            }
            turso.executeBatch(listOf(stmt), "saveInventoryUsage").map { "Inventory usage saved" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteInventoryUsage(usageId: Int): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("deleteInventoryUsage skipped: quota cooldown active"))
        try {
            turso.execute("DELETE FROM inventory_usage WHERE id = ?", listOf(usageId), "deleteInventoryUsage($usageId)")
                .map { "Inventory usage deleted" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteInventoryUsagesForMenuItem(menuItemId: Int): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("deleteInventoryUsagesForMenuItem skipped: quota cooldown active"))
        try {
            turso.execute("DELETE FROM inventory_usage WHERE menu_item_id = ?", listOf(menuItemId), "deleteInventoryUsagesForMenuItem($menuItemId)")
                .map { "Inventory usages deleted for menu item" }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    // ==================== INVENTORY POLLING LISTENERS ====================

    fun listenToInventoryOrders(): Flow<List<Pair<InventoryOrderEntity, List<InventoryOrderItemEntity>>>> = flow {
        var firstCycle = true
        while (true) {
            if (isInitialized && !isInQuotaCooldown()) {
                try {
                    val lookbackDays = if (firstCycle) 30L else 7L
                    val cutoffMs = System.currentTimeMillis() - (lookbackDays * 24 * 60 * 60 * 1000)
                    val ordersRes = turso.execute(
                        "SELECT order_id, timestamp, supplier_name, total_amount, notes, sync_status FROM inventory_orders WHERE timestamp >= ? ORDER BY timestamp DESC",
                        listOf(cutoffMs),
                        "listenToInventoryOrders"
                    ).getOrNull()
                    if (ordersRes != null) {
                        val orders = ordersRes.rows.mapNotNull { row ->
                            val orderId = row.tursoString("order_id")
                            if (orderId.isBlank()) null
                            else InventoryOrderEntity(
                                orderId = orderId,
                                timestamp = row.tursoLong("timestamp", 0L),
                                supplierName = row.tursoString("supplier_name"),
                                totalAmount = row.tursoDouble("total_amount", 0.0),
                                notes = row.tursoString("notes"),
                                syncStatus = "SYNCED"
                            )
                        }
                        val itemsMap = LinkedHashMap<String, MutableList<InventoryOrderItemEntity>>()
                        for (chunk in orders.map { it.orderId }.chunked(100)) {
                            val placeholders = chunk.joinToString(",") { "?" }
                            val itemsRes = turso.execute(
                                "SELECT id, order_id, item_name, quantity, unit, unit_price, subtotal FROM inventory_order_items WHERE order_id IN ($placeholders) ORDER BY id ASC",
                                chunk,
                                "listenToInventoryOrderItems"
                            ).getOrNull()
                            if (itemsRes != null) {
                                for (row in itemsRes.rows) {
                                    val oid = row.tursoString("order_id")
                                    itemsMap.getOrPut(oid) { mutableListOf() }.add(
                                        InventoryOrderItemEntity(
                                            id = row.tursoInt("id", 0),
                                            orderId = oid,
                                            itemName = row.tursoString("item_name"),
                                            quantity = row.tursoDouble("quantity", 0.0),
                                            unit = row.tursoString("unit", "pcs").ifBlank { "pcs" },
                                            unitPrice = row.tursoDouble("unit_price", 0.0),
                                            subtotal = row.tursoDouble("subtotal", 0.0)
                                        )
                                    )
                                }
                            }
                        }
                        emit(orders.map { Pair(it, itemsMap[it.orderId].orEmpty()) })
                        firstCycle = false
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "listenToInventoryOrders error: ${e.message}")
                }
            }
            delay(300_000)
        }
    }.flowOn(Dispatchers.IO)

    fun listenToInventoryItems(): Flow<List<InventoryItemEntity>> = flow {
        while (true) {
            if (isInitialized && !isInQuotaCooldown()) {
                try {
                    val res = turso.execute(
                        "SELECT id, name, category, unit, standard_quantity, default_price, current_stock, is_active FROM inventory_items ORDER BY id ASC",
                        emptyList(),
                        "listenToInventoryItems"
                    ).getOrNull()
                    if (res != null) {
                        val list = res.rows.map { row ->
                            InventoryItemEntity(
                                id = row.tursoInt("id", 0),
                                name = row.tursoString("name"),
                                category = row.tursoString("category"),
                                unit = row.tursoString("unit", "kg").ifBlank { "kg" },
                                standardQuantity = row.tursoDouble("standard_quantity", 1.0),
                                defaultPrice = row.tursoDouble("default_price", 0.0),
                                currentStock = row.tursoDouble("current_stock", 0.0),
                                isActive = row.tursoBool("is_active", true)
                            )
                        }
                        emit(list)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "listenToInventoryItems error: ${e.message}")
                }
            }
            delay(300_000)
        }
    }.flowOn(Dispatchers.IO)

    fun listenToInventoryUsage(): Flow<List<InventoryUsageEntity>> = flow {
        while (true) {
            if (isInitialized && !isInQuotaCooldown()) {
                try {
                    val res = turso.execute(
                        "SELECT id, menu_item_id, menu_item_name, inventory_item_id, inventory_item_name, quantity_used, unit FROM inventory_usage ORDER BY id ASC",
                        emptyList(),
                        "listenToInventoryUsage"
                    ).getOrNull()
                    if (res != null) {
                        val list = res.rows.map { row ->
                            InventoryUsageEntity(
                                id = row.tursoInt("id", 0),
                                menuItemId = row.tursoInt("menu_item_id", 0),
                                menuItemName = row.tursoString("menu_item_name"),
                                inventoryItemId = row.tursoInt("inventory_item_id", 0),
                                inventoryItemName = row.tursoString("inventory_item_name"),
                                quantityUsed = row.tursoDouble("quantity_used", 0.0),
                                unit = row.tursoString("unit", "g").ifBlank { "g" }
                            )
                        }
                        emit(list)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "listenToInventoryUsage error: ${e.message}")
                }
            }
            delay(300_000)
        }
    }.flowOn(Dispatchers.IO)

    // ==================== DATA MAPPERS ====================

    private fun jsonToOrderWithItems(json: JSONObject): OrderWithItems {
        val orderId = json.optNonNullString("order_id", "")
        val order = OrderEntity(
            orderId = orderId,
            customerName = json.optNonNullString("customer_name", "Walk-in").ifBlank { "Walk-in" },
            contactNumber = json.optNonNullString("contact_number", ""),
            totalAmount = json.optDouble("total_amount", 0.0),
            timestamp = json.optLong("timestamp", 0L),
            isMade = json.optBoolean("is_made", false),
            isPaid = json.optBoolean("is_paid", false),
            isDelivered = json.optBoolean("is_delivered", false),
            syncStatus = "SYNCED",
            notes = json.optNonNullString("notes", ""),
            paymentMode = json.optNonNullString("payment_mode", "UNPAID").ifBlank { "UNPAID" },
            completedTimestamp = json.optLong("completed_timestamp", 0L)
        )

        val items = mutableListOf<OrderItemEntity>()
        val itemsArr = json.optJSONArray("order_items")
        if (itemsArr != null) {
            for (i in 0 until itemsArr.length()) {
                val itemObj = itemsArr.optJSONObject(i) ?: continue
                items.add(
                    OrderItemEntity(
                        id = itemObj.optInt("id", 0),
                        orderId = orderId,
                        menuItemId = itemObj.optInt("menu_item_id", 0),
                        itemName = itemObj.optNonNullString("item_name", ""),
                        itemPrice = itemObj.optDouble("item_price", 0.0),
                        quantity = itemObj.optInt("quantity", 1),
                        subtotal = itemObj.optDouble("subtotal", 0.0),
                        completedQuantity = itemObj.optInt("completed_quantity", 0),
                        completedTimestamp = itemObj.optLong("completed_timestamp", 0L)
                    )
                )
            }
        }
        return OrderWithItems(order, items)
    }

    // ==================== CUSTOMER OPERATIONS ====================

    suspend fun saveCustomer(customer: CustomerEntity): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("saveCustomer skipped: quota cooldown active"))
        try {
            val stmt = if (customer.id != 0) {
                TursoStmt(
                    sql = """
                        INSERT INTO customers (id, name, contact_number, total_orders, total_spent, last_order_timestamp, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            name = excluded.name,
                            contact_number = excluded.contact_number,
                            total_orders = excluded.total_orders,
                            total_spent = excluded.total_spent,
                            last_order_timestamp = excluded.last_order_timestamp
                    """.trimIndent(),
                    args = listOf(customer.id, customer.name, customer.contactNumber, customer.totalOrders, customer.totalSpent, customer.lastOrderTimestamp, customer.createdAt)
                )
            } else {
                TursoStmt(
                    sql = """
                        INSERT INTO customers (name, contact_number, total_orders, total_spent, last_order_timestamp, created_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        ON CONFLICT(contact_number) DO UPDATE SET
                            name = excluded.name,
                            total_orders = excluded.total_orders,
                            total_spent = excluded.total_spent,
                            last_order_timestamp = excluded.last_order_timestamp
                    """.trimIndent(),
                    args = listOf(customer.name, customer.contactNumber, customer.totalOrders, customer.totalSpent, customer.lastOrderTimestamp, customer.createdAt)
                )
            }
            turso.executeBatch(listOf(stmt), "saveCustomer(${customer.name})").map { customer.name }
        } catch (e: Exception) {
            Log.e(TAG, "saveCustomer error: ${e.message}")
            Result.failure(e)
        }
    }

    suspend fun deleteCustomer(customerId: Int): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        if (isInQuotaCooldown()) return@withContext Result.failure(Exception("deleteCustomer skipped: quota cooldown active"))
        try {
            turso.execute("DELETE FROM customers WHERE id = ?", listOf(customerId), "deleteCustomer($customerId)")
                .map { "Deleted" }
        } catch (e: Exception) {
            Log.e(TAG, "deleteCustomer error: ${e.message}")
            Result.failure(e)
        }
    }

    fun listenToCustomers(): Flow<List<CustomerEntity>> = flow {
        while (true) {
            if (isInitialized && !isInQuotaCooldown()) {
                try {
                    val res = turso.execute(
                        "SELECT id, name, contact_number, total_orders, total_spent, last_order_timestamp, created_at FROM customers ORDER BY name ASC",
                        emptyList(),
                        "listenToCustomers"
                    ).getOrNull()
                    if (res != null) {
                        val list = res.rows.map { row ->
                            CustomerEntity(
                                id = row.tursoInt("id", 0),
                                name = row.tursoString("name"),
                                contactNumber = row.tursoString("contact_number"),
                                totalOrders = row.tursoInt("total_orders", 0),
                                totalSpent = row.tursoDouble("total_spent", 0.0),
                                lastOrderTimestamp = row.tursoLong("last_order_timestamp", 0L),
                                createdAt = row.tursoLong("created_at", 0L)
                            )
                        }
                        emit(list)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "listenToCustomers error: ${e.message}")
                }
            }
            delay(600_000)
        }
    }.flowOn(Dispatchers.IO)

    // ==================== SUPABASE STORAGE (Receipt Story Photos) ====================

    private val STORAGE_BUCKET = "receipt-stories"
    private val STORAGE_BASE_URL = "$SUPABASE_URL/storage/v1"

    /**
     * Upload a story photo to Supabase Storage.
     * @param fileName The file name to store as (e.g. "story_1693847283.jpg")
     * @param imageBytes JPEG image bytes
     * @return Public URL of the uploaded file on success
     */
    suspend fun uploadStoryPhoto(fileName: String, imageBytes: ByteArray): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        try {
            val encoded = android.util.Base64.encodeToString(imageBytes, android.util.Base64.NO_WRAP)
            val isoNow = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(java.util.Date())
            turso.execute(
                """
                INSERT INTO story_photos (file_name, content_type, data_base64, updated_at)
                VALUES (?, 'image/jpeg', ?, ?)
                ON CONFLICT(file_name) DO UPDATE SET
                    data_base64 = excluded.data_base64,
                    updated_at = excluded.updated_at
                """.trimIndent(),
                listOf(fileName, encoded, isoNow),
                "uploadStoryPhoto($fileName)"
            ).map { "turso://story_photos/${encodeQueryParam(fileName)}" }
        } catch (e: Exception) {
            Log.e(TAG, "uploadStoryPhoto error: ${e.message}")
            Result.failure(e)
        }
    }

    /**
     * List all story photos stored in Turso story_photos table.
     * @return List of file names
     */
    suspend fun listStoryPhotos(): Result<List<String>> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        try {
            val res = turso.execute(
                "SELECT file_name FROM story_photos ORDER BY updated_at DESC LIMIT 100",
                emptyList(),
                "listStoryPhotos"
            )
            res.map { rs ->
                rs.rows.mapNotNull { it.tursoString("file_name").takeIf { n -> n.isNotBlank() && !n.startsWith(".") } }
            }
        } catch (e: Exception) {
            Log.e(TAG, "listStoryPhotos error: ${e.message}")
            Result.failure(e)
        }
    }

    /**
     * Delete a story photo from Turso story_photos table.
     */
    suspend fun deleteStoryPhoto(fileName: String): Result<Boolean> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        try {
            turso.execute("DELETE FROM story_photos WHERE file_name = ?", listOf(fileName), "deleteStoryPhoto($fileName)")
                .map { true }
        } catch (e: Exception) {
            Log.e(TAG, "deleteStoryPhoto error: ${e.message}")
            Result.failure(e)
        }
    }

    /**
     * Download a story photo from Turso story_photos table as byte array.
     */
    suspend fun downloadStoryPhoto(fileName: String): Result<ByteArray> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Not initialized"))
        try {
            val res = turso.execute(
                "SELECT data_base64 FROM story_photos WHERE file_name = ? LIMIT 1",
                listOf(fileName),
                "downloadStoryPhoto($fileName)"
            )
            if (res.isFailure) return@withContext Result.failure(res.exceptionOrNull() ?: Exception("Download failed"))
            val b64 = res.getOrThrow().firstOrNull()?.tursoString("data_base64")
            if (b64.isNullOrBlank()) return@withContext Result.failure(Exception("Story photo not found: $fileName"))
            Result.success(android.util.Base64.decode(b64, android.util.Base64.DEFAULT))
        } catch (e: Exception) {
            Log.e(TAG, "downloadStoryPhoto error: ${e.message}")
            Result.failure(e)
        }
    }

    /**
     * Get the public URL for a story photo.
     */
    fun getStoryPhotoUrl(fileName: String): String {
        return "turso://story_photos/${encodeQueryParam(fileName)}"
    }

    // ==================== RECEIPT DESIGN CLOUD CONFIG ====================

    /**
     * Save receipt design configuration (text, footers, active story photo metadata) to Turso.
     */
    suspend fun saveReceiptDesignConfig(jsonConfig: String): Result<String> =
        saveSyncMetadata("receipt_design_config", jsonConfig).map { "Receipt design saved to cloud" }

    /**
     * Fetch receipt design configuration from Turso sync_metadata table.
     */
    suspend fun fetchReceiptDesignConfig(): String? = fetchSyncMetadata("receipt_design_config")

    /**
     * Fetch metadata by key from Turso sync_metadata table, distinguishing
     * "row not found" (Result.success(null)) from network/HTTP errors (Result.failure).
     */
    suspend fun fetchSyncMetadataResult(key: String): Result<String?> = withContext(Dispatchers.IO) {
        if (!_isInitialized) {
            initialize()
        }
        if (isInQuotaCooldown()) {
            return@withContext Result.failure(Exception("fetchSyncMetadata($key) skipped: quota cooldown active"))
        }
        try {
            val res = turso.execute(
                "SELECT value FROM sync_metadata WHERE key = ? LIMIT 1",
                listOf(key),
                "fetchSyncMetadata($key)"
            )
            if (res.isFailure) {
                return@withContext Result.failure(
                    res.exceptionOrNull() ?: Exception("fetchSyncMetadata($key) failed")
                )
            }
            val value = res.getOrThrow().firstOrNull()?.tursoString("value")
            if (!value.isNullOrBlank()) return@withContext Result.success(value)
            Result.success(null)
        } catch (e: Exception) {
            Log.d(TAG, "fetchSyncMetadataResult($key): ${e.message}")
            Result.failure(e)
        }
    }

    /**
     * Fetch metadata by key from Turso sync_metadata table.
     */
    suspend fun fetchSyncMetadata(key: String): String? =
        fetchSyncMetadataResult(key).getOrNull()

    /**
     * Save metadata by key to Turso sync_metadata table.
     */
    suspend fun saveSyncMetadata(key: String, value: String): Result<String> = withContext(Dispatchers.IO) {
        if (!_isInitialized) {
            initialize()
        }
        if (isInQuotaCooldown()) {
            return@withContext Result.failure(Exception("saveSyncMetadata($key) skipped: quota cooldown active"))
        }
        try {
            val isoNow = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(java.util.Date())
            turso.execute(
                """
                INSERT INTO sync_metadata (key, value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                    value = excluded.value,
                    updated_at = excluded.updated_at
                """.trimIndent(),
                listOf(key, value, isoNow),
                "saveSyncMetadata($key)"
            ).map { "Metadata $key saved to cloud" }
        } catch (e: Exception) {
            Log.e(TAG, "saveSyncMetadata($key) error: ${e.message}")
            Result.failure(e)
        }
    }

    /**
     * Fetch remote GitHub update repository configuration from Supabase sync_metadata table.
     */
    suspend fun fetchUpdateRepoConfig(): String? = fetchSyncMetadata("github_update_repo")

    /**
     * Save remote GitHub update repository configuration to Supabase sync_metadata table.
     */
    suspend fun saveUpdateRepoConfig(repoConfig: String): Result<String> = saveSyncMetadata("github_update_repo", repoConfig)

    // ==================== VOICE ORDER CLOUD TELEMETRY ====================
    private val VOICE_ORDERS_BUCKET = "voice-orders"

    /**
     * Uploads voice order recording (.m4a) to Supabase Storage bucket `voice-orders`.
     */
    suspend fun uploadVoiceOrderAudio(fileName: String, audioBytes: ByteArray): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Supabase not initialized"))
        try {
            val encodedFile = encodeQueryParam(fileName)
            val body = audioBytes.toRequestBody("audio/mp4".toMediaType())
            val req = Request.Builder()
                .url("$STORAGE_BASE_URL/object/$VOICE_ORDERS_BUCKET/$encodedFile")
                .addHeader("apikey", SERVICE_ROLE_KEY)
                .addHeader("Authorization", "Bearer $SERVICE_ROLE_KEY")
                .addHeader("Content-Type", "audio/mp4")
                .addHeader("x-upsert", "true")
                .post(body)
                .build()
            val response = executeRequest(req) ?: return@withContext Result.failure(Exception("Voice audio upload failed: no response"))
            response.use { resp ->
                if (resp.isSuccessful) {
                    val publicUrl = "$SUPABASE_URL/storage/v1/object/public/$VOICE_ORDERS_BUCKET/$encodedFile"
                    Result.success(publicUrl)
                } else {
                    val err = resp.body?.string().orEmpty().ifBlank { "HTTP ${resp.code}" }
                    Result.failure(Exception("Voice audio upload failed: $err"))
                }
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Uploads companion JSON diagnostics (.json) to Supabase Storage bucket `voice-orders`.
     */
    suspend fun uploadVoiceOrderDiagnostics(fileName: String, jsonDiagnostics: String): Result<String> = withContext(Dispatchers.IO) {
        if (!isInitialized) return@withContext Result.failure(Exception("Supabase not initialized"))
        try {
            val encodedFile = encodeQueryParam(fileName)
            val body = jsonDiagnostics.toRequestBody(JSON_MEDIA_TYPE)
            val req = Request.Builder()
                .url("$STORAGE_BASE_URL/object/$VOICE_ORDERS_BUCKET/$encodedFile")
                .addHeader("apikey", SERVICE_ROLE_KEY)
                .addHeader("Authorization", "Bearer $SERVICE_ROLE_KEY")
                .addHeader("Content-Type", "application/json")
                .addHeader("x-upsert", "true")
                .post(body)
                .build()
            val response = executeRequest(req) ?: return@withContext Result.failure(Exception("Diagnostics upload failed: no response"))
            response.use { resp ->
                if (resp.isSuccessful) {
                    val publicUrl = "$SUPABASE_URL/storage/v1/object/public/$VOICE_ORDERS_BUCKET/$encodedFile"
                    Result.success(publicUrl)
                } else {
                    val err = resp.body?.string().orEmpty().ifBlank { "HTTP ${resp.code}" }
                    Result.failure(Exception("Diagnostics upload failed: $err"))
                }
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Remote update policy model to enforce mandatory app updates across all staff devices.
     */
    data class AppUpdatePolicy(
        val forceUpdate: Boolean = false,
        val minVersionCode: Int = 0,
        val minVersionName: String = "",
        val title: String = "",
        val message: String = "",
        val apkDownloadUrl: String = "",
        val apkFileName: String = "",
        val apkSizeBytes: Long = 0L
    )

    /**
     * Fetches mandatory update policy from Supabase sync_metadata.
     */
    suspend fun fetchAppUpdatePolicy(): AppUpdatePolicy? = withContext(Dispatchers.IO) {
        if (!_isInitialized) {
            initialize()
        }
        try {
            // First check if github_update_repo JSON contains force_update or min_version_code
            val repoConfig = fetchUpdateRepoConfig()
            if (!repoConfig.isNullOrBlank() && repoConfig.startsWith("{")) {
                val json = JSONObject(repoConfig)
                val force = json.optBoolean("force_update", false)
                val minCode = json.optInt("min_version_code", 0)
                if (force || minCode > 0) {
                    return@withContext AppUpdatePolicy(
                        forceUpdate = force,
                        minVersionCode = minCode,
                        minVersionName = json.optNonNullString("min_version_name", ""),
                        title = json.optNonNullString("title", "Mandatory Update Required"),
                        message = json.optNonNullString("message", "A new version of FILTR Billing is required. Please update to continue taking orders."),
                        apkDownloadUrl = json.optNonNullString("apk_download_url", ""),
                        apkFileName = json.optNonNullString("apk_file_name", "filtr-billing-v1.3.apk"),
                        apkSizeBytes = json.optLong("apk_size_bytes", 0L)
                    )
                }
            }

            // Also check dedicated app_update_policy key
            val policyRaw = fetchSyncMetadata("app_update_policy")
            if (!policyRaw.isNullOrBlank()) {
                val json = JSONObject(policyRaw)
                return@withContext AppUpdatePolicy(
                    forceUpdate = json.optBoolean("force_update", false),
                    minVersionCode = json.optInt("min_version_code", 0),
                    minVersionName = json.optNonNullString("min_version_name", ""),
                    title = json.optNonNullString("title", "Mandatory Update Required"),
                    message = json.optNonNullString("message", "A new version of FILTR Billing is required. Please update to continue taking orders."),
                    apkDownloadUrl = json.optNonNullString("apk_download_url", ""),
                    apkFileName = json.optNonNullString("apk_file_name", "filtr-billing-v1.3.apk"),
                    apkSizeBytes = json.optLong("apk_size_bytes", 0L)
                )
            }
            null
        } catch (e: Exception) {
            Log.w(TAG, "fetchAppUpdatePolicy failed: ${e.message}")
            null
        }
    }

    // ==================== CHECKLIST CLOUD SYNC (via sync_metadata) ====================

    suspend fun fetchCloudChecklistCompletions(dateKey: String): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("checklist_state_$dateKey")
    }

    suspend fun saveCloudChecklistCompletions(dateKey: String, json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("checklist_state_$dateKey", json)
    }

    suspend fun fetchCloudCustomTasks(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("checklist_custom_tasks")
    }

    suspend fun saveCloudCustomTasks(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("checklist_custom_tasks", json)
    }

    // ==================== KITCHEN INVENTORY CLOUD SYNC (via sync_metadata) ====================

    suspend fun fetchCloudKitchenCatalog(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("kitchen_inv_catalog")
    }

    suspend fun saveCloudKitchenCatalog(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("kitchen_inv_catalog", json)
    }

    suspend fun fetchCloudKitchenShift(shiftId: String): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("kitchen_inv_shift_$shiftId")
    }

    suspend fun saveCloudKitchenShift(shiftId: String, json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("kitchen_inv_shift_$shiftId", json)
    }

    suspend fun fetchCloudKitchenShiftIndex(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("kitchen_inv_shift_index")
    }

    suspend fun saveCloudKitchenShiftIndex(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("kitchen_inv_shift_index", json)
    }

    suspend fun fetchCloudKitchenInternalUsage(dateKey: String): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("kitchen_inv_internal_$dateKey")
    }

    suspend fun saveCloudKitchenInternalUsage(dateKey: String, json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("kitchen_inv_internal_$dateKey", json)
    }

    suspend fun fetchCloudKitchenAlertRules(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("kitchen_alert_rules")
    }

    suspend fun saveCloudKitchenAlertRules(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("kitchen_alert_rules", json)
    }

    suspend fun fetchCloudKitchenV2Metadata(key: String): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata(key)
    }

    suspend fun saveCloudKitchenV2Metadata(key: String, json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata(key, json)
    }

    suspend fun fetchCloudSkuLinks(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("inventory_sku_links")
    }

    suspend fun saveCloudSkuLinks(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("inventory_sku_links", json)
    }

    suspend fun fetchCloudStaffProfiles(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("attendance_staff_profiles")
    }

    suspend fun saveCloudStaffProfiles(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("attendance_staff_profiles", json)
    }

    suspend fun uploadStaffKycPhoto(fileName: String, imageBytes: ByteArray): Result<String> =
        uploadStoryPhoto(fileName, imageBytes)

    // ==================== STAFF ATTENDANCE CLOUD SYNC (via sync_metadata) ====================

    suspend fun fetchAttendanceStoreConfig(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("attendance_store_config")
    }

    suspend fun saveAttendanceStoreConfig(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("attendance_store_config", json)
    }

    suspend fun fetchAttendanceMonthLogs(monthKey: String): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("attendance_month_$monthKey")
    }

    suspend fun saveAttendanceMonthLogs(monthKey: String, json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("attendance_month_$monthKey", json)
    }

    suspend fun fetchAttendanceStaffRoster(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("attendance_staff_roster")
    }

    suspend fun saveAttendanceStaffRoster(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("attendance_staff_roster", json)
    }

    suspend fun fetchKdsClaims(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("kds_claims_active")
    }

    suspend fun saveKdsClaims(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("kds_claims_active", json)
    }

    suspend fun fetchCafeInventorySkus(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("cafe_inventory_skus_v1")
    }

    suspend fun fetchCafeInventorySkusResult(): Result<String?> = withContext(Dispatchers.IO) {
        fetchSyncMetadataResult("cafe_inventory_skus_v1")
    }

    suspend fun saveCafeInventorySkus(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("cafe_inventory_skus_v1", json)
    }

    suspend fun fetchCafeInventoryLogs(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("cafe_inventory_logs_v1")
    }

    suspend fun fetchCafeInventoryLogsResult(): Result<String?> = withContext(Dispatchers.IO) {
        fetchSyncMetadataResult("cafe_inventory_logs_v1")
    }

    suspend fun saveCafeInventoryLogs(json: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("cafe_inventory_logs_v1", json)
    }

    // ==================== DEEPGRAM REMOTE CONFIG ====================

    data class DeepgramConfig(
        val apiKey: String = "",
        val model: String = "nova-3",
        val language: String = "multi"
    )

    suspend fun fetchDeepgramConfig(): DeepgramConfig? = withContext(Dispatchers.IO) {
        try {
            val raw = fetchSyncMetadata("deepgram_config") ?: return@withContext null
            if (!raw.startsWith("{")) return@withContext null
            val json = JSONObject(raw)
            DeepgramConfig(
                apiKey = json.optNonNullString("api_key", ""),
                model = json.optNonNullString("model", "nova-3").ifBlank { "nova-3" },
                language = json.optNonNullString("language", "multi").ifBlank { "multi" }
            )
        } catch (e: Exception) {
            Log.w(TAG, "fetchDeepgramConfig failed: ${e.message}")
            null
        }
    }

    // ==================== GEMINI REMOTE CONFIG ====================

    data class GeminiRemoteConfig(
        val apiKeys: List<String> = emptyList(),
        val models: List<String> = emptyList()
    )

    suspend fun fetchGeminiConfig(): GeminiRemoteConfig? = withContext(Dispatchers.IO) {
        try {
            val raw = fetchSyncMetadata("gemini_config") ?: return@withContext null
            if (!raw.startsWith("{")) return@withContext null
            val json = JSONObject(raw)
            val keys = mutableListOf<String>()
            json.optNonNullString("api_key", "").trim().takeIf { it.isNotBlank() }?.let { keys.add(it) }
            val extraKeys = json.optJSONArray("backup_keys")
            if (extraKeys != null) {
                for (i in 0 until extraKeys.length()) {
                    val k = extraKeys.optString(i, "").trim()
                    if (k.isNotBlank() && k !in keys) keys.add(k)
                }
            }
            val models = mutableListOf<String>()
            val modelsArr = json.optJSONArray("models")
            if (modelsArr != null) {
                for (i in 0 until modelsArr.length()) {
                    val m = modelsArr.optString(i, "").trim()
                    if (m.isNotBlank() && m !in models) models.add(m)
                }
            }
            if (keys.isEmpty() && models.isEmpty()) null else GeminiRemoteConfig(keys, models)
        } catch (e: Exception) {
            Log.w(TAG, "fetchGeminiConfig failed: ${e.message}")
            null
        }
    }

    // ==================== DEVICE ACCESS REGISTRY & PASSCODE POLICY ====================

    data class AccessPolicyConfig(
        val adminPasscode: String = "FILTR007",
        val staffPasscode: String = "1234",
        val passcodeEpoch: Int = 1,
        val requireOwnerApprovalForAdmin: Boolean = false
    )

    data class DeviceRegistration(
        val registryKey: String,
        val deviceId: String,
        val appRole: String, // "ADMIN" or "STAFF"
        val operatorName: String,
        val deviceModel: String,
        val androidVersion: String,
        val appVersionName: String,
        val appVersionCode: Int,
        val status: String, // "ACTIVE", "PENDING", "REVOKED"
        val passcodeEpoch: Int = 1,
        val firstSeenMs: Long = System.currentTimeMillis(),
        val lastSeenMs: Long = System.currentTimeMillis(),
        val roleUpdatedAtMs: Long = 0L,
        val linkedMemberId: String = "",
        val linkedMemberName: String = "",
        val memberLinkUpdatedAtMs: Long = 0L
    )

    suspend fun fetchGoogleSheetsWebhookUrl(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("google_sheets_webhook_url")?.trim()?.takeIf { it.isNotBlank() }
    }

    suspend fun saveGoogleSheetsWebhookUrl(url: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("google_sheets_webhook_url", url.trim())
    }

    suspend fun fetchGoogleSheetsSpreadsheetUrl(): String? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("google_sheets_url")?.trim()?.takeIf { it.isNotBlank() }
    }

    suspend fun saveGoogleSheetsSpreadsheetUrl(url: String): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("google_sheets_url", url.trim())
    }

    suspend fun fetchPriceAlertThresholdPct(): Double? = withContext(Dispatchers.IO) {
        fetchSyncMetadata("inventory_price_alert_threshold_pct")?.trim()?.toDoubleOrNull()
    }

    suspend fun savePriceAlertThresholdPct(thresholdPct: Double): Result<String> = withContext(Dispatchers.IO) {
        saveSyncMetadata("inventory_price_alert_threshold_pct", thresholdPct.toString())
    }

    suspend fun fetchAccessPolicyConfig(): AccessPolicyConfig = withContext(Dispatchers.IO) {
        try {
            val raw = fetchSyncMetadata("access_policy_config")
            if (!raw.isNullOrBlank() && raw.startsWith("{")) {
                val json = JSONObject(raw)
                return@withContext AccessPolicyConfig(
                    adminPasscode = json.optNonNullString("admin_passcode", "FILTR007"),
                    staffPasscode = json.optNonNullString("staff_passcode", "1234"),
                    passcodeEpoch = json.optInt("passcode_epoch", 1),
                    requireOwnerApprovalForAdmin = json.optBoolean("require_owner_approval_for_admin", false)
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "fetchAccessPolicyConfig fallback: ${e.message}")
        }
        AccessPolicyConfig()
    }

    suspend fun saveAccessPolicyConfig(policy: AccessPolicyConfig): Result<String> = withContext(Dispatchers.IO) {
        val json = JSONObject().apply {
            put("admin_passcode", policy.adminPasscode)
            put("staff_passcode", policy.staffPasscode)
            put("passcode_epoch", policy.passcodeEpoch)
            put("require_owner_approval_for_admin", policy.requireOwnerApprovalForAdmin)
        }
        saveSyncMetadata("access_policy_config", json.toString())
    }

    private fun parseDeviceRegistration(key: String, rawValue: String): DeviceRegistration? {
        return try {
            val json = JSONObject(rawValue)
            val devId = json.optNonNullString("device_id", "").ifBlank {
                key.removePrefix("device_reg_").substringAfterLast("_")
            }
            DeviceRegistration(
                registryKey = key,
                deviceId = devId,
                appRole = json.optNonNullString("app_role", "STAFF"),
                operatorName = json.optNonNullString("operator_name", "Unknown Device"),
                deviceModel = json.optNonNullString("device_model", "Android"),
                androidVersion = json.optNonNullString("android_version", ""),
                appVersionName = json.optNonNullString("app_version_name", ""),
                appVersionCode = json.optInt("app_version_code", 0),
                status = json.optNonNullString("status", "ACTIVE"),
                passcodeEpoch = json.optInt("passcode_epoch", 1),
                firstSeenMs = json.optLong("first_seen_ms", System.currentTimeMillis()),
                lastSeenMs = json.optLong("last_seen_ms", System.currentTimeMillis()),
                roleUpdatedAtMs = json.optLong("role_updated_at_ms", 0L),
                linkedMemberId = json.optNonNullString("linked_member_id", ""),
                linkedMemberName = json.optNonNullString("linked_member_name", ""),
                memberLinkUpdatedAtMs = json.optLong("member_link_updated_at_ms", 0L)
            )
        } catch (e: Exception) {
            null
        }
    }

    private fun deviceRegistrationToJson(reg: DeviceRegistration): String {
        return JSONObject().apply {
            put("device_id", reg.deviceId)
            put("app_role", reg.appRole)
            put("operator_name", reg.operatorName)
            put("device_model", reg.deviceModel)
            put("android_version", reg.androidVersion)
            put("app_version_name", reg.appVersionName)
            put("app_version_code", reg.appVersionCode)
            put("status", reg.status)
            put("passcode_epoch", reg.passcodeEpoch)
            put("first_seen_ms", reg.firstSeenMs)
            put("last_seen_ms", reg.lastSeenMs)
            put("role_updated_at_ms", reg.roleUpdatedAtMs)
            put("linked_member_id", reg.linkedMemberId)
            put("linked_member_name", reg.linkedMemberName)
            put("member_link_updated_at_ms", reg.memberLinkUpdatedAtMs)
        }.toString()
    }

    /**
     * Registers or updates device heartbeat while preserving remote REVOKED/PENDING status
     * set by the Owner/Admin. Client heartbeats can never self-promote PENDING -> ACTIVE.
     */
    suspend fun syncDeviceHeartbeat(
        deviceId: String,
        appRole: String,
        operatorName: String,
        deviceModel: String,
        androidVersion: String,
        appVersionName: String,
        appVersionCode: Int,
        localStatus: String,
        passcodeEpoch: Int,
        localRoleUpdatedAtMs: Long = 0L,
        localLinkedMemberId: String = "",
        localLinkedMemberName: String = "",
        localMemberLinkUpdatedAtMs: Long = 0L
    ): DeviceRegistration? = withContext(Dispatchers.IO) {
        if (!_isInitialized) initialize()
        val key = "device_reg_$deviceId"
        return@withContext try {
            val existingRaw = fetchSyncMetadata(key)
                ?: fetchSyncMetadata("device_reg_${appRole.lowercase()}_$deviceId")
            val existing = if (!existingRaw.isNullOrBlank()) parseDeviceRegistration(key, existingRaw) else null

            // Remote REVOKED and PENDING always take precedence; remote ACTIVE promotes restored REVOKED or approved PENDING devices
            val resolvedStatus = resolveDeviceAccessStatus(existing?.status, localStatus)
            val (resolvedRole, resolvedRoleUpdatedAtMs) = resolveDeviceRole(
                remoteRole = existing?.appRole,
                remoteRoleUpdatedAtMs = existing?.roleUpdatedAtMs ?: 0L,
                localRole = appRole,
                localRoleUpdatedAtMs = localRoleUpdatedAtMs
            )
            val (resolvedMemberId, resolvedMemberName, resolvedMemberLinkTs) = resolveDeviceMemberLink(
                remoteMemberId = existing?.linkedMemberId,
                remoteMemberName = existing?.linkedMemberName,
                remoteUpdatedAtMs = existing?.memberLinkUpdatedAtMs ?: 0L,
                localMemberId = localLinkedMemberId,
                localMemberName = localLinkedMemberName,
                localUpdatedAtMs = localMemberLinkUpdatedAtMs
            )

            val updated = DeviceRegistration(
                registryKey = key,
                deviceId = deviceId,
                appRole = resolvedRole,
                operatorName = operatorName.ifBlank { existing?.operatorName ?: "Unassigned Device" },
                deviceModel = deviceModel,
                androidVersion = androidVersion,
                appVersionName = appVersionName,
                appVersionCode = appVersionCode,
                status = resolvedStatus,
                passcodeEpoch = passcodeEpoch,
                firstSeenMs = existing?.firstSeenMs ?: System.currentTimeMillis(),
                lastSeenMs = System.currentTimeMillis(),
                roleUpdatedAtMs = resolvedRoleUpdatedAtMs,
                linkedMemberId = resolvedMemberId,
                linkedMemberName = resolvedMemberName,
                memberLinkUpdatedAtMs = resolvedMemberLinkTs
            )
            val saveRes = saveSyncMetadata(key, deviceRegistrationToJson(updated))
            if (saveRes.isFailure) {
                Log.w(TAG, "syncDeviceHeartbeat save failed: ${saveRes.exceptionOrNull()?.message}")
                null
            } else {
                updated
            }
        } catch (e: Exception) {
            Log.w(TAG, "syncDeviceHeartbeat failed: ${e.message}")
            null
        }
    }

    suspend fun fetchAllRegisteredDevices(): List<DeviceRegistration> = withContext(Dispatchers.IO) {
        if (!_isInitialized) initialize()
        try {
            val res = turso.execute(
                "SELECT key, value FROM sync_metadata WHERE key LIKE 'device_reg_%' ORDER BY updated_at DESC LIMIT 500",
                emptyList(),
                "fetchAllRegisteredDevices"
            ).getOrNull() ?: return@withContext emptyList()
            val deviceMap = mutableMapOf<String, DeviceRegistration>()
            for (row in res.rows) {
                val key = row.tursoString("key")
                val value = row.tursoString("value")
                parseDeviceRegistration(key, value)?.let { reg ->
                    val dedupId = reg.deviceId.ifBlank { key }
                    val current = deviceMap[dedupId]
                    if (current == null || reg.lastSeenMs > current.lastSeenMs) {
                        deviceMap[dedupId] = reg
                    }
                }
            }
            deviceMap.values.sortedByDescending { it.lastSeenMs }
        } catch (e: Exception) {
            Log.w(TAG, "fetchAllRegisteredDevices failed: ${e.message}")
            emptyList()
        }
    }

    suspend fun setDeviceAccessStatus(registryKey: String, newStatus: String): Result<String> = withContext(Dispatchers.IO) {
        if (!_isInitialized) initialize()
        try {
            val existingRaw = fetchSyncMetadata(registryKey) ?: return@withContext Result.failure(Exception("Device not found"))
            val existing = parseDeviceRegistration(registryKey, existingRaw) ?: return@withContext Result.failure(Exception("Invalid device record"))
            val updated = existing.copy(status = newStatus)
            saveSyncMetadata(registryKey, deviceRegistrationToJson(updated))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun setDeviceRole(registryKey: String, newRole: String): Result<String> = withContext(Dispatchers.IO) {
        if (!_isInitialized) initialize()
        val normalized = newRole.uppercase()
        if (normalized != "ADMIN" && normalized != "STAFF") {
            return@withContext Result.failure(IllegalArgumentException("Invalid role: $newRole"))
        }
        try {
            val existingRaw = fetchSyncMetadata(registryKey) ?: return@withContext Result.failure(Exception("Device not found"))
            val existing = parseDeviceRegistration(registryKey, existingRaw) ?: return@withContext Result.failure(Exception("Invalid device record"))
            val updated = existing.copy(appRole = normalized, roleUpdatedAtMs = System.currentTimeMillis())
            saveSyncMetadata(registryKey, deviceRegistrationToJson(updated))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun setDeviceMemberLink(
        registryKey: String,
        memberId: String,
        memberName: String,
        memberOrgRole: String? = null
    ): Result<String> = withContext(Dispatchers.IO) {
        if (!_isInitialized) initialize()
        try {
            val existingRaw = fetchSyncMetadata(registryKey) ?: return@withContext Result.failure(Exception("Device not found"))
            val existing = parseDeviceRegistration(registryKey, existingRaw) ?: return@withContext Result.failure(Exception("Invalid device record"))
            val now = System.currentTimeMillis()
            val normalizedRole = memberOrgRole?.uppercase()?.takeIf { it == "ADMIN" || it == "STAFF" }
            val updated = existing.copy(
                linkedMemberId = memberId.trim(),
                linkedMemberName = memberName.trim(),
                memberLinkUpdatedAtMs = now,
                appRole = normalizedRole ?: existing.appRole,
                roleUpdatedAtMs = if (normalizedRole != null) now else existing.roleUpdatedAtMs
            )
            saveSyncMetadata(registryKey, deviceRegistrationToJson(updated))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun cascadeMemberPolicyToLinkedDevices(member: StaffRosterEntity): Int = withContext(Dispatchers.IO) {
        if (!_isInitialized) initialize()
        val devices = fetchAllRegisteredDevices()
        var updatedCount = 0
        val now = System.currentTimeMillis()
        val normalizedRole = if (member.orgRole.equals("ADMIN", ignoreCase = true)) "ADMIN" else "STAFF"
        for (dev in devices) {
            if (dev.linkedMemberId == member.id) {
                val updated = if (!member.isActive) {
                    dev.copy(status = "REVOKED", appRole = "STAFF", roleUpdatedAtMs = now)
                } else {
                    dev.copy(appRole = normalizedRole, linkedMemberName = member.name, roleUpdatedAtMs = now)
                }
                if (saveSyncMetadata(dev.registryKey, deviceRegistrationToJson(updated)).isSuccess) {
                    updatedCount++
                }
            }
        }
        updatedCount
    }
}
