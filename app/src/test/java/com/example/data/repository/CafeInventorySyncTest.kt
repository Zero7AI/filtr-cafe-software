package com.example.data.repository

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.example.data.database.FiltrDatabase
import com.example.data.entity.CafeInventoryLogEntity
import com.example.data.entity.CafeInventorySkuEntity
import com.example.data.entity.InventoryOrderEntity
import com.example.data.entity.InventoryOrderItemEntity
import com.example.data.remote.SupabaseService
import com.example.domain.cafeinventory.CafeInventoryCatalog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.runTest
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.net.URLDecoder
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CafeInventorySyncTest {

    private lateinit var dbDeviceA: FiltrDatabase
    private lateinit var dbDeviceB: FiltrDatabase
    private lateinit var repoDeviceA: FiltrRepository
    private lateinit var repoDeviceB: FiltrRepository
    private lateinit var repoScope: CoroutineScope
    private lateinit var fakeMetadataStore: ConcurrentHashMap<String, String>
    private lateinit var failGets: AtomicBoolean
    private lateinit var savedInventoryOrderIds: MutableList<String>

    private fun createIsolatedSupabaseService(
        store: ConcurrentHashMap<String, String>,
        failGetFlag: AtomicBoolean,
        savedInvOrders: MutableList<String>
    ): SupabaseService {
        val constructor = SupabaseService::class.java.getDeclaredConstructor()
        constructor.isAccessible = true
        val service = constructor.newInstance()

        val jsonType = "application/json; charset=utf-8".toMediaType()
        val interceptor = Interceptor { chain ->
            val request = chain.request()
            if (request.method == "GET") {
                if (failGetFlag.get()) {
                    return@Interceptor Response.Builder()
                        .request(request)
                        .protocol(Protocol.HTTP_1_1)
                        .code(500)
                        .message("Internal Server Error")
                        .body("""{"message":"boom"}""".toResponseBody(jsonType))
                        .build()
                }
                val rawQuery = request.url.encodedQuery.orEmpty()
                val keyParam = rawQuery.split("&")
                    .firstOrNull { it.startsWith("key=eq.") }
                    ?.removePrefix("key=eq.")
                    ?.let { URLDecoder.decode(it, "UTF-8") }
                    .orEmpty()
                val stored = store[keyParam]
                val bodyJson = if (stored != null) {
                    JSONArray().put(
                        JSONObject().apply {
                            put("key", keyParam)
                            put("value", stored)
                        }
                    ).toString()
                } else {
                    "[]"
                }
                Response.Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(bodyJson.toResponseBody(jsonType))
                    .build()
            } else {
                val buffer = Buffer()
                request.body?.writeTo(buffer)
                val bodyText = buffer.readUtf8()
                if (bodyText.startsWith("{")) {
                    val bodyObj = JSONObject(bodyText)
                    if (bodyObj.has("key") && bodyObj.has("value")) {
                        store[bodyObj.getString("key")] = bodyObj.getString("value")
                    }
                    if (request.url.encodedPath.endsWith("/inventory_orders") && bodyObj.has("order_id")) {
                        savedInvOrders.add(bodyObj.getString("order_id"))
                    }
                }
                Response.Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body("{}".toResponseBody(jsonType))
                    .build()
            }
        }

        val okClient = OkHttpClient.Builder().addInterceptor(interceptor).build()
        SupabaseService::class.java.getDeclaredField("client").apply {
            isAccessible = true
            set(service, okClient)
        }
        SupabaseService::class.java.getDeclaredField("_isInitialized").apply {
            isAccessible = true
            setBoolean(service, true)
        }
        return service
    }

    private fun buildRepo(db: FiltrDatabase, supabase: SupabaseService): FiltrRepository =
        FiltrRepository(
            menuDao = db.menuDao(),
            orderDao = db.orderDao(),
            upiAccountDao = db.upiAccountDao(),
            inventoryDao = db.inventoryDao(),
            customerDao = db.customerDao(),
            fixedCostDao = db.fixedCostDao(),
            checklistDao = db.checklistDao(),
            kitchenInventoryDao = db.kitchenInventoryDao(),
            attendanceDao = db.attendanceDao(),
            kdsClaimDao = db.kdsClaimDao(),
            cafeInventoryDao = db.cafeInventoryDao(),
            supabaseService = supabase,
            externalScope = repoScope
        )

    @Before
    fun setup() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        dbDeviceA = Room.inMemoryDatabaseBuilder(context, FiltrDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        dbDeviceB = Room.inMemoryDatabaseBuilder(context, FiltrDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        fakeMetadataStore = ConcurrentHashMap()
        failGets = AtomicBoolean(false)
        savedInventoryOrderIds = Collections.synchronizedList(mutableListOf())
        val fakeSupabase = createIsolatedSupabaseService(fakeMetadataStore, failGets, savedInventoryOrderIds)
        repoScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        repoDeviceA = buildRepo(dbDeviceA, fakeSupabase)
        repoDeviceB = buildRepo(dbDeviceB, fakeSupabase)
    }

    @After
    fun tearDown() {
        repoScope.cancel()
        dbDeviceA.close()
        dbDeviceB.close()
    }

    @Test
    fun `stock in and closing logs sync from staff device to admin device without duplicating logs`() = runTest {
        val milkA = CafeInventorySkuEntity(
            id = "milk",
            name = "Milk",
            section = "KITCHEN",
            type = "DUAL_MILK",
            unit = "pkts",
            orderIndex = 0,
            sealed = 6,
            unsealed = 0.5,
            grams = 0,
            status = "SUFFICIENT",
            minThreshold = 4.0,
            usedToday = 2.5,
            updatedAt = 2000L
        )
        val milkBStale = milkA.copy(sealed = 0, unsealed = 0.0, usedToday = 0.0, updatedAt = 1000L)
        dbDeviceA.cafeInventoryDao().upsertSku(milkA)
        dbDeviceB.cafeInventoryDao().upsertSku(milkBStale)

        dbDeviceA.cafeInventoryDao().insertLog(
            CafeInventoryLogEntity(
                dateKey = "2026-12-11",
                timestamp = 2000L,
                eventType = "STOCK_IN",
                actorName = "Rohan",
                entriesJson = """[{"id":"milk","name":"Milk","detail":"+6 sealed"}]"""
            )
        )

        repoDeviceA.syncCafeInventoryToCloud()
        assertTrue(fakeMetadataStore.containsKey("cafe_inventory_skus_v1"))
        assertTrue(fakeMetadataStore.containsKey("cafe_inventory_logs_v1"))

        // Device B (Admin) reconciles twice -> fetches updated SKU and single audit log without duplicates
        repoDeviceB.reconcileCafeInventoryFromCloud()
        repoDeviceB.reconcileCafeInventoryFromCloud()

        val syncedMilkB = dbDeviceB.cafeInventoryDao().getAllSkusSync().first { it.id == "milk" }
        assertEquals(6, syncedMilkB.sealed)
        assertEquals(0.5, syncedMilkB.unsealed, 0.001)
        assertEquals(2.5, syncedMilkB.usedToday, 0.001)
        assertEquals(2000L, syncedMilkB.updatedAt)

        val syncedLogsB = dbDeviceB.cafeInventoryDao().getAllLogsSync()
        assertEquals(1, syncedLogsB.size)
        assertEquals("STOCK_IN", syncedLogsB[0].eventType)
        assertEquals("Rohan", syncedLogsB[0].actorName)
    }

    @Test
    fun `newer updatedAt wins per SKU during concurrent updates from two devices`() = runTest {
        val milkOlder = CafeInventorySkuEntity(
            id = "milk",
            name = "Milk",
            section = "KITCHEN",
            type = "DUAL_MILK",
            unit = "pkts",
            orderIndex = 0,
            sealed = 3,
            updatedAt = 1500L
        )
        val milkNewer = milkOlder.copy(sealed = 8, updatedAt = 3000L)
        val syrupNewerOnA = CafeInventorySkuEntity(
            id = "condensed_milk",
            name = "Condensed Milk",
            section = "KITCHEN",
            type = "SEALED",
            unit = "pkts",
            orderIndex = 1,
            sealed = 5,
            updatedAt = 2500L
        )

        dbDeviceA.cafeInventoryDao().upsertSkus(listOf(milkOlder, syrupNewerOnA))
        dbDeviceB.cafeInventoryDao().upsertSkus(listOf(milkNewer))

        repoDeviceA.syncCafeInventoryToCloud()
        repoDeviceB.syncCafeInventoryToCloud()
        repoDeviceA.reconcileCafeInventoryFromCloud()

        val finalA = dbDeviceA.cafeInventoryDao().getAllSkusSync().associateBy { it.id }
        val finalB = dbDeviceB.cafeInventoryDao().getAllSkusSync().associateBy { it.id }

        assertEquals(8, finalA["milk"]?.sealed)
        assertEquals(8, finalB["milk"]?.sealed)
        assertEquals(5, finalA["condensed_milk"]?.sealed)
        assertEquals(5, finalB["condensed_milk"]?.sealed)
    }

    @Test
    fun `fresh install with defaultSkus updatedAt zero pulls cloud stock and never overwrites cloud with zeros`() = runTest {
        // Device A pushes live stock to cloud
        val liveSkus = CafeInventoryCatalog.defaultSkus(nowMs = 5000L).map { sku ->
            when (sku.id) {
                "milk" -> sku.copy(sealed = 12, unsealed = 1.5, usedToday = 4.0)
                "paneer" -> sku.copy(grams = 1250, usedToday = 250.0)
                else -> sku
            }
        }
        dbDeviceA.cafeInventoryDao().upsertSkus(liveSkus)
        repoDeviceA.syncCafeInventoryToCloud()

        // Device B is a fresh install seeded with defaultSkus() (updatedAt == 0L, all zero stock)
        val freshDefaults = CafeInventoryCatalog.defaultSkus()
        assertTrue(freshDefaults.all { it.updatedAt == 0L })
        dbDeviceB.cafeInventoryDao().upsertSkus(freshDefaults)

        // Fresh install reconciles from cloud
        repoDeviceB.reconcileCafeInventoryFromCloud()

        val syncedB = dbDeviceB.cafeInventoryDao().getAllSkusSync().associateBy { it.id }
        assertEquals(12, syncedB["milk"]?.sealed)
        assertEquals(1.5, syncedB["milk"]?.unsealed ?: 0.0, 0.001)
        assertEquals(1250, syncedB["paneer"]?.grams)

        // Verify cloud was NOT overwritten with zeros by re-reconciling into a clean check
        val cloudJson = fakeMetadataStore["cafe_inventory_skus_v1"].orEmpty()
        assertTrue(cloudJson.contains("\"sealed\":12"))
        assertTrue(cloudJson.contains("\"grams\":1250"))
    }

    @Test
    fun `failed network GET HTTP 500 during reconcile or sync aborts safely without overwriting cloud`() = runTest {
        // Device A seeds cloud with live SKU + log
        val cloudMilk = CafeInventoryCatalog.defaultSkus(nowMs = 5000L)
            .first { it.id == "milk" }
            .copy(sealed = 10, unsealed = 1.0)
        dbDeviceA.cafeInventoryDao().upsertSku(cloudMilk)
        dbDeviceA.cafeInventoryDao().insertLog(
            CafeInventoryLogEntity(
                dateKey = "2026-12-11",
                timestamp = 5000L,
                eventType = "STOCK_IN",
                actorName = "Aarav",
                entriesJson = """[{"id":"milk","name":"Milk","detail":"+10 sealed"}]"""
            )
        )
        repoDeviceA.syncCafeInventoryToCloud()

        val cloudSkusBefore = fakeMetadataStore["cafe_inventory_skus_v1"]
        val cloudLogsBefore = fakeMetadataStore["cafe_inventory_logs_v1"]

        // Device B has local-only newer SKU and log, then network GET fails with HTTP 500
        val localOnlySyrup = CafeInventoryCatalog.defaultSkus(nowMs = 9000L)
            .first { it.id == "condensed_milk" }
            .copy(sealed = 7)
        dbDeviceB.cafeInventoryDao().upsertSku(localOnlySyrup)
        dbDeviceB.cafeInventoryDao().insertLog(
            CafeInventoryLogEntity(
                dateKey = "2026-12-11",
                timestamp = 9000L,
                eventType = "STOCK_IN",
                actorName = "Riya",
                entriesJson = """[{"id":"condensed_milk","name":"Condensed Milk","detail":"+7 sealed"}]"""
            )
        )

        failGets.set(true)
        repoDeviceB.reconcileCafeInventoryFromCloud()
        repoDeviceB.syncCafeInventoryToCloud()

        // Cloud state must remain completely intact (not overwritten with Device B's local-only data)
        assertEquals(cloudSkusBefore, fakeMetadataStore["cafe_inventory_skus_v1"])
        assertEquals(cloudLogsBefore, fakeMetadataStore["cafe_inventory_logs_v1"])
    }

    @Test
    fun `offline pending inventory orders are retried by syncPendingOrdersToSupabase and marked SYNCED`() = runTest {
        val pendingOrder = InventoryOrderEntity(
            orderId = "INV-20261211-001",
            timestamp = 1_700_000_000_000L,
            supplierName = "Blinkit",
            totalAmount = 640.0,
            notes = "Offline purchase",
            syncStatus = "PENDING"
        )
        val items = listOf(
            InventoryOrderItemEntity(
                orderId = "INV-20261211-001",
                itemName = "Milk",
                quantity = 10.0,
                unit = "L",
                unitPrice = 64.0,
                subtotal = 640.0
            )
        )
        dbDeviceA.inventoryDao().insertInventoryOrderWithItems(pendingOrder, items)
        assertEquals(1, dbDeviceA.inventoryDao().getUnsyncedInventoryOrders().size)

        repoDeviceA.syncPendingOrdersToSupabase()

        assertTrue(savedInventoryOrderIds.contains("INV-20261211-001"))
        assertEquals(0, dbDeviceA.inventoryDao().getUnsyncedInventoryOrders().size)
        val updatedOrder = dbDeviceA.inventoryDao().getInventoryOrderById("INV-20261211-001")
        assertEquals("SYNCED", updatedOrder?.syncStatus)
    }
}
