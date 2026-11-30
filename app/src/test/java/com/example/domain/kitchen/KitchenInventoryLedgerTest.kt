package com.example.domain.kitchen

import com.example.data.entity.KitchenInventoryItemEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class KitchenInventoryLedgerTest {

    private val milkPacketItem = KitchenInventoryItemEntity(
        id = "uht_milk",
        name = "UHT Milk",
        iconEmoji = "🥛",
        sectionId = "REFRIGERATOR_FREEZER",
        countingMode = "SEALED_AND_PERCENTAGE",
        unitLabel = "ml",
        containerLabel = "packets",
        packSize = 1000.0,
        minStockThreshold = 4000.0,
        targetStockLevel = 12000.0,
        orderIndex = 1,
        isDefault = true,
        isActive = true
    )

    private val matchaWeightItem = KitchenInventoryItemEntity(
        id = "matcha_powder",
        name = "Matcha Powder",
        iconEmoji = "🍵",
        sectionId = "NORMAL_TEMPERATURE",
        countingMode = "DIRECT_GRAMS",
        unitLabel = "g",
        containerLabel = "",
        packSize = 1.0,
        minStockThreshold = 200.0,
        targetStockLevel = 1000.0,
        orderIndex = 2,
        isDefault = true,
        isActive = true
    )

    @Test
    fun test1_packetStockIn_preservesExistingUnsealedAndAddsSealed() {
        val engine = KitchenV2Engine()
        engine.seedItemBalance(
            milkPacketItem,
            KitchenBalanceV2(
                skuId = milkPacketItem.id,
                skuName = milkPacketItem.name,
                trackingType = KitchenTrackingType.PACKET,
                sealedQty = 10,
                unsealedQty = 1,
                unitLabel = "ml"
            )
        )

        val res = engine.recordStockIn(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "si-1",
            sealedReceived = 6,
            unsealedReceived = 0,
            actorName = "Rahul",
            actorRole = "STAFF",
            timestamp = 1000L
        )

        assertTrue(res.ok)
        val bal = engine.balances[milkPacketItem.id]!!
        assertEquals(16, bal.sealedQty)
        assertEquals(1, bal.unsealedQty)
        assertEquals(17, bal.totalPackets)
    }

    @Test
    fun test2_packetDailyClosingConsumption_andCarryForward() {
        val engine = KitchenV2Engine()
        engine.seedItemBalance(
            milkPacketItem,
            KitchenBalanceV2(
                skuId = milkPacketItem.id,
                skuName = milkPacketItem.name,
                trackingType = KitchenTrackingType.PACKET,
                sealedQty = 10,
                unsealedQty = 1,
                unitLabel = "ml"
            )
        )
        engine.recordStockIn(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "si-2",
            sealedReceived = 6,
            actorName = "Rahul",
            actorRole = "STAFF",
            timestamp = 1000L
        )

        val closeRes = engine.submitDailyClosing(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "dc-2",
            status = KitchenClosingStatus.FINAL,
            closingSealed = 11,
            hasUnsealed = true,
            actorName = "Rahul",
            actorRole = "STAFF",
            timestamp = 2000L
        )

        assertTrue(closeRes.ok)
        val closing = engine.closingRecords.first { it.skuId == milkPacketItem.id }
        assertEquals(16, closing.availableSealed)
        assertEquals(1, closing.availableUnsealed)
        assertEquals(5.0, closing.consumption, 0.001)
        assertEquals(11, engine.balances[milkPacketItem.id]!!.sealedQty)
        assertEquals(1, engine.balances[milkPacketItem.id]!!.unsealedQty)
    }

    @Test
    fun test3_unsealedPacketLimit_neverExceedsOnePerSku() {
        val engine = KitchenV2Engine()
        engine.seedItemBalance(
            milkPacketItem,
            KitchenBalanceV2(
                skuId = milkPacketItem.id,
                skuName = milkPacketItem.name,
                trackingType = KitchenTrackingType.PACKET,
                sealedQty = 4,
                unsealedQty = 1,
                unitLabel = "ml"
            )
        )

        val invalid = engine.recordStockIn(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "si-bad-unsealed",
            sealedReceived = 1,
            unsealedReceived = 2,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        assertFalse(invalid.ok)

        val capped = engine.recordStockIn(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "si-cap-unsealed",
            sealedReceived = 2,
            unsealedReceived = 1,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        assertTrue(capped.ok)
        assertEquals(1, engine.balances[milkPacketItem.id]!!.unsealedQty)
        assertEquals(6, engine.balances[milkPacketItem.id]!!.sealedQty)
    }

    @Test
    fun test4_weightTrackingStockInAndClosing_inGramsAndKg() {
        val engine = KitchenV2Engine()
        engine.seedItemBalance(
            matchaWeightItem,
            KitchenBalanceV2(
                skuId = matchaWeightItem.id,
                skuName = matchaWeightItem.name,
                trackingType = KitchenTrackingType.WEIGHT,
                weightQty = 300.0,
                unitLabel = "g"
            )
        )

        val si = engine.recordStockIn(
            item = matchaWeightItem,
            businessDate = "2026-11-30",
            idempotencyKey = "si-w-1",
            weightReceived = 0.5,
            inputUnit = "kg",
            actorName = "Asha",
            actorRole = "STAFF",
            timestamp = 1000L
        )
        assertTrue(si.ok)
        assertEquals(800.0, engine.balances[matchaWeightItem.id]!!.weightQty, 0.001)

        val dc = engine.submitDailyClosing(
            item = matchaWeightItem,
            businessDate = "2026-11-30",
            idempotencyKey = "dc-w-1",
            status = KitchenClosingStatus.FINAL,
            closingWeight = 450.0,
            actorName = "Asha",
            actorRole = "STAFF",
            timestamp = 2000L
        )
        assertTrue(dc.ok)
        val closing = engine.closingRecords.first { it.skuId == matchaWeightItem.id }
        assertEquals(350.0, closing.consumption, 0.001)
        assertEquals(450.0, engine.balances[matchaWeightItem.id]!!.weightQty, 0.001)
    }

    @Test
    fun test5_carryForwardWithoutStockIn() {
        val engine = KitchenV2Engine()
        engine.seedItemBalance(
            milkPacketItem,
            KitchenBalanceV2(
                skuId = milkPacketItem.id,
                skuName = milkPacketItem.name,
                trackingType = KitchenTrackingType.PACKET,
                sealedQty = 6,
                unsealedQty = 1,
                unitLabel = "ml"
            )
        )
        assertTrue(
            engine.submitDailyClosing(
                item = milkPacketItem,
                businessDate = "2026-11-29",
                idempotencyKey = "dc-day1",
                status = KitchenClosingStatus.FINAL,
                closingSealed = 5,
                hasUnsealed = true,
                actorName = "Staff",
                actorRole = "STAFF",
                timestamp = 1000L
            ).ok
        )

        val openingDay2 = engine.getOpeningForDate(milkPacketItem, "2026-11-30")
        assertEquals(5, openingDay2.sealedQty)
        assertEquals(1, openingDay2.unsealedQty)
    }

    @Test
    fun test6_validationRules_preventNegativeExceedAndMissingReason() {
        val engine = KitchenV2Engine()
        engine.seedItemBalance(
            milkPacketItem,
            KitchenBalanceV2(
                skuId = milkPacketItem.id,
                skuName = milkPacketItem.name,
                trackingType = KitchenTrackingType.PACKET,
                sealedQty = 5,
                unsealedQty = 0,
                unitLabel = "ml"
            )
        )

        val negStockIn = engine.recordStockIn(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "si-neg",
            sealedReceived = -1,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        assertFalse(negStockIn.ok)

        val exceedClosing = engine.submitDailyClosing(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "dc-exceed",
            status = KitchenClosingStatus.FINAL,
            closingSealed = 6,
            hasUnsealed = false,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        assertFalse(exceedClosing.ok)

        val noReasonCorrection = engine.recordAdminCorrection(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "adj-no-reason",
            sealedQty = 4,
            hasUnsealed = false,
            reason = "   ",
            actorName = "Admin",
            actorRole = "ADMIN"
        )
        assertFalse(noReasonCorrection.ok)
    }

    @Test
    fun test7_duplicatePreventionIdempotency_andDoubleFinalClosingLock() {
        val engine = KitchenV2Engine()
        engine.seedItemBalance(
            milkPacketItem,
            KitchenBalanceV2(
                skuId = milkPacketItem.id,
                skuName = milkPacketItem.name,
                trackingType = KitchenTrackingType.PACKET,
                sealedQty = 10,
                unsealedQty = 0,
                unitLabel = "ml"
            )
        )

        val first = engine.recordStockIn(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "idem-dup-key",
            sealedReceived = 4,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        val retry = engine.recordStockIn(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "idem-dup-key",
            sealedReceived = 4,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        assertTrue(first.ok && !first.duplicate)
        assertTrue(retry.ok && retry.duplicate)
        assertEquals(14, engine.balances[milkPacketItem.id]!!.sealedQty)

        val final1 = engine.submitDailyClosing(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "dc-final-1",
            status = KitchenClosingStatus.FINAL,
            closingSealed = 12,
            hasUnsealed = false,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        val final2RetrySameKey = engine.submitDailyClosing(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "dc-final-1",
            status = KitchenClosingStatus.FINAL,
            closingSealed = 10,
            hasUnsealed = false,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        assertTrue(final1.ok)
        assertTrue(final2RetrySameKey.ok)
        assertTrue(final2RetrySameKey.duplicate)
        assertEquals(12, engine.balances[milkPacketItem.id]!!.sealedQty)

        // Updating closing later the same day with a NEW idempotency key succeeds (never locked out!)
        // and recalculates total consumption against day's true opening + received (14 - 10 = 4)
        val final2Updated = engine.submitDailyClosing(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "dc-final-2",
            status = KitchenClosingStatus.FINAL,
            closingSealed = 10,
            hasUnsealed = false,
            actorName = "Staff",
            actorRole = "STAFF"
        )
        assertTrue(final2Updated.ok)
        assertFalse(final2Updated.duplicate)
        assertEquals(10, engine.balances[milkPacketItem.id]!!.sealedQty)
        val updatedRec = engine.closingRecords.first { it.skuId == milkPacketItem.id && it.businessDate == "2026-11-30" }
        assertEquals(4.0, updatedRec.consumption, 0.001)
    }

    @Test
    fun test8_rolePermissionEnforcement_staffRejectedFromAdminCorrection() {
        val engine = KitchenV2Engine()
        engine.seedItemBalance(
            milkPacketItem,
            KitchenBalanceV2(
                skuId = milkPacketItem.id,
                skuName = milkPacketItem.name,
                trackingType = KitchenTrackingType.PACKET,
                sealedQty = 10,
                unsealedQty = 0,
                unitLabel = "ml"
            )
        )

        val staffTry = engine.recordAdminCorrection(
            item = milkPacketItem,
            businessDate = "2026-11-30",
            idempotencyKey = "adj-staff",
            sealedQty = 20,
            hasUnsealed = false,
            reason = "Unauthorized test",
            actorName = "StaffUser",
            actorRole = "STAFF"
        )
        assertFalse(staffTry.ok)
        assertEquals(403, staffTry.statusCode)
        assertEquals(10, engine.balances[milkPacketItem.id]!!.sealedQty)
    }
}
