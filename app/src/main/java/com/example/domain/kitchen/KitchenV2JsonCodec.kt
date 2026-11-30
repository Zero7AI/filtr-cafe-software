package com.example.domain.kitchen

import org.json.JSONArray
import org.json.JSONObject

/**
 * Matches the JSON wire format stored in Supabase `sync_metadata` by web/lib/domain/kitchen-store.ts.
 */
object KitchenV2JsonCodec {

    private fun trackingTypeFromString(raw: String?): KitchenTrackingType {
        return if (raw.equals("PACKET", ignoreCase = true)) {
            KitchenTrackingType.PACKET
        } else {
            KitchenTrackingType.WEIGHT
        }
    }

    private fun balanceToJson(b: KitchenBalanceV2): JSONObject = JSONObject().apply {
        put("skuId", b.skuId)
        put("skuName", b.skuName)
        put("trackingType", b.trackingType.id)
        put("sealedQty", b.sealedQty)
        put("unsealedQty", b.unsealedQty)
        put("weightQty", b.weightQty)
        put("unitLabel", b.unitLabel)
        put("updatedAt", b.updatedAt)
        put("updatedBy", b.updatedBy)
    }

    private fun balanceFromJson(obj: JSONObject?): KitchenBalanceV2? {
        if (obj == null) return null
        val skuId = obj.optString("skuId", "")
        if (skuId.isBlank()) return null
        return KitchenBalanceV2(
            skuId = skuId,
            skuName = obj.optString("skuName", ""),
            trackingType = trackingTypeFromString(obj.optString("trackingType")),
            sealedQty = obj.optInt("sealedQty", 0),
            unsealedQty = if (obj.optInt("unsealedQty", 0) == 1) 1 else 0,
            weightQty = obj.optDouble("weightQty", 0.0),
            unitLabel = obj.optString("unitLabel", "pcs"),
            updatedAt = obj.optLong("updatedAt", 0L),
            updatedBy = obj.optString("updatedBy", "System")
        )
    }

    fun encodeBalancesMap(map: Map<String, KitchenBalanceV2>): String {
        val root = JSONObject()
        map.forEach { (k, v) -> root.put(k, balanceToJson(v)) }
        return root.toString()
    }

    fun decodeBalancesMap(raw: String?): Map<String, KitchenBalanceV2> {
        if (raw.isNullOrBlank()) return emptyMap()
        return runCatching {
            val root = JSONObject(raw)
            val out = mutableMapOf<String, KitchenBalanceV2>()
            val keys = root.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                balanceFromJson(root.optJSONObject(k))?.let { out[k] = it }
            }
            out
        }.getOrDefault(emptyMap())
    }

    fun encodeStockInList(list: List<KitchenStockInTxV2>): String {
        val arr = JSONArray()
        list.forEach { tx ->
            arr.put(
                JSONObject().apply {
                    put("id", tx.id)
                    put("idempotencyKey", tx.idempotencyKey)
                    put("skuId", tx.skuId)
                    put("skuName", tx.skuName)
                    put("businessDate", tx.businessDate)
                    put("trackingType", tx.trackingType.id)
                    put("sealedReceived", tx.sealedReceived)
                    put("unsealedReceived", tx.unsealedReceived)
                    put("weightReceived", tx.weightReceived)
                    put("unitLabel", tx.unitLabel)
                    put("supplierName", tx.supplierName)
                    put("staffName", tx.staffName)
                    put("timestamp", tx.timestamp)
                }
            )
        }
        return arr.toString()
    }

    fun decodeStockInList(raw: String?): List<KitchenStockInTxV2> {
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    add(
                        KitchenStockInTxV2(
                            id = o.optString("id"),
                            idempotencyKey = o.optString("idempotencyKey"),
                            skuId = o.optString("skuId"),
                            skuName = o.optString("skuName"),
                            businessDate = o.optString("businessDate"),
                            trackingType = trackingTypeFromString(o.optString("trackingType")),
                            sealedReceived = o.optInt("sealedReceived", 0),
                            unsealedReceived = if (o.optInt("unsealedReceived", 0) == 1) 1 else 0,
                            weightReceived = o.optDouble("weightReceived", 0.0),
                            unitLabel = o.optString("unitLabel", "pcs"),
                            supplierName = o.optString("supplierName", ""),
                            staffName = o.optString("staffName", "Staff"),
                            timestamp = o.optLong("timestamp", 0L)
                        )
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    fun encodeClosingList(list: List<KitchenClosingRecordV2>): String {
        val arr = JSONArray()
        list.forEach { c ->
            arr.put(
                JSONObject().apply {
                    put("id", c.id)
                    put("idempotencyKey", c.idempotencyKey)
                    put("skuId", c.skuId)
                    put("skuName", c.skuName)
                    put("businessDate", c.businessDate)
                    put("trackingType", c.trackingType.id)
                    put("status", c.status.id)
                    put("openingSealed", c.openingSealed)
                    put("openingUnsealed", c.openingUnsealed)
                    put("openingWeight", c.openingWeight)
                    put("receivedSealed", c.receivedSealed)
                    put("receivedUnsealed", c.receivedUnsealed)
                    put("receivedWeight", c.receivedWeight)
                    put("availableSealed", c.availableSealed)
                    put("availableUnsealed", c.availableUnsealed)
                    put("availableWeight", c.availableWeight)
                    put("closingSealed", c.closingSealed)
                    put("closingUnsealed", c.closingUnsealed)
                    put("closingWeight", c.closingWeight)
                    put("consumption", c.consumption)
                    put("staffName", c.staffName)
                    put("createdAt", c.createdAt)
                    put("updatedAt", c.updatedAt)
                }
            )
        }
        return arr.toString()
    }

    fun decodeClosingList(raw: String?): List<KitchenClosingRecordV2> {
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    add(
                        KitchenClosingRecordV2(
                            id = o.optString("id"),
                            idempotencyKey = o.optString("idempotencyKey"),
                            skuId = o.optString("skuId"),
                            skuName = o.optString("skuName"),
                            businessDate = o.optString("businessDate"),
                            trackingType = trackingTypeFromString(o.optString("trackingType")),
                            status = if (o.optString("status").equals("FINAL", ignoreCase = true)) {
                                KitchenClosingStatus.FINAL
                            } else {
                                KitchenClosingStatus.DRAFT
                            },
                            openingSealed = o.optInt("openingSealed", 0),
                            openingUnsealed = o.optInt("openingUnsealed", 0),
                            openingWeight = o.optDouble("openingWeight", 0.0),
                            receivedSealed = o.optInt("receivedSealed", 0),
                            receivedUnsealed = o.optInt("receivedUnsealed", 0),
                            receivedWeight = o.optDouble("receivedWeight", 0.0),
                            availableSealed = o.optInt("availableSealed", 0),
                            availableUnsealed = o.optInt("availableUnsealed", 0),
                            availableWeight = o.optDouble("availableWeight", 0.0),
                            closingSealed = o.optInt("closingSealed", 0),
                            closingUnsealed = o.optInt("closingUnsealed", 0),
                            closingWeight = o.optDouble("closingWeight", 0.0),
                            consumption = o.optDouble("consumption", 0.0),
                            staffName = o.optString("staffName", "Staff"),
                            createdAt = o.optLong("createdAt", 0L),
                            updatedAt = o.optLong("updatedAt", 0L)
                        )
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    fun encodeAuditList(list: List<KitchenAuditEntryV2>): String {
        val arr = JSONArray()
        list.forEach { a ->
            arr.put(
                JSONObject().apply {
                    put("id", a.id)
                    put("idempotencyKey", a.idempotencyKey)
                    put("skuId", a.skuId)
                    put("skuName", a.skuName)
                    put("businessDate", a.businessDate)
                    put("actionType", a.actionType.id)
                    put("previousBalance", balanceToJson(a.previousBalance))
                    put("newBalance", balanceToJson(a.newBalance))
                    put("deltaSummary", a.deltaSummary)
                    put("reason", a.reason)
                    put("actorName", a.actorName)
                    put("actorRole", a.actorRole)
                    put("timestamp", a.timestamp)
                }
            )
        }
        return arr.toString()
    }

    fun decodeAuditList(raw: String?): List<KitchenAuditEntryV2> {
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val prev = balanceFromJson(o.optJSONObject("previousBalance")) ?: continue
                    val next = balanceFromJson(o.optJSONObject("newBalance")) ?: continue
                    val action = when (o.optString("actionType")) {
                        "STOCK_IN" -> KitchenAuditActionType.STOCK_IN
                        "ADMIN_CORRECTION" -> KitchenAuditActionType.ADMIN_CORRECTION
                        else -> KitchenAuditActionType.DAILY_CLOSING
                    }
                    add(
                        KitchenAuditEntryV2(
                            id = o.optString("id"),
                            idempotencyKey = o.optString("idempotencyKey"),
                            skuId = o.optString("skuId"),
                            skuName = o.optString("skuName"),
                            businessDate = o.optString("businessDate"),
                            actionType = action,
                            previousBalance = prev,
                            newBalance = next,
                            deltaSummary = o.optString("deltaSummary"),
                            reason = o.optString("reason"),
                            actorName = o.optString("actorName"),
                            actorRole = o.optString("actorRole"),
                            timestamp = o.optLong("timestamp", 0L)
                        )
                    )
                }
            }
        }.getOrDefault(emptyList())
    }
}
