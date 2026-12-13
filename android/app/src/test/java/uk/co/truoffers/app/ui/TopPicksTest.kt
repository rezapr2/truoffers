package uk.co.truoffers.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.RedemptionType
import uk.co.truoffers.app.data.SearchPreferences
import uk.co.truoffers.app.data.SortOption
import uk.co.truoffers.app.ui.screens.offers.HomeViewModel
import java.time.Instant

class TopPicksTest {
    private val now = Instant.parse("2026-12-14T13:00:00Z")

    private fun offer(id: String, type: String = "percent", value: Double = 10.0, promoted: Boolean = false, endsAt: Instant? = null, featured: Boolean = false) = Offer(
        id = id, title = "Offer $id", description = null, discountType = type, value = value, displayLabel = "$value", promotionalPrice = null,
        minOrder = 0.0, redemptionType = RedemptionType.DIRECT_LINK, code = null, redemptionUrl = null, terms = null, excludedItems = emptyList(),
        imageUrl = null, collection = true, delivery = true, newCustomersOnly = false, freeItem = null, startsAt = null, endsAt = endsAt,
        eligibleWeekdays = emptyList(), dailyStartTime = null, dailyEndTime = null, maxRedemptions = 0, redemptionCount = 0, createdAt = null,
        promoted = promoted, featured = featured, slug = null, takeawayId = null, takeaway = null, checkingAvailability = false,
    )

    @Test fun `promoted first, then the three most generous, then ending today`() {
        val offers = listOf(
            offer("a", value = 5.0),
            offer("b", value = 40.0),
            offer("c", promoted = true),
            offer("d", type = "bogof"),
            offer("e", value = 30.0),
            offer("f", value = 25.0),
            offer("g", value = 1.0, endsAt = Instant.parse("2026-12-14T22:00:00Z")),
            offer("h", value = 2.0),
        )
        val picks = HomeViewModel.topPicks(offers, SearchPreferences(), now)
        assertEquals(listOf("c", "d", "b", "e", "g"), picks.map { it.id })
    }

    @Test fun `featured offers come right after the paid ones`() {
        val offers = listOf(
            offer("a", value = 5.0, featured = true),
            offer("b", value = 40.0),
            offer("c", promoted = true),
            offer("d", type = "bogof"),
            offer("e", value = 30.0),
            offer("f", value = 25.0),
            offer("g", value = 1.0),
            offer("h", value = 2.0),
        )
        assertEquals(listOf("c", "a", "d", "b", "e"), HomeViewModel.topPicks(offers, SearchPreferences(), now).map { it.id })
    }

    @Test fun `none for short lists or another sort`() {
        val few = (1..7).map { offer("$it") }
        assertTrue(HomeViewModel.topPicks(few, SearchPreferences(), now).isEmpty())
        val many = (1..12).map { offer("$it") }
        assertTrue(HomeViewModel.topPicks(many, SearchPreferences(sort = SortOption.NEAREST), now).isEmpty())
        assertEquals(5, HomeViewModel.topPicks(many, SearchPreferences(), now).size)
    }

    @Test fun `search matches every word across the title, deal and description`() {
        val pizza = offer("p").copy(title = "Any large pizza", displayLabel = "20% off", description = "Tonight only")
        assertTrue(HomeViewModel.matches(pizza, ""))
        assertTrue(HomeViewModel.matches(pizza, "  "))
        assertTrue(HomeViewModel.matches(pizza, "PIZZA"))
        assertTrue(HomeViewModel.matches(pizza, "large 20%"))
        assertTrue(HomeViewModel.matches(pizza, "tonight, pizza"))
        assertTrue(!HomeViewModel.matches(pizza, "pizza burger"))
        assertTrue(!HomeViewModel.matches(pizza, "kebab"))
    }

    @Test fun `the banner uses the top picks, else the three most generous`() {
        val offers = listOf(offer("a", value = 5.0), offer("b", value = 40.0), offer("c", value = 25.0), offer("d", value = 30.0))
        assertEquals(listOf("b", "d", "c"), HomeViewModel.featured(offers, emptyList()).map { it.id })
        assertEquals(listOf("a"), HomeViewModel.featured(offers, listOf(offers[0])).map { it.id })
        assertTrue(HomeViewModel.featured(emptyList(), emptyList()).isEmpty())
        val withFeatured = offers + offer("e", value = 1.0, featured = true)
        assertEquals(listOf("e", "b", "d"), HomeViewModel.featured(withFeatured, emptyList()).map { it.id })
    }
}
