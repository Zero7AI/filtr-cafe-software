package com.example.data.repository

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.example.data.database.FiltrDatabase
import com.example.data.entity.CafeInventoryLogEntity
import com.example.data.entity.CafeInventorySkuEntity
import com.example.data.remote.SupabaseService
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
import java.util.concurrent.ConcurrentHashMap

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CafeInventorySyncTest {

    private lateinit var dbDeviceA: FiltrDatabase
    private lateinit var dbDeviceB: FiltrDatabase
    private lateinit var repoDeviceA: FiltrRepository
    private lateinit var repoDeviceB: FiltrRepository
    private lateinit var repoScope: CoroutineScope
    private lateinit var fakeMetadataStore: ConcurrentHashMap<String, String>

    private fun createIsolatedSupabaseService(store: ConcurrentHashMap<String, String>): SupabaseService {
        val constructor = SupabaseService::class.java.getDeclaredConstructor()
        constructor.isAccessible = true
        val service = constructor.newInstance()

        val jsonType = "application/json; charset=utf-8".toMediaType()
        val interceptor = Interceptor { chain ->
            val request = chain.request()
            if (request.method == "GET") {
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
        val fakeSupabase = createIsolatedSupabaseService(fakeMetadataStore)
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
}
