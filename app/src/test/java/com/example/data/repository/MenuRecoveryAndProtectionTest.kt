package com.example.data.repository

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.example.data.database.FiltrDatabase
import com.example.data.entity.MenuItemEntity
import com.example.data.remote.SupabaseService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MenuRecoveryAndProtectionTest {

    private lateinit var db: FiltrDatabase
    private lateinit var repo: FiltrRepository
    private lateinit var supabase: SupabaseService
    private lateinit var repoScope: CoroutineScope

    private fun createDummySupabase(): SupabaseService {
        val constructor = SupabaseService::class.java.getDeclaredConstructor()
        constructor.isAccessible = true
        return constructor.newInstance()
    }

    @Before
    fun setup() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        db = Room.inMemoryDatabaseBuilder(context, FiltrDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        repoScope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        supabase = createDummySupabase()
        repo = FiltrRepository(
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
    }

    @After
    fun teardown() {
        supabase.clearQuotaStateForTest()
        repoScope.cancel()
        db.close()
    }

    @Test
    fun `ensureMenuInitializedSafely preserves existing production SKUs and custom items`() = runTest {
        db.menuDao().insertAll(
            listOf(
                MenuItemEntity(id = 3779, name = "PEACH ICED TEA", category = "BEVERAGES", price = 89.0, description = ""),
                MenuItemEntity(id = 16, name = "PANNER SANDWICH", category = "SANDWICH", price = 129.0, description = "Paneer"),
                MenuItemEntity(id = 5001, name = "SEASONAL MANGO FRAPPE", category = "FRAPPE", price = 149.0, description = "Special")
            )
        )

        val outcome = repo.ensureMenuInitializedSafely()
        val items = db.menuDao().getAllMenuItemsList()

        assertEquals(FiltrRepository.MenuRecoveryOutcome.PRESERVED_EXISTING, outcome)
        assertEquals(3, items.size)
        assertTrue(items.any { it.id == 3779 && it.name == "PEACH ICED TEA" })
        assertTrue(items.any { it.id == 16 && it.name == "PANNER SANDWICH" })
        assertTrue(items.any { it.id == 5001 && it.name == "SEASONAL MANGO FRAPPE" })
    }

    @Test
    fun `ensureMenuInitializedSafely seeds all 40 production SKUs when DB is empty`() = runTest {
        val outcome = repo.ensureMenuInitializedSafely()
        val items = db.menuDao().getAllMenuItemsList()

        assertEquals(FiltrRepository.MenuRecoveryOutcome.SEEDED_EMPTY, outcome)
        assertEquals(40, items.size)
        val peach = items.firstOrNull { it.id == 3779 }
        val paneer = items.firstOrNull { it.id == 16 }
        assertNotNull(peach)
        assertEquals("PEACH ICED TEA", peach!!.name)
        assertEquals(89.0, peach.price, 0.001)
        assertNotNull(paneer)
        assertEquals("PANNER SANDWICH", paneer!!.name)
        assertEquals(129.0, paneer.price, 0.001)
    }

    @Test
    fun `ensureMenuInitializedSafely recovers all 40 production SKUs after 16-item legacy wipe`() = runTest {
        db.menuDao().insertAll(
            listOf(
                MenuItemEntity(name = "Americano", category = "ICED COFFEE", price = 79.0),
                MenuItemEntity(name = "Vanila Iced Coffee", category = "ICED COFFEE", price = 99.0),
                MenuItemEntity(name = "Hazelnut Iced Coffee", category = "ICED COFFEE", price = 99.0),
                MenuItemEntity(name = "Caramel Iced Coffee", category = "ICED COFFEE", price = 99.0),
                MenuItemEntity(name = "Vietnamese Iced Coffee", category = "ICED COFFEE", price = 99.0),
                MenuItemEntity(name = "OG Vietnamese", category = "ICED COFFEE", price = 109.0),
                MenuItemEntity(name = "Just Frappe", category = "FRAPPE", price = 109.0),
                MenuItemEntity(name = "Vanila Frappe", category = "FRAPPE", price = 129.0),
                MenuItemEntity(name = "Hazelnut Frappe", category = "FRAPPE", price = 129.0),
                MenuItemEntity(name = "Caramel Frappe", category = "FRAPPE", price = 129.0),
                MenuItemEntity(name = "Salted Fries", category = "FRIES", price = 89.0),
                MenuItemEntity(name = "Peri Peri Fries", category = "FRIES", price = 99.0),
                MenuItemEntity(name = "Bombay", category = "SANDWICH", price = 89.0),
                MenuItemEntity(name = "Cheese Corn", category = "SANDWICH", price = 99.0),
                MenuItemEntity(name = "Caramalized Onion", category = "SANDWICH", price = 109.0),
                MenuItemEntity(name = "Paneer Sandwich", category = "SANDWICH", price = 119.0)
            )
        )

        val outcome = repo.ensureMenuInitializedSafely()
        val items = db.menuDao().getAllMenuItemsList()

        assertEquals(FiltrRepository.MenuRecoveryOutcome.RECOVERED_FROM_LEGACY_WIPE, outcome)
        assertEquals(40, items.size)
        assertTrue(items.any { it.name == "PEACH ICED TEA" })
        assertTrue(items.any { it.name == "PANNER SANDWICH" })
        assertTrue(items.any { it.name == "COLD BREW" })
        assertTrue(items.any { it.name == "LEMON ICED TEA" })
        assertTrue(items.any { it.name == "LOADED FRIES" })
        assertTrue(items.any { it.name == "LOTUS BISSCOFF" })
        assertTrue(items.any { it.name == "NUTELLA" })
    }

    @Test
    fun `ensureMenuInitializedSafely does not overwrite small custom menu`() = runTest {
        db.menuDao().insertAll(
            listOf(
                MenuItemEntity(id = 101, name = "Matcha Latte", category = "ICED COFFEE", price = 149.0),
                MenuItemEntity(id = 102, name = "Blueberry Cheesecake", category = "SWEETIES", price = 179.0),
                MenuItemEntity(id = 103, name = "Avocado Toast", category = "SANDWICH", price = 199.0),
                MenuItemEntity(id = 104, name = "Kombucha", category = "BEVERAGES", price = 129.0),
                MenuItemEntity(id = 105, name = "Croissant", category = "SWEETIES", price = 119.0)
            )
        )

        val outcome = repo.ensureMenuInitializedSafely()
        val items = db.menuDao().getAllMenuItemsList()

        assertEquals(FiltrRepository.MenuRecoveryOutcome.PRESERVED_EXISTING, outcome)
        assertEquals(5, items.size)
        assertTrue(items.any { it.name == "Matcha Latte" })
    }

    @Test
    fun `SupabaseService recordHttpOutcome sets quota cooldown on 402 and clears on 200`() {
        val now = 1_000_000L
        assertFalse(supabase.isInQuotaCooldown(now))
        assertNull(supabase.cloudRestrictionReason.value)

        supabase.recordHttpOutcome(
            code = 402,
            body = """{"message":"Service for this project is restricted due to the following violations: exceed_egress_quota."}""",
            nowMs = now
        )

        assertTrue(supabase.isInQuotaCooldown(now + 1000L))
        assertNotNull(supabase.cloudRestrictionReason.value)
        assertTrue(supabase.cloudRestrictionReason.value!!.contains("egress quota exceeded", ignoreCase = true))

        supabase.recordHttpOutcome(code = 200, body = "[]", nowMs = now + 2000L)

        assertFalse(supabase.isInQuotaCooldown(now + 2000L))
        assertNull(supabase.cloudRestrictionReason.value)
    }
}
