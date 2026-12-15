package com.example.data.database

import com.example.data.entity.MenuItemEntity
import java.util.Locale

object FiltrDefaultMenuCatalog {

    val PRODUCTION_ITEMS: List<MenuItemEntity> = listOf(
        MenuItemEntity(id = 1, name = "COLD BREW", category = "ICED COFFEE", price = 99.0, description = "Water + coffee shot + ice"),
        MenuItemEntity(id = 2, name = "VANILLA ICED COFFEE", category = "ICED COFFEE", price = 99.0, description = "Milk + Whipped Cream + Flavour + Coffee"),
        MenuItemEntity(id = 3, name = "HAZELNUT ICED COFFEE", category = "ICED COFFEE", price = 99.0, description = "Milk + Whipped Cream + Flavour + Coffee"),
        MenuItemEntity(id = 4, name = "CARAMEL ICED COFFEE", category = "ICED COFFEE", price = 99.0, description = "Milk + Whipped Cream + Flavour + Coffee + ice"),
        MenuItemEntity(id = 5, name = "VIETNAMESE ICED COFFEE", category = "ICED COFFEE", price = 99.0, description = "Milk + Whipped Cream + Flavour + Coffee"),
        MenuItemEntity(id = 6, name = "OG VIETNAMESE", category = "ICED COFFEE", price = 109.0, description = "90Ml coffee shot + 33Gr condensed milk."),
        MenuItemEntity(id = 7, name = "COLD COFFEE", category = "FRAPPE", price = 109.0, description = "Ice Cream + Coffee + Flavour"),
        MenuItemEntity(id = 8, name = "VANILLA FRAPPE", category = "FRAPPE", price = 129.0, description = "Ice Cream + Coffee + Flavour"),
        MenuItemEntity(id = 9, name = "HAZELNUT FRAPPE", category = "FRAPPE", price = 129.0, description = "Ice Cream + Coffee + Flavour"),
        MenuItemEntity(id = 10, name = "CARAMEL FRAPPE", category = "FRAPPE", price = 129.0, description = ""),
        MenuItemEntity(id = 11, name = "SALTED FRIES", category = "FRIES", price = 99.0, description = "Potato + Deep Fry"),
        MenuItemEntity(id = 12, name = "PERI PERI FRIES", category = "FRIES", price = 109.0, description = "Potato + Deep Fry"),
        MenuItemEntity(id = 13, name = "BOMBAY", category = "SANDWICH", price = 99.0, description = "Fried Meshed Aaloo + Cheese (Extra Cheese Slice \u20B915)"),
        MenuItemEntity(id = 14, name = "CHEESE CORN", category = "SANDWICH", price = 119.0, description = "Sweet Corn + Cheese (Extra Cheese Slice \u20B915)"),
        MenuItemEntity(id = 15, name = "CARAMELIZED ONION", category = "SANDWICH", price = 129.0, description = "Caramel Onion + Cheese (Extra Cheese Slice \u20B915)"),
        MenuItemEntity(id = 16, name = "PANNER SANDWICH", category = "SANDWICH", price = 129.0, description = "Paneer + Olive + Onion + Cucumber (Extra Cheese Slice \u20B915)"),
        MenuItemEntity(id = 119, name = "ICED CHOCOLATE COFFEE", category = "ICED COFFEE", price = 109.0, description = ""),
        MenuItemEntity(id = 152, name = "Water Bottle (500ml)", category = "BEVERAGES", price = 10.0, description = "500ml Packaged Drinking Water"),
        MenuItemEntity(id = 2418, name = "CLASSIC Hot", category = "HOT COFFEE", price = 89.0, description = ""),
        MenuItemEntity(id = 2586, name = "CRANBERRY COLD BREW", category = "ICED COFFEE", price = 120.0, description = ""),
        MenuItemEntity(id = 2635, name = "LEMON ICED TEA", category = "BEVERAGES", price = 89.0, description = ""),
        MenuItemEntity(id = 2636, name = "VANILLA HOTTIE", category = "HOT COFFEE", price = 99.0, description = ""),
        MenuItemEntity(id = 3141, name = "LOADED FRIES", category = "FRIES", price = 159.0, description = ""),
        MenuItemEntity(id = 3571, name = "HONEY CINNAMON", category = "ICED COFFEE", price = 109.0, description = ""),
        MenuItemEntity(id = 3779, name = "PEACH ICED TEA", category = "BEVERAGES", price = 89.0, description = ""),
        MenuItemEntity(id = 3828, name = "HAZELNUT HOTTIE", category = "HOT COFFEE", price = 99.0, description = ""),
        MenuItemEntity(id = 3829, name = "CARAMEL HOTTIE", category = "HOT COFFEE", price = 99.0, description = ""),
        MenuItemEntity(id = 3830, name = "VIETNAMESE MILK BASED Hot", category = "HOT COFFEE", price = 99.0, description = ""),
        MenuItemEntity(id = 3831, name = "OG VIETNAMESE WITHOUT MILK hot", category = "HOT COFFEE", price = 109.0, description = ""),
        MenuItemEntity(id = 3832, name = "HONEY CINNAMON HOTTIE hot", category = "HOT COFFEE", price = 109.0, description = ""),
        MenuItemEntity(id = 3833, name = "MOCHA", category = "SWEETIES", price = 109.0, description = "25GR CHOCOLATE SYRUP, 30ML COFFEE, MILK, COCOA HALF SPOON MIX, HEAT, MIX AGAIN"),
        MenuItemEntity(id = 3834, name = "BLACK COFFEE hot", category = "HOT COFFEE", price = 89.0, description = ""),
        MenuItemEntity(id = 3835, name = "CLASSIC ICED COFFEE", category = "ICED COFFEE", price = 89.0, description = ""),
        MenuItemEntity(id = 3948, name = "LOTUS BISSCOFF", category = "SWEETIES", price = 129.0, description = "25GR BISSCOFF SPREAD, 30ML COFFEE, MILK HALF HEAT STIR UNTIL MIX ND THICK , HALF BISCUIT CRUSHED REMAINING MILK HEAT MIX SERVE WITH REMAINING HALF CRUSHED BISCUIT"),
        MenuItemEntity(id = 3949, name = "NUTELLA", category = "SWEETIES", price = 119.0, description = "25GR NUTELLA SPREAD, 30ML COFFEE, HALF T SPOON COCOA MILK HALF FROATH HEAT, ADD REMAIN MILK STIR HEAT SERVE."),
        MenuItemEntity(id = 4542, name = "PEANUT HONEY BANANA TOAST", category = "SANDWICH", price = 99.0, description = ""),
        MenuItemEntity(id = 4704, name = "Tiramishu hot", category = "HOT COFFEE", price = 99.0, description = ""),
        MenuItemEntity(id = 4705, name = "Extra 30ml", category = "ICED COFFEE", price = 20.0, description = ""),
        MenuItemEntity(id = 4706, name = "extra shot 60ml", category = "ICED COFFEE", price = 40.0, description = ""),
        MenuItemEntity(id = 4717, name = "CoConut Iced Coffee", category = "ICED COFFEE", price = 99.0, description = "")
    )

    private val LEGACY_WIPE_SIGNATURES = setOf(
        "americano",
        "vanila iced coffee",
        "just frappe",
        "vanila frappe",
        "caramalized onion",
        "paneer sandwich"
    )

    private val LEGACY_16_ALL_NAMES = setOf(
        "americano",
        "vanila iced coffee",
        "hazelnut iced coffee",
        "caramel iced coffee",
        "vietnamese iced coffee",
        "og vietnamese",
        "just frappe",
        "vanila frappe",
        "hazelnut frappe",
        "caramel frappe",
        "salted fries",
        "peri peri fries",
        "bombay",
        "cheese corn",
        "caramalized onion",
        "paneer sandwich"
    )

    fun isCorruptedLegacyDefaultMenu(items: List<MenuItemEntity>): Boolean {
        if (items.isEmpty() || items.size > 16) return false
        val normalizedNames = items.map { it.name.trim().lowercase(Locale.US) }
        val allInLegacy16 = normalizedNames.all { it in LEGACY_16_ALL_NAMES }
        if (!allInLegacy16) return false
        val signatureHits = normalizedNames.count { it in LEGACY_WIPE_SIGNATURES }
        return signatureHits >= 2
    }

    fun hasLegacyPreFiltrItems(items: List<MenuItemEntity>): Boolean =
        items.any {
            it.name.contains("South Indian", ignoreCase = true) ||
                it.name.contains("Masala Chai", ignoreCase = true)
        }
}
