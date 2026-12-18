package com.example.ui.screens

import android.content.ClipboardManager
import android.content.Context
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import com.example.data.entity.CafeInventoryLogEntity
import com.example.data.entity.CafeInventorySkuEntity
import com.example.domain.cafeinventory.CafeInventoryCatalog
import com.example.domain.cafeinventory.CafeInventoryMath
import com.example.domain.cafeinventory.CafeLogEntryItem
import com.example.domain.cafeinventory.ClosingDraft
import com.example.domain.cafeinventory.StockInDraft
import com.example.ui.theme.FiltrTheme
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CafeInventoryScreenTest {

    @get:Rule
    val composeTestRule = createComposeRule()

    private fun buildSample41Skus(allSufficient: Boolean = false): List<CafeInventorySkuEntity> {
        val now = 1_700_000_000_000L
        return CafeInventoryCatalog.defaultSkus(nowMs = now).map { sku ->
            when (sku.id) {
                "milk" -> sku.copy(
                    sealed = if (allSufficient) 8 else 2,
                    unsealed = 1.5,
                    usedToday = 3.0
                )
                "condensed_milk" -> sku.copy(
                    sealed = 5,
                    usedToday = 1.0
                )
                "paneer" -> sku.copy(
                    grams = if (allSufficient) 1000 else 300,
                    usedToday = 200.0
                )
                "green_chutney" -> sku.copy(
                    sealed = 2,
                    status = "SUFFICIENT"
                )
                "sugar_pouch" -> sku.copy(
                    status = if (allSufficient) "SUFFICIENT" else "NOT_SUFFICIENT"
                )
                else -> when (sku.type) {
                    "GRAMS" -> sku.copy(grams = 1000)
                    "STATUS" -> sku.copy(status = "SUFFICIENT")
                    else -> sku.copy(sealed = (sku.minThreshold.toInt() + 5).coerceAtLeast(6))
                }
            }
        }
    }

    @Test
    fun `staff stock in displays current stock, stepper and numeric input with live preview, restocked button, and ignores blank rows`() {
        val skus = buildSample41Skus()
        var submittedDrafts: Map<String, StockInDraft>? = null

        composeTestRule.setContent {
            FiltrTheme {
                CafeInventoryScreen(
                    isAdmin = false,
                    skus = skus,
                    logs = emptyList(),
                    onSubmitStockIn = { drafts, onSuccess ->
                        submittedDrafts = drafts
                        onSuccess()
                    },
                    onSubmitClosingStock = { _, _ -> },
                    onUpdateMinThreshold = { _, _ -> }
                )
            }
        }

        // 1. Current stock displays for visible SKUs
        composeTestRule.onNodeWithText("Current: 2 pkts · 1.5 open").assertIsDisplayed()

        // 2. Stepper "+" on Milk (+ Sealed Pkts) shows Live Preview
        composeTestRule.onAllNodesWithText("+")[0].performClick()
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Live Preview: 2 + 1 = 3 sealed · 1.5 open"))
        composeTestRule.onNodeWithText("Live Preview: 2 + 1 = 3 sealed · 1.5 open").assertIsDisplayed()

        // 3. Scroll to Condensed Milk and enter 60 in numeric input
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Current: 5 pkts"))
        composeTestRule.onNodeWithText("Current: 5 pkts").assertIsDisplayed()
        composeTestRule.onAllNodes(hasSetTextAction())[2].performTextInput("60")
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Current: 5 → 5 + 60 = 65"))
        composeTestRule.onNodeWithText("Current: 5 → 5 + 60 = 65").assertIsDisplayed()

        // 4. Scroll to Sugar Pouch (STATUS) and tap Restocked button
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Sugar Pouch"))
        composeTestRule.onNodeWithText("Current: Low / Order").assertIsDisplayed()
        composeTestRule.onAllNodesWithText("Restocked")[1].performClick()
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Will set: Sufficient"))
        composeTestRule.onNodeWithText("Will set: Sufficient").assertIsDisplayed()

        // 5. Submit Stock In and verify only touched rows are in drafts (blank rows ignored)
        composeTestRule.onNodeWithText("Save & Submit Stock In").performClick()

        val result = submittedDrafts
        assertNotNull(result)
        assertEquals(1, result!!["milk"]?.addSealed)
        assertEquals(60, result["condensed_milk"]?.addSealed)
        assertEquals(true, result["sugar_pouch"]?.restocked)
        assertFalse(result.containsKey("whipped_cream"))
        assertFalse(result.containsKey("sweet_corn"))
    }

    @Test
    fun `staff closing stock shows sticky 41-sku progress bar, expected vs used today, amber warning when closing exceeds expected, and 2-state status toggles`() {
        val skus = buildSample41Skus()
        var submittedClosing: Map<String, ClosingDraft>? = null

        composeTestRule.setContent {
            FiltrTheme {
                CafeInventoryScreen(
                    isAdmin = false,
                    skus = skus,
                    logs = emptyList(),
                    onSubmitStockIn = { _, _ -> },
                    onSubmitClosingStock = { drafts, onSuccess ->
                        submittedClosing = drafts
                        onSuccess()
                    },
                    onUpdateMinThreshold = { _, _ -> }
                )
            }
        }

        // Switch to Closing Stock (EOD)
        composeTestRule.onNodeWithText("Closing Stock (EOD)").performClick()

        // Sticky progress bar starts at 0 / 43 checked
        composeTestRule.onNodeWithText("Closing Check Progress").assertIsDisplayed()
        composeTestRule.onNodeWithText("0 / 43 checked").assertIsDisplayed()

        // Milk: Expected 2, decrement Sealed Left -> 1, Used Today: 1, progress 1 / 43
        composeTestRule.onNodeWithText("Expected: 2 · 1.5 open").assertIsDisplayed()
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Used Today: 0 sealed pkts"))
        composeTestRule.onAllNodesWithText("−")[0].performClick()
        composeTestRule.onNodeWithText("1 / 43 checked").assertIsDisplayed()
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Used Today: 1 sealed pkts"))
        composeTestRule.onNodeWithText("Used Today: 1 sealed pkts").assertExists()

        // Condensed Milk: Expected 5, set closing to 6 (> Expected) -> triggers amber warning
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Expected: 5 · Used Today: 0"))
        composeTestRule.onNodeWithText("Expected: 5 · Used Today: 0").assertIsDisplayed()
        composeTestRule.onNode(hasSetTextAction() and hasText("5")).performTextReplacement("6")
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("⚠ Entered (6) > Expected (5) — verify count"))
        composeTestRule.onNodeWithText("⚠ Entered (6) > Expected (5) — verify count").assertIsDisplayed()
        composeTestRule.onNodeWithText("2 / 43 checked").assertIsDisplayed()

        // Scroll to Sandwich Plate (last STATUS SKU) and toggle 2-state status pill to Order
        composeTestRule.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("• Sandwich Plate"))
        composeTestRule.onAllNodesWithText("Order").let { nodes ->
            nodes[nodes.fetchSemanticsNodes().lastIndex].performClick()
        }
        composeTestRule.onNodeWithText("3 / 43 checked").assertIsDisplayed()

        // Submit Closing Stock
        composeTestRule.onNodeWithText("Save & Submit Closing Stock").performClick()

        val result = submittedClosing
        assertNotNull(result)
        assertEquals(43, result!!.size)
        assertEquals(1, result["milk"]?.sealed)
        assertEquals(6, result["condensed_milk"]?.sealed)
        assertEquals("NOT_SUFFICIENT", result["sandwich_plate"]?.status)
    }

    @Test
    fun `admin 5-second glance shows to-order card, copies order list, filters pills, renders 2-row cards, edits threshold, and toggles history accordion`() {
        val skus = buildSample41Skus(allSufficient = false)
        val logs = listOf(
            CafeInventoryLogEntity(
                id = 10L,
                dateKey = "2026-12-10",
                timestamp = 1_700_000_500_000L,
                eventType = "CLOSING",
                actorName = "Aarav",
                entriesJson = CafeInventoryMath.encodeLogEntries(
                    listOf(
                        CafeLogEntryItem("milk", "Milk", "Opening 5 + Stock In 0 − Closing 2 = Used 3 pkts")
                    )
                )
            ),
            CafeInventoryLogEntity(
                id = 9L,
                dateKey = "2026-12-10",
                timestamp = 1_700_000_100_000L,
                eventType = "STOCK_IN",
                actorName = "Riya",
                entriesJson = CafeInventoryMath.encodeLogEntries(
                    listOf(
                        CafeLogEntryItem("condensed_milk", "Condensed Milk", "Added +4 pkts (1 → 5)")
                    )
                )
            )
        )
        var updatedThreshold: Pair<String, Double>? = null

        composeTestRule.setContent {
            FiltrTheme {
                CafeInventoryScreen(
                    isAdmin = true,
                    skus = skus,
                    logs = logs,
                    onSubmitStockIn = { _, _ -> },
                    onSubmitClosingStock = { _, _ -> },
                    onUpdateMinThreshold = { id, newMin ->
                        updatedThreshold = id to newMin
                    },
                    todayDateKey = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(1_700_000_000_000L))
                )
            }
        }

        // 1. TO ORDER card with 3 low SKUs (Milk, Paneer, Sugar Pouch)
        composeTestRule.onNodeWithText("TO ORDER RIGHT NOW (3)").assertIsDisplayed()
        composeTestRule.onNodeWithText("Milk (2 left)").assertIsDisplayed()
        composeTestRule.onNodeWithText("Paneer (300g)").assertIsDisplayed()
        composeTestRule.onNodeWithText("Sugar Pouch (Low)").assertIsDisplayed()

        // 2. Copy Order List copies formatted WhatsApp list to clipboard
        composeTestRule.onNodeWithText("Copy Order List").performClick()
        val context = ApplicationProvider.getApplicationContext<Context>()
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val copied = clipboard.primaryClip?.getItemAt(0)?.text?.toString().orEmpty()
        assertTrue(copied.contains("*FILTR COFFEE — ORDER LIST*"))
        assertTrue(copied.contains("Milk: 2 pkts left (Min 4)"))
        assertTrue(copied.contains("Paneer: 300g left (Min 500g)"))
        assertTrue(copied.contains("Sugar Pouch: Restock needed"))

        // 3. 2-Row Card assertions on Milk
        composeTestRule.onNodeWithText("Milk").assertIsDisplayed()
        composeTestRule.onNodeWithText("2 pkts").assertIsDisplayed()
        composeTestRule.onNodeWithText("Unsealed: 1.5 · Used today: 3").assertIsDisplayed()
        composeTestRule.onNodeWithText("Min 4").assertIsDisplayed()

        // 4. Filter Pills
        composeTestRule.onNodeWithText("All (43)").assertIsDisplayed()
        composeTestRule.onNodeWithText("To Order (3)").performClick()
        composeTestRule.onNodeWithText("Condensed Milk").assertDoesNotExist()
        composeTestRule.onNodeWithText("Milk").assertIsDisplayed()

        composeTestRule.onNodeWithText("Packaging").performClick()
        composeTestRule.onNodeWithText("Fries Plate").assertIsDisplayed()

        composeTestRule.onNodeWithText("All (43)").performClick()

        // 5. Gear icon threshold edit dialog on Milk (first Settings icon)
        composeTestRule.onAllNodesWithContentDescription("Edit Min Threshold")[0].performClick()
        composeTestRule.onNodeWithText("Milk — Min Reorder").assertIsDisplayed()
        composeTestRule.onNodeWithText("+").performClick()
        composeTestRule.onNodeWithText("Save Threshold").performClick()
        assertEquals("milk" to 5.0, updatedThreshold)

        // 6. Daily History / Audit accordion
        composeTestRule.onNodeWithText("Daily History / Audit").performClick()
        composeTestRule.onNodeWithText("By Aarav").assertIsDisplayed()
        // First log (index 0) is expanded by default
        composeTestRule.onNodeWithText("Opening 5 + Stock In 0 − Closing 2 = Used 3 pkts").assertIsDisplayed()
        // Second log (index 1) is collapsed by default; clicking expands it
        composeTestRule.onNodeWithText("Added +4 pkts (1 → 5)").assertDoesNotExist()
        composeTestRule.onNodeWithText("By Riya").performClick()
        composeTestRule.onNodeWithText("Added +4 pkts (1 → 5)").assertIsDisplayed()
    }

    @Test
    fun `staff closing stock with zero checked items does not submit`() {
        val skus = buildSample41Skus()
        var submitInvoked = false

        composeTestRule.setContent {
            FiltrTheme {
                CafeInventoryScreen(
                    isAdmin = false,
                    skus = skus,
                    logs = emptyList(),
                    onSubmitStockIn = { _, _ -> },
                    onSubmitClosingStock = { _, onSuccess ->
                        submitInvoked = true
                        onSuccess()
                    },
                    onUpdateMinThreshold = { _, _ -> }
                )
            }
        }

        composeTestRule.onNodeWithText("Closing Stock (EOD)").performClick()
        composeTestRule.onNodeWithText("0 / 43 checked").assertIsDisplayed()
        composeTestRule.onNodeWithText("Save & Submit Closing Stock").performClick()

        assertFalse(submitInvoked)
    }

    @Test
    fun `admin can add inventory item via dialog with duplicate validation and staff cannot`() {
        val skus = buildSample41Skus()
        var addedName: String? = null
        var addedSection: String? = null
        var addedType: String? = null
        var addedUnit: String? = null
        var addedMin: Double? = null

        composeTestRule.setContent {
            FiltrTheme {
                CafeInventoryScreen(
                    isAdmin = true,
                    skus = skus,
                    logs = emptyList(),
                    onSubmitStockIn = { _, _ -> },
                    onSubmitClosingStock = { _, _ -> },
                    onUpdateMinThreshold = { _, _ -> },
                    onAddSku = { name, section, type, unit, min ->
                        addedName = name
                        addedSection = section
                        addedType = type
                        addedUnit = unit
                        addedMin = min
                    }
                )
            }
        }

        composeTestRule.onNodeWithContentDescription("Add Inventory Item").performClick()
        composeTestRule.onNodeWithText("Add Inventory Item").assertIsDisplayed()

        // Duplicate name shows validation error and does not invoke callback
        composeTestRule.onAllNodes(hasSetTextAction())[0].performTextReplacement("Milk")
        composeTestRule.onNodeWithText("Add Item").performClick()
        composeTestRule.onNodeWithText("Item already exists").assertIsDisplayed()
        assertEquals(null, addedName)

        // Valid new item invokes onAddSku
        composeTestRule.onAllNodes(hasSetTextAction())[0].performTextReplacement("Oat Milk")
        composeTestRule.onNodeWithText("Add Item").performClick()
        assertEquals("Oat Milk", addedName)
        assertEquals("KITCHEN", addedSection)
        assertEquals("SEALED", addedType)
        assertEquals("pkts", addedUnit)
        assertEquals(1.0, addedMin ?: -1.0, 0.001)
    }

    @Test
    fun `staff mode hides add inventory item button`() {
        val skus = buildSample41Skus()

        composeTestRule.setContent {
            FiltrTheme {
                CafeInventoryScreen(
                    isAdmin = false,
                    skus = skus,
                    logs = emptyList(),
                    onSubmitStockIn = { _, _ -> },
                    onSubmitClosingStock = { _, _ -> },
                    onUpdateMinThreshold = { _, _ -> },
                    onAddSku = { _, _, _, _, _ -> }
                )
            }
        }

        assertEquals(0, composeTestRule.onAllNodesWithContentDescription("Add Inventory Item").fetchSemanticsNodes().size)
    }
}
