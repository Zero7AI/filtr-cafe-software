package com.example.domain.cafeinventory

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CafeInventoryDomainTest {

    @Test
    fun catalog_hasExact43UniqueSkus_with36KitchenAnd7Packaging() {
        val skus = CafeInventoryCatalog.defaultSkus(nowMs = 1000L)
        assertEquals(43, skus.size)
        assertEquals(43, skus.map { it.id }.distinct().size)
        assertEquals(36, skus.count { it.section == "KITCHEN" })
        assertEquals(7, skus.count { it.section == "PACKAGING" })

        val byId = skus.associateBy { it.id }
        assertEquals("DUAL_MILK", byId.getValue("milk").type)
        assertEquals(4.0, byId.getValue("milk").minThreshold, 0.001)
        assertEquals("GRAMS", byId.getValue("paneer").type)
        assertEquals(500.0, byId.getValue("paneer").minThreshold, 0.001)
        assertEquals("HYBRID", byId.getValue("green_chutney").type)
        assertEquals("olives_jalapeno", byId.getValue("olives").pairGroup)
        assertEquals("olives_jalapeno", byId.getValue("jalapeno").pairGroup)
        assertEquals("dressings", byId.getValue("thousand_island").pairGroup)
        assertEquals("dressings", byId.getValue("cheese_dip").pairGroup)
        assertEquals("veg_pair", byId.getValue("onion").pairGroup)
        assertEquals("veg_pair", byId.getValue("cucumber").pairGroup)
        assertEquals(3, skus.count { it.pairGroup == "spice_trio" })
        assertEquals("straws", byId.getValue("straw_6mm").pairGroup)
        assertEquals("straws", byId.getValue("straw_8mm").pairGroup)

        val friesPacket = byId.getValue("fries_packet")
        assertEquals("Fries Packet", friesPacket.name)
        assertEquals("KITCHEN", friesPacket.section)
        assertEquals("SEALED", friesPacket.type)
        assertEquals("pkts", friesPacket.unit)
        assertEquals(2.0, friesPacket.minThreshold, 0.001)

        val periPeri = byId.getValue("peri_peri_masala")
        assertEquals("Peri Peri Masala", periPeri.name)
        assertEquals("KITCHEN", periPeri.section)
        assertEquals("SEALED", periPeri.type)
        assertEquals("pkts", periPeri.unit)
        assertEquals(1.0, periPeri.minThreshold, 0.001)
    }

    @Test
    fun isLow_evaluatesAllSkuTypesCorrectly() {
        val skus = CafeInventoryCatalog.defaultSkus(nowMs = 1000L).associateBy { it.id }

        val milkLow = skus.getValue("milk").copy(sealed = 4)
        val milkOk = skus.getValue("milk").copy(sealed = 5)
        assertTrue(CafeInventoryMath.isLow(milkLow))
        assertFalse(CafeInventoryMath.isLow(milkOk))

        val paneerLow = skus.getValue("paneer").copy(grams = 500)
        val paneerOk = skus.getValue("paneer").copy(grams = 501)
        assertTrue(CafeInventoryMath.isLow(paneerLow))
        assertFalse(CafeInventoryMath.isLow(paneerOk))

        val breadLow = skus.getValue("bread").copy(status = "NOT_SUFFICIENT")
        val breadOk = skus.getValue("bread").copy(status = "SUFFICIENT")
        assertTrue(CafeInventoryMath.isLow(breadLow))
        assertFalse(CafeInventoryMath.isLow(breadOk))

        val chutneyLowByStatus = skus.getValue("green_chutney").copy(status = "NOT_SUFFICIENT", sealed = 5)
        val chutneyLowByCount = skus.getValue("green_chutney").copy(status = "SUFFICIENT", sealed = 1)
        val chutneyOk = skus.getValue("green_chutney").copy(status = "SUFFICIENT", sealed = 2)
        assertTrue(CafeInventoryMath.isLow(chutneyLowByStatus))
        assertTrue(CafeInventoryMath.isLow(chutneyLowByCount))
        assertFalse(CafeInventoryMath.isLow(chutneyOk))
    }

    @Test
    fun connectedMath_stockInThenClosing_computesExpectedAndUsedAccurately() {
        val initial = CafeInventoryCatalog.defaultSkus(nowMs = 1000L).map { s ->
            when (s.id) {
                "coffee_packet" -> s.copy(sealed = 6, openingSealed = 6)
                "paneer" -> s.copy(grams = 200, openingGrams = 200)
                "bread" -> s.copy(status = "NOT_SUFFICIENT")
                else -> s
            }
        }

        // Stock In: +60 Coffee Packet, +1000g Paneer, Restocked Bread, blank Milk ignored
        val stockInResult = CafeInventoryMath.applyStockIn(
            skus = initial,
            drafts = mapOf(
                "coffee_packet" to StockInDraft(addSealed = 60),
                "paneer" to StockInDraft(addGrams = 1000),
                "bread" to StockInDraft(restocked = true),
                "milk" to StockInDraft()
            ),
            nowMs = 2000L
        )
        assertEquals(3, stockInResult.logEntries.size)
        val afterSi = stockInResult.updatedSkus.associateBy { it.id }
        assertEquals(66, afterSi.getValue("coffee_packet").sealed)
        assertEquals(1200, afterSi.getValue("paneer").grams)
        assertEquals("SUFFICIENT", afterSi.getValue("bread").status)

        // Closing Stock: Coffee Packet 44 remaining -> Used = 22
        val closingResult = CafeInventoryMath.applyClosingStock(
            skus = stockInResult.updatedSkus,
            drafts = mapOf(
                "coffee_packet" to ClosingDraft(sealed = 44, checked = true),
                "paneer" to ClosingDraft(grams = 850, checked = true)
            ),
            nowMs = 3000L
        )
        val afterClose = closingResult.updatedSkus.associateBy { it.id }
        assertEquals(44, afterClose.getValue("coffee_packet").sealed)
        assertEquals(22.0, afterClose.getValue("coffee_packet").usedToday, 0.001)
        assertEquals(850, afterClose.getValue("paneer").grams)
        assertEquals(350.0, afterClose.getValue("paneer").usedToday, 0.001)
        assertEquals(0, afterClose.getValue("coffee_packet").stockInTodaySealed)
        assertEquals(44, afterClose.getValue("coffee_packet").openingSealed)

        val coffeeLog = closingResult.logEntries.first { it.skuId == "coffee_packet" }
        assertTrue(coffeeLog.detail.contains("Opening 6 + Stock In 60 − Closing 44 = Used 22"))
    }

    @Test
    fun whatsappOrderList_andLogJsonRoundTrip_formatCorrectly() {
        val skus = CafeInventoryCatalog.defaultSkus(nowMs = 1000L).map { s ->
            when (s.id) {
                "milk" -> s.copy(sealed = 3)
                "bread" -> s.copy(status = "NOT_SUFFICIENT")
                else -> s.copy(sealed = 99, grams = 9999, status = "SUFFICIENT")
            }
        }
        val text = CafeInventoryMath.formatWhatsAppOrderList(skus)
        assertTrue(text.startsWith("*FILTR COFFEE — ORDER LIST*"))
        assertTrue(text.contains("• Milk: 3 pkts left (Min 4)"))
        assertTrue(text.contains("• Bread: Restock needed"))

        val entries = listOf(CafeLogEntryItem("milk", "Milk", "Stock In: 3 + 5 = 8 pkts"))
        val decoded = CafeInventoryMath.decodeLogEntries(CafeInventoryMath.encodeLogEntries(entries))
        assertEquals(entries, decoded)
    }

    @Test
    fun multiDayLifecycle_stockInAndClosing_handlesDualMilkHybridAndNegativeClamp() {
        // Fresh defaultSkus must default updatedAt to 0L so fresh installs never clobber cloud
        val freshDefaults = CafeInventoryCatalog.defaultSkus()
        assertTrue(freshDefaults.all { it.updatedAt == 0L })

        val startSkus = freshDefaults.map { s ->
            when (s.id) {
                "milk" -> s.copy(sealed = 5, unsealed = 1.0, openingSealed = 5)
                "green_chutney" -> s.copy(sealed = 1, openingSealed = 1, status = "NOT_SUFFICIENT")
                "paneer" -> s.copy(grams = 400, openingGrams = 400)
                else -> s
            }
        }

        // Day 1 Stock In: Milk +10 sealed +0.5 open; Green Chutney +3 sealed (restocked=false -> clears NOT_SUFFICIENT); Paneer +600g
        val day1Si = CafeInventoryMath.applyStockIn(
            skus = startSkus,
            drafts = mapOf(
                "milk" to StockInDraft(addSealed = 10, addUnsealed = 0.5),
                "green_chutney" to StockInDraft(addSealed = 3, restocked = false),
                "paneer" to StockInDraft(addGrams = 600)
            ),
            nowMs = 10_000L
        )
        val afterDay1Si = day1Si.updatedSkus.associateBy { it.id }
        assertEquals(15, afterDay1Si.getValue("milk").sealed)
        assertEquals(1.5, afterDay1Si.getValue("milk").unsealed, 0.001)
        assertEquals(10, afterDay1Si.getValue("milk").stockInTodaySealed)
        assertEquals(4, afterDay1Si.getValue("green_chutney").sealed)
        assertEquals("SUFFICIENT", afterDay1Si.getValue("green_chutney").status)
        assertFalse(CafeInventoryMath.isLow(afterDay1Si.getValue("green_chutney")))
        assertEquals(1000, afterDay1Si.getValue("paneer").grams)

        // Day 1 Closing: Milk 9 sealed / 0.5 open (used 6); Green Chutney 2 sealed (used 2); Paneer 1200g > 1000g expected -> clamps usedToday to 0.0
        val day1Close = CafeInventoryMath.applyClosingStock(
            skus = day1Si.updatedSkus,
            drafts = mapOf(
                "milk" to ClosingDraft(sealed = 9, unsealed = 0.5, checked = true),
                "green_chutney" to ClosingDraft(sealed = 2, status = "SUFFICIENT", checked = true),
                "paneer" to ClosingDraft(grams = 1200, checked = true)
            ),
            nowMs = 20_000L
        )
        val afterDay1Close = day1Close.updatedSkus.associateBy { it.id }
        assertEquals(9, afterDay1Close.getValue("milk").sealed)
        assertEquals(0.5, afterDay1Close.getValue("milk").unsealed, 0.001)
        assertEquals(6.0, afterDay1Close.getValue("milk").usedToday, 0.001)
        assertEquals(9, afterDay1Close.getValue("milk").openingSealed)
        assertEquals(0, afterDay1Close.getValue("milk").stockInTodaySealed)
        assertEquals(2.0, afterDay1Close.getValue("green_chutney").usedToday, 0.001)
        assertEquals(1200, afterDay1Close.getValue("paneer").grams)
        assertEquals(0.0, afterDay1Close.getValue("paneer").usedToday, 0.001)

        // Day 2 Stock In: Milk +6 sealed; Paneer +300g
        val day2Si = CafeInventoryMath.applyStockIn(
            skus = day1Close.updatedSkus,
            drafts = mapOf(
                "milk" to StockInDraft(addSealed = 6),
                "paneer" to StockInDraft(addGrams = 300)
            ),
            nowMs = 30_000L
        )
        val afterDay2Si = day2Si.updatedSkus.associateBy { it.id }
        assertEquals(15, afterDay2Si.getValue("milk").sealed)
        assertEquals(6, afterDay2Si.getValue("milk").stockInTodaySealed)
        assertEquals(1500, afterDay2Si.getValue("paneer").grams)

        // Day 2 Closing: Milk 11 sealed (used 4); Green Chutney 3 > 2 expected -> clamps usedToday to 0.0; Paneer 900g (used 600g)
        val day2Close = CafeInventoryMath.applyClosingStock(
            skus = day2Si.updatedSkus,
            drafts = mapOf(
                "milk" to ClosingDraft(sealed = 11, unsealed = 1.0, checked = true),
                "green_chutney" to ClosingDraft(sealed = 3, status = "SUFFICIENT", checked = true),
                "paneer" to ClosingDraft(grams = 900, checked = true)
            ),
            nowMs = 40_000L
        )
        val afterDay2Close = day2Close.updatedSkus.associateBy { it.id }
        assertEquals(11, afterDay2Close.getValue("milk").sealed)
        assertEquals(1.0, afterDay2Close.getValue("milk").unsealed, 0.001)
        assertEquals(4.0, afterDay2Close.getValue("milk").usedToday, 0.001)
        assertEquals(0.0, afterDay2Close.getValue("green_chutney").usedToday, 0.001)
        assertEquals(600.0, afterDay2Close.getValue("paneer").usedToday, 0.001)
        val milkDay2Log = day2Close.logEntries.first { it.skuId == "milk" }
        assertTrue(milkDay2Log.detail.contains("Opening 9 + Stock In 6 − Closing 11 = Used 4"))
    }

    @Test
    fun generateSkuId_slugifiesNormalizesAndDeduplicates() {
        val existing = setOf("fries_packet", "oat_milk", "oat_milk_2")
        assertEquals("caramel_sauce", CafeInventoryCatalog.generateSkuId("  Caramel Sauce! ", existing))
        assertEquals("oat_milk_3", CafeInventoryCatalog.generateSkuId("Oat Milk", existing))
        assertEquals("custom_123_item", CafeInventoryCatalog.generateSkuId("123 Item", existing))
        assertEquals("custom_item", CafeInventoryCatalog.generateSkuId("   ", existing))
    }
}
