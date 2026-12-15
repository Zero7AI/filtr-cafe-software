package com.example.data.remote

import android.util.Log
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

data class TursoStmt(
    val sql: String,
    val args: List<Any?> = emptyList()
)

data class TursoResultSet(
    val columns: List<String>,
    val rows: List<Map<String, String?>>
) {
    fun isEmpty(): Boolean = rows.isEmpty()

    fun firstOrNull(): Map<String, String?>? = rows.firstOrNull()
}

fun Map<String, String?>.tursoString(col: String, fallback: String = ""): String =
    this[col] ?: fallback

fun Map<String, String?>.tursoInt(col: String, fallback: Int = 0): Int =
    this[col]?.toIntOrNull() ?: this[col]?.toDoubleOrNull()?.toInt() ?: fallback

fun Map<String, String?>.tursoLong(col: String, fallback: Long = 0L): Long =
    this[col]?.toLongOrNull() ?: this[col]?.toDoubleOrNull()?.toLong() ?: fallback

fun Map<String, String?>.tursoDouble(col: String, fallback: Double = 0.0): Double =
    this[col]?.toDoubleOrNull() ?: fallback

fun Map<String, String?>.tursoBool(col: String, fallback: Boolean = false): Boolean {
    val raw = this[col]?.trim()?.lowercase() ?: return fallback
    return when (raw) {
        "1", "true", "yes" -> true
        "0", "false", "no" -> false
        else -> fallback
    }
}

class TursoHttpClient(
    private val tursoUrl: String,
    private val authToken: String,
    private val onHttpOutcome: (Int, String) -> Unit = { _, _ -> },
    private val clientProvider: () -> OkHttpClient?
) {
    companion object {
        private const val TAG = "TursoHttpClient"
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        internal fun toTursoArg(value: Any?): JSONObject = JSONObject().apply {
            when (value) {
                null -> put("type", "null")
                is Boolean -> {
                    put("type", "integer")
                    put("value", if (value) "1" else "0")
                }
                is Int, is Long, is Short, is Byte -> {
                    put("type", "integer")
                    put("value", value.toString())
                }
                is Float, is Double -> {
                    put("type", "float")
                    put("value", value.toDouble())
                }
                else -> {
                    put("type", "text")
                    put("value", value.toString())
                }
            }
        }

        internal fun buildPipelinePayload(stmts: List<TursoStmt>): String {
            val requests = JSONArray()
            for (stmt in stmts) {
                val argsArr = JSONArray()
                for (arg in stmt.args) {
                    argsArr.put(toTursoArg(arg))
                }
                requests.put(
                    JSONObject().apply {
                        put("type", "execute")
                        put(
                            "stmt",
                            JSONObject().apply {
                                put("sql", stmt.sql)
                                put("args", argsArr)
                            }
                        )
                    }
                )
            }
            requests.put(JSONObject().apply { put("type", "close") })
            return JSONObject().apply { put("requests", requests) }.toString()
        }

        internal fun parsePipelineResponse(bodyStr: String): Result<List<TursoResultSet>> {
            return try {
                val root = JSONObject(bodyStr)
                val resultsArr = root.optJSONArray("results")
                    ?: return Result.failure(Exception("Turso response missing 'results'"))
                val parsed = mutableListOf<TursoResultSet>()
                for (i in 0 until resultsArr.length()) {
                    val entry = resultsArr.optJSONObject(i) ?: continue
                    val entryType = entry.optString("type", "")
                    if (entryType == "error") {
                        val errMsg = entry.optJSONObject("error")?.optString("message", "Unknown Turso error")
                            ?: "Unknown Turso error"
                        return Result.failure(Exception("Turso SQL error: $errMsg"))
                    }
                    if (entryType == "ok") {
                        val responseObj = entry.optJSONObject("response") ?: continue
                        if (responseObj.optString("type", "") != "execute") continue
                        val resultObj = responseObj.optJSONObject("result") ?: continue
                        val colsArr = resultObj.optJSONArray("cols") ?: JSONArray()
                        val columns = mutableListOf<String>()
                        for (c in 0 until colsArr.length()) {
                            val colName = colsArr.optJSONObject(c)?.optString("name", "") ?: ""
                            columns.add(colName)
                        }
                        val rowsArr = resultObj.optJSONArray("rows") ?: JSONArray()
                        val rows = mutableListOf<Map<String, String?>>()
                        for (r in 0 until rowsArr.length()) {
                            val rowCells = rowsArr.optJSONArray(r) ?: continue
                            val rowMap = LinkedHashMap<String, String?>(columns.size)
                            for (c in 0 until columns.size) {
                                val cell = rowCells.optJSONObject(c)
                                val cellType = cell?.optString("type", "null") ?: "null"
                                val value: String? = if (cell == null || cellType == "null" || cell.isNull("value")) {
                                    null
                                } else {
                                    cell.opt("value")?.toString()
                                }
                                rowMap[columns[c]] = value
                            }
                            rows.add(rowMap)
                        }
                        parsed.add(TursoResultSet(columns = columns, rows = rows))
                    }
                }
                Result.success(parsed)
            } catch (e: Exception) {
                Result.failure(e)
            }
        }
    }

    fun executeBatch(
        stmts: List<TursoStmt>,
        actionLabel: String = "tursoBatch"
    ): Result<List<TursoResultSet>> {
        if (stmts.isEmpty()) return Result.success(emptyList())
        val okClient = clientProvider()
            ?: return Result.failure(Exception("$actionLabel: HTTP client not initialized"))
        val payload = buildPipelinePayload(stmts)
        val req = Request.Builder()
            .url(tursoUrl)
            .addHeader("Authorization", "Bearer $authToken")
            .addHeader("Content-Type", "application/json")
            .post(payload.toRequestBody(JSON_MEDIA_TYPE))
            .build()

        val resp = try {
            okClient.newCall(req).execute()
        } catch (e: Exception) {
            Log.e(TAG, "$actionLabel HTTP failed: ${e.message}")
            return Result.failure(e)
        }

        return resp.use { r ->
            val bodyStr = r.body?.string().orEmpty()
            onHttpOutcome(r.code, bodyStr)
            if (!r.isSuccessful) {
                Log.w(TAG, "$actionLabel failed: HTTP ${r.code} ${bodyStr.take(250)}")
                Result.failure(Exception("$actionLabel failed with HTTP ${r.code}"))
            } else {
                parsePipelineResponse(bodyStr).onFailure { err ->
                    Log.w(TAG, "$actionLabel parse error: ${err.message}")
                }
            }
        }
    }

    fun execute(
        sql: String,
        args: List<Any?> = emptyList(),
        actionLabel: String = "tursoQuery"
    ): Result<TursoResultSet> {
        val batchRes = executeBatch(listOf(TursoStmt(sql, args)), actionLabel)
        return batchRes.map { results ->
            results.firstOrNull() ?: TursoResultSet(emptyList(), emptyList())
        }
    }
}
