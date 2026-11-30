package com.example.domain.inventory

import com.example.data.entity.InventoryItemEntity
import com.example.data.entity.InventoryOrderEntity
import com.example.data.entity.InventoryOrderItemEntity
import com.example.data.entity.InventoryOrderWithItems
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RawMaterialPriceTrackerTest {

    private val milk = InventoryItemEntity(
        id = 1,
        name = "Full Cream Milk",
        category = "Dairy",
        unit = "L",
        standardQuantity = 1.0,
        defaultPrice = 65.0,
        currentStock = 10.0
    )

    private val beans = InventoryItemEntity(
        id = 2,
        name = "Espresso Coffee Beans",
        category = "Coffee",
        unit = "kg",
        standardQuantity = 1.0,
        defaultPrice = 1200.0,
        currentStock = 4.0
    )

    @Test
    fun `resolvePackUnitPrice handles sub-unit conversion cleanly`() {
        // 500 g of 1kg coffee beans bought for 700 -> pack rate is 1400/kg
        val halfKgLine = InventoryOrderItemEntity(
            orderId = "INV-1",
            itemName = "Espresso Coffee Beans",
            quantity = 500.0,
            unit = "g",
            unitPrice = 1.4,
            subtotal = 700.0
        )
        assertEquals(1400.0, RawMaterialPriceTracker.resolvePackUnitPrice(halfKgLine, beans), 0.01)
    }

    @Test
    fun `buildIngredientPricingSummaries detects latest vs previous price hike and exports utf8 excel csv`() {
        val bill1 = InventoryOrderWithItems(
            order = InventoryOrderEntity(
                orderId = "INV-20261120-001",
                timestamp = 1_000L,
                supplierName = "Metro Dairy",
                totalAmount = 650.0,
                syncStatus = "SYNCED"
            ),
            items = listOf(
                InventoryOrderItemEntity(
                    id = 1,
                    orderId = "INV-20261120-001",
                    itemName = "Full Cream Milk",
                    quantity = 10.0,
                    unit = "L",
                    unitPrice = 65.0,
                    subtotal = 650.0
                ),
                InventoryOrderItemEntity(
                    id = 2,
                    orderId = "INV-20261120-001",
                    itemName = "Espresso Coffee Beans",
                    quantity = 2.0,
                    unit = "kg",
                    unitPrice = 1200.0,
                    subtotal = 2400.0
                )
            )
        )

        val bill2 = InventoryOrderWithItems(
            order = InventoryOrderEntity(
                orderId = "INV-20261126-002",
                timestamp = 2_000L,
                supplierName = "Blinkit Wholesale",
                totalAmount = 720.0,
                syncStatus = "SYNCED"
            ),
            items = listOf(
                InventoryOrderItemEntity(
                    id = 3,
                    orderId = "INV-20261126-002",
                    itemName = "Full Cream Milk",
                    quantity = 10.0,
                    unit = "L",
                    unitPrice = 72.0,
                    subtotal = 720.0
                ),
                InventoryOrderItemEntity(
                    id = 4,
                    orderId = "INV-20261126-002",
                    itemName = "Espresso Coffee Beans",
                    quantity = 500.0,
                    unit = "g",
                    unitPrice = 1.1,
                    subtotal = 550.0 // ₹1100/kg drop vs ₹1200
                )
            )
        )

        val summaries = RawMaterialPriceTracker.buildIngredientPricingSummaries(
            inventoryItems = listOf(milk, beans),
            inventoryOrders = listOf(bill2, bill1) // unsorted input checks chronological ordering
        )

        // Price increase (Milk) comes first, then drop (Beans)
        assertEquals(2, summaries.size)
        val milkSummary = summaries[0]
        assertEquals("Full Cream Milk", milkSummary.itemName)
        assertEquals(PriceTrend.INCREASED, milkSummary.trend)
        assertEquals(72.0, milkSummary.latestRate, 0.01)
        assertEquals(65.0, milkSummary.previousRate!!, 0.01)
        assertEquals(7.0, milkSummary.priceDelta, 0.01)
        assertEquals("Blinkit Wholesale", milkSummary.lastSupplier)

        val beansSummary = summaries[1]
        assertEquals("Espresso Coffee Beans", beansSummary.itemName)
        assertEquals(PriceTrend.DECREASED, beansSummary.trend)
        assertEquals(1100.0, beansSummary.latestRate, 0.01)
        assertEquals(1200.0, beansSummary.previousRate!!, 0.01)

        val csv = RawMaterialPriceTracker.buildIngredientPricingCsv(summaries, listOf(bill1, bill2))
        assertTrue(csv.startsWith("\uFEFF"))
        assertTrue(csv.contains("SKU Name"))
        assertTrue(csv.contains("Unit / Weight"))
        assertTrue(csv.contains("Latest Price (INR)"))
        assertTrue(csv.contains("Price Change vs First (%)"))
        assertTrue(csv.contains("Full Cream Milk"))
        assertTrue(csv.contains("Bill 1"))
        assertTrue(csv.contains("Bill 2"))
    }

    @Test
    fun `resolvePackUnitPrice prevents false pack multiplication spikes and flags gt3x CHECK UNIT`() {
        val periPeri = InventoryItemEntity(
            id = 10,
            name = "Peri Peri Seasoning",
            category = "Spices",
            unit = "g",
            standardQuantity = 250.0,
            defaultPrice = 135.0
        )
        val water = InventoryItemEntity(
            id = 11,
            name = "Water Bottle (500ml)",
            category = "Beverages",
            unit = "pcs",
            standardQuantity = 24.0,
            defaultPrice = 130.0
        )
        // Billed as 1 pcs for ₹140 -> stays ₹140 (NOT ₹35,000!)
        val periLine = InventoryOrderItemEntity(orderId = "INV-P1", itemName = "Peri Peri", quantity = 1.0, unit = "pcs", unitPrice = 140.0, subtotal = 140.0)
        assertEquals(140.0, RawMaterialPriceTracker.resolvePackUnitPrice(periLine, periPeri), 0.01)

        // Billed as 1 pcs (one 24-pack) for ₹130 -> stays ₹130 (NOT ₹3,120!)
        val waterLine = InventoryOrderItemEntity(orderId = "INV-W1", itemName = "Water", quantity = 1.0, unit = "pcs", unitPrice = 130.0, subtotal = 130.0)
        assertEquals(130.0, RawMaterialPriceTracker.resolvePackUnitPrice(waterLine, water), 0.01)

        // Build compact Bill 1..N matrix + CHECK UNIT (>3x jump) + 2-sheet .xlsx export
        val b1 = InventoryOrderWithItems(
            order = InventoryOrderEntity("INV-P1", 1_761_600_000_000L, "Metro", 135.0, "", "SYNCED"),
            items = listOf(InventoryOrderItemEntity(1, "INV-P1", "Peri Peri", 1.0, "pcs", 135.0, 135.0))
        )
        val b2 = InventoryOrderWithItems(
            order = InventoryOrderEntity("INV-P2", 1_762_000_000_000L, "Metro", 500.0, "", "SYNCED"),
            items = listOf(InventoryOrderItemEntity(2, "INV-P2", "Peri Peri", 1.0, "g", 500.0, 500.0)) // 500 INR/g -> 125000 INR -> CHECK UNIT!
        )
        val b3 = InventoryOrderWithItems(
            order = InventoryOrderEntity("INV-P3", 1_763_000_000_000L, "Metro", 150.0, "", "SYNCED"),
            items = listOf(InventoryOrderItemEntity(3, "INV-P3", "Peri Peri", 1.0, "pcs", 150.0, 150.0))
        )

        val skuMatrix = RawMaterialPriceTracker.buildSkuPriceHistoryMatrix(
            inventoryItems = listOf(periPeri, water),
            inventoryOrders = listOf(b3, b1, b2) // out-of-order input tests chronological sort
        )
        assertEquals(1, skuMatrix.rows.size)
        val row = skuMatrix.rows.first()
        assertEquals("Peri Peri Seasoning", row.skuName)
        assertEquals("per 250g pack", row.unitWeightLabel)
        assertEquals(150.0, row.latestPrice, 0.01) // spike excluded from latestPrice!
        assertTrue(row.hasUnitAnomaly)
        assertTrue(row.bills[1].isUnitAnomaly)
        assertTrue(row.bills[1].formatCell(false) == "CHECK UNIT")

        val ledger = RawMaterialPriceTracker.buildBillLedger(listOf(periPeri, water), listOf(b1, b2, b3))
        val xlsxBytes = XlsxWorkbookBuilder.buildSkuPriceHistoryXlsx(skuMatrix, ledger, includeDateInCells = true)
        assertTrue(xlsxBytes.size > 500)
        // Verify ZIP magic bytes 'P','K'
        assertEquals('P'.code.toByte(), xlsxBytes[0])
        assertEquals('K'.code.toByte(), xlsxBytes[1])
    }

    @Test
    fun `inventoryUsageCalculator computes exact recipe usage scaled to kg and L`() {
        val milkItem = milk
        val beansItem = beans
        val recipes = listOf(
            com.example.data.entity.InventoryUsageEntity(id = 1, menuItemId = 10, menuItemName = "Iced Latte", inventoryItemId = milkItem.id, inventoryItemName = milkItem.name, quantityUsed = 200.0, unit = "ml"),
            com.example.data.entity.InventoryUsageEntity(id = 2, menuItemId = 10, menuItemName = "Iced Latte", inventoryItemId = beansItem.id, inventoryItemName = beansItem.name, quantityUsed = 18.0, unit = "g")
        )
        val order = com.example.data.entity.OrderWithItems(
            order = com.example.data.entity.OrderEntity(orderId = "FLT-1", customerName = "Walk-in", contactNumber = "", totalAmount = 1500.0, timestamp = 1_764_000_000_000L),
            items = listOf(com.example.data.entity.OrderItemEntity(id = 1, orderId = "FLT-1", menuItemId = 10, itemName = "Iced Latte", itemPrice = 150.0, quantity = 10, subtotal = 1500.0))
        )
        val report = InventoryUsageCalculator.computeIngredientUsage(listOf(order), listOf(milkItem, beansItem), recipes)
        assertEquals(1, report.ordersCount)
        assertEquals(2, report.items.size)
        val beansRow = report.items.first { it.inventoryItemId == beansItem.id }
        val milkRow = report.items.first { it.inventoryItemId == milkItem.id }
        assertEquals("180 g", beansRow.exactUsageLabel)
        assertEquals("2 L", milkRow.exactUsageLabel)
    }

    @Test
    fun `evaluateInventoryAlerts flags low stock suggested order and builds date column matrix`() {
        val lowMilk = milk.copy(currentStock = 0.0, defaultPrice = 75.0)
        val day1Ms = 1_763_600_000_000L // fixed Nov date 1
        val day2Ms = 1_764_118_400_000L // fixed Nov date 2 (different day)
        val b1 = InventoryOrderWithItems(
            order = InventoryOrderEntity("INV-A1", day1Ms, "Metro", 650.0, "", "SYNCED"),
            items = listOf(InventoryOrderItemEntity(1, "INV-A1", "Full Cream Milk", 10.0, "L", 65.0, 650.0))
        )
        val b2 = InventoryOrderWithItems(
            order = InventoryOrderEntity("INV-A2", day2Ms, "Blinkit", 750.0, "", "SYNCED"),
            items = listOf(InventoryOrderItemEntity(2, "INV-A2", "Full Cream Milk", 10.0, "L", 75.0, 750.0))
        )

        val alerts = RawMaterialPriceTracker.evaluateInventoryAlerts(
            inventoryItems = listOf(lowMilk),
            inventoryOrders = listOf(b1, b2),
            usages = emptyList(),
            priceAlertThresholdPct = 5.0
        )
        assertEquals(1, alerts.size)
        val alert = alerts.first()
        assertEquals(StockAlertLevel.OUT_OF_STOCK, alert.stockAlertLevel)
        assertEquals(5, alert.suggestedOrderPacks)
        assertEquals(PriceAlertLevel.HIGH_HIKE, alert.priceAlertLevel)
        assertTrue(alert.priceAlertLabel.contains("HIGH HIKE"))

        // With higher threshold (20%), ~15.4% hike downgrades to MINOR_UP
        val relaxedAlerts = RawMaterialPriceTracker.evaluateInventoryAlerts(
            inventoryItems = listOf(lowMilk),
            inventoryOrders = listOf(b1, b2),
            usages = emptyList(),
            priceAlertThresholdPct = 20.0
        )
        assertEquals(PriceAlertLevel.MINOR_UP, relaxedAlerts.first().priceAlertLevel)

        val matrix = RawMaterialPriceTracker.buildIngredientPriceMatrix(
            inventoryItems = listOf(lowMilk),
            inventoryOrders = listOf(b1, b2),
            usages = emptyList(),
            priceAlertThresholdPct = 5.0
        )
        assertEquals(2, matrix.dates.size)
        assertEquals(1, matrix.rows.size)
        val row = matrix.rows.first()
        assertEquals(65.0, row.ratesByDate[matrix.dates[0]]!!, 0.01)
        assertEquals(75.0, row.ratesByDate[matrix.dates[1]]!!, 0.01)
    }

    @Test
    fun `buildSkuPriceHistoryMatrix and buildBillLedger exclude internal Kitchen Stock IN and normalize 350g Blinkit Honey`() {
        val honeyMaster = InventoryItemEntity(
            id = 55,
            name = "Honey",
            category = "Syrups & Sauces",
            unit = "g",
            standardQuantity = 500.0,
            defaultPrice = 150.0,
            currentStock = 1.0
        )
        val blinkitBill = InventoryOrderWithItems(
            order = InventoryOrderEntity(
                orderId = "INV-20261130-001",
                timestamp = 1_764_490_000_000L,
                supplierName = "Blinkit",
                totalAmount = 297.0,
                syncStatus = "SYNCED"
            ),
            items = listOf(
                InventoryOrderItemEntity(
                    id = 10,
                    orderId = "INV-20261130-001",
                    itemName = "Saffola Sundarbans Forest Honey Active",
                    quantity = 3.0,
                    unit = "350g",
                    unitPrice = 99.0,
                    subtotal = 297.0
                )
            )
        )
        val internalStockIn = InventoryOrderWithItems(
            order = InventoryOrderEntity(
                orderId = "INV-20261130-002",
                timestamp = 1_764_491_000_000L,
                supplierName = "Kitchen Stock IN",
                totalAmount = 0.0,
                syncStatus = "SYNCED"
            ),
            items = listOf(
                InventoryOrderItemEntity(
                    id = 11,
                    orderId = "INV-20261130-002",
                    itemName = "French Fries (Frozen 9mm)",
                    quantity = 25.0,
                    unit = "packets",
                    unitPrice = 0.0,
                    subtotal = 0.0
                )
            )
        )

        val orders = listOf(blinkitBill, internalStockIn)
        val matrix = RawMaterialPriceTracker.buildSkuPriceHistoryMatrix(listOf(honeyMaster), orders)
        val ledger = RawMaterialPriceTracker.buildBillLedger(listOf(honeyMaster), orders)

        assertEquals(1, ledger.size)
        assertEquals("INV-20261130-001", ledger.first().orderId)
        assertEquals("Honey", ledger.first().matchedSkuName)

        assertEquals(1, matrix.rows.size)
        assertEquals("Honey", matrix.rows.first().skuName)
        // 99 per 350g pack scaled to 500g master pack = 141.43
        assertEquals(141.43, matrix.rows.first().latestPrice, 0.05)
    }
}
