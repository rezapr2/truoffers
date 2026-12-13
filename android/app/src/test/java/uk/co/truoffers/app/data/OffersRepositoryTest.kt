package uk.co.truoffers.app.data

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import uk.co.truoffers.app.data.remote.BusinessDto
import uk.co.truoffers.app.data.remote.OfferDto
import uk.co.truoffers.app.data.remote.SearchResultDto
import uk.co.truoffers.app.data.repository.OffersRepository

class OffersRepositoryTest {
    private val takeaway = BusinessDto(id = "b1", name = "Smash Bros", slug = "smash-bros")
    private fun offer(distance: Double?) = OfferDto(id = "o1", title = "Combo", business = takeaway.copy(distanceMiles = distance))

    private val api = object : FakeApi() {
        override suspend fun searchOffers(lat: Double?, lng: Double?, postcode: String?, category: String?, radiusKm: Double?, delivery: Boolean?, collection: Boolean?, verifiedOnly: Boolean?, sort: String?, limit: Int?) =
            SearchResultDto(offers = listOf(offer(0.3)))
        // "More offers nearby" measures from another takeaway
        override suspend fun nearbyOffers(id: String, limit: Int) = listOf(offer(2.1))
        // The offer page sends no distance at all
        override suspend fun offer(id: String) = OfferDto(id = "o1", title = "Combo", businessId = null, business = takeaway)
    }

    @Test fun `the visitor's distance survives nearby lists and offer pages`() = runTest {
        val repo = OffersRepository(api, backgroundScope)
        repo.search(UserLocation("Leeds LS1", "LS1", 53.8, -1.55), SearchPreferences(), null)
        assertEquals(0.3, repo.cached("o1")?.takeaway?.distanceMiles!!, 0.0)

        // Nearby cards don't show another takeaway's distance as the visitor's, and don't overwrite it
        assertNull(repo.nearby("x").single().takeaway?.distanceMiles)
        assertEquals(0.3, repo.cached("o1")?.takeaway?.distanceMiles!!, 0.0)

        // The offer page keeps the list's distance
        assertEquals(0.3, repo.offer("o1").takeaway?.distanceMiles!!, 0.0)
    }
}
