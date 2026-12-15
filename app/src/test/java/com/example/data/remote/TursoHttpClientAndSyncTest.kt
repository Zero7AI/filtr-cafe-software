package com.example.data.remote

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.example.data.database.FiltrDatabase
import com.example.data.entity.MenuItemEntity
import com.example.data.entity.OrderEntity
import com.example.data.entity.OrderItemEntity
import com.example.data.entity.OrderWithItems
import com.example.data.repository.FiltrRepository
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
import java.util.concurrent.CopyOnWriteArrayList

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TursoHttpClientAndSyncTest {

    private lateinit var db: FiltrDatabase
    private lateinit var repoScope: CoroutineScope

    @Before
    fun setup() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        db = Room.inMemoryDatabaseBuilder(context, FiltrDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        repoScope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    }

    @After
    fun teardown() {
        repoScope.cancel()
        db.close()
    }

    @Test
    fun `TursoHttpClient encodes typed args and parses pipeline response`() {
        val payloadStr = TursoHttpClient.buildPipelinePayload(
            listOf(TursoStmt("SELECT * FROM menu_items WHERE id = ? AND is_available = ?", listOf(3779, true)))
        )
        val parsedReq = JSONObject(payloadStr)
        val reqs = parsedReq.getJSONArray("requests")
        assertEquals(2, reqs.length())
        assertEquals("execute", reqs.getJSONObject(0).getString("type"))
        assertEquals("close", reqs.getJSONObject(1).getString("type"))
        val args = reqs.getJSONObject(0).getJSONObject("stmt").getJSONArray("args")
        assertEquals("integer", args.getJSONObject(0).getString("type"))
        assertEquals("3779", args.getJSONObject(0).getString("value"))
        assertEquals("integer", args.getJSONObject(1).getString("type"))
        assertEquals("1", args.getJSONObject(1).getString("value"))

        val fakeResp = """
            {
              "results": [
                {
                  "type": "ok",
                  "response": {
                    "type": "execute",
                    "result": {
                      "cols": [{"name": "id"}, {"name": "name"}, {"name": "price"}, {"name": "is_available"}],
                      "rows": [[
                        {"type": "integer", "value": "3779"},
                        {"type": "text", "value": "PEACH ICED TEA"},
                        {"type": "float", "value": 89.0},
                        {"type": "integer", "value": "1"}
                      ]]
                    }
                  }
                },
                {"type": "ok", "response": {"type": "close"}}
              ]
            }
        """.trimIndent()

        val parsed = TursoHttpClient.parsePipelineResponse(fakeResp)
        assertTrue(parsed.isSuccess)
        val rows = parsed.getOrThrow().first().rows
        assertEquals(1, rows.size)
        assertEquals(3779, rows[0].tursoInt("id"))
        assertEquals("PEACH ICED TEA", rows[0].tursoString("name"))
        assertEquals(89.0, rows[0].tursoDouble("price"), 0.001)
        assertTrue(rows[0].tursoBool("is_available"))
    }

    @Test
    fun `SupabaseService saveOrder, getNextOrderSequence, and backfillLocalDataToTurso work over Turso pipeline`() = runTest {
        val executedSqls = CopyOnWriteArrayList<String>()
        val savedOrderIds = CopyOnWriteArrayList<String>()
        val jsonType = "application/json; charset=utf-8".toMediaType()

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val buf = Buffer()
            req.body?.writeTo(buf)
            val reqJson = JSONObject(buf.readUtf8())
            val reqArr = reqJson.getJSONArray("requests")
            val resultsArr = JSONArray()

            for (i in 0 until reqArr.length()) {
                val entry = reqArr.getJSONObject(i)
                if (entry.optString("type") == "close") {
                    resultsArr.put(JSONObject().put("type", "ok").put("response", JSONObject().put("type", "close")))
                    continue
                }
                val stmt = entry.getJSONObject("stmt")
                val sql = stmt.getString("sql").trim()
                val args = stmt.optJSONArray("args") ?: JSONArray()
                executedSqls.add(sql)

                when {
                    sql.contains("INSERT INTO order_sequences", ignoreCase = true) -> {
                        resultsArr.put(
                            JSONObject().put("type", "ok").put(
                                "response",
                                JSONObject().put("type", "execute").put(
                                    "result",
                                    JSONObject()
                                        .put("cols", JSONArray().put(JSONObject().put("name", "last_seq")))
                                        .put("rows", JSONArray().put(JSONArray().put(JSONObject().put("type", "integer").put("value", "1005"))))
                                )
                            )
                        )
                    }
                    sql.contains("INSERT INTO orders", ignoreCase = true) -> {
                        savedOrderIds.add(args.getJSONObject(0).getString("value"))
                        resultsArr.put(
                            JSONObject().put("type", "ok").put(
                                "response",
                                JSONObject().put("type", "execute").put(
                                    "result",
                                    JSONObject().put("cols", JSONArray()).put("rows", JSONArray())
                                )
                            )
                        )
                    }
                    else -> {
                        resultsArr.put(
                            JSONObject().put("type", "ok").put(
                                "response",
                                JSONObject().put("type", "execute").put(
                                    "result",
                                    JSONObject().put("cols", JSONArray()).put("rows", JSONArray())
                                )
                            )
                        )
                    }
                }
            }

            Response.Builder()
                .request(req)
                .protocol(Protocol.HTTP_1_1)
                .code(200)
                .message("OK")
                .body(JSONObject().put("results", resultsArr).toString().toResponseBody(jsonType))
                .build()
        }

        val constructor = SupabaseService::class.java.getDeclaredConstructor()
        constructor.isAccessible = true
        val service = constructor.newInstance()
        val okClient = OkHttpClient.Builder().addInterceptor(interceptor).build()
        SupabaseService::class.java.getDeclaredField("client").apply {
            isAccessible = true
            set(service, okClient)
        }
        SupabaseService::class.java.getDeclaredField("_isInitialized").apply {
            isAccessible = true
            setBoolean(service, true)
        }

        val seqRes = service.getNextOrderSequence("20261215")
        assertTrue(seqRes.isSuccess)
        assertEquals(1005, seqRes.getOrThrow())

        db.menuDao().insertAll(
            listOf(MenuItemEntity(id = 3779, name = "PEACH ICED TEA", category = "BEVERAGES", price = 89.0))
        )
        db.orderDao().insertOrderWithItems(
            OrderEntity(
                orderId = "FLT-20261215-1005",
                customerName = "Cafe Guest",
                totalAmount = 89.0,
                timestamp = 1797300000000L,
                syncStatus = "PENDING"
            ),
            listOf(
                OrderItemEntity(
                    orderId = "FLT-20261215-1005",
                    menuItemId = 3779,
                    itemName = "PEACH ICED TEA",
                    itemPrice = 89.0,
                    quantity = 1,
                    subtotal = 89.0
                )
            )
        )

        val repo = FiltrRepository(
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
            supabaseService = service,
            externalScope = repoScope
        )

        val backfillRes = repo.backfillLocalDataToTurso(1794873600000L)
        assertTrue(backfillRes.isSuccess)
        val summary = backfillRes.getOrThrow()
        assertEquals(1, summary.ordersSynced)
        assertEquals(1, summary.menuItemsSynced)
        assertTrue(savedOrderIds.contains("FLT-20261215-1005"))
        assertEquals("SYNCED", db.orderDao().getOrderById("FLT-20261215-1005")?.order?.syncStatus)
    }
}
