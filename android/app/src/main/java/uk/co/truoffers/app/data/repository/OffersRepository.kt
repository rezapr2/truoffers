package uk.co.truoffers.app.data.repository

import uk.co.truoffers.app.core.bestEffort
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import uk.co.truoffers.app.data.Cuisine
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.SearchPreferences
import uk.co.truoffers.app.data.Takeaway
import uk.co.truoffers.app.data.UserLocation
import uk.co.truoffers.app.data.remote.RedeemBody
import uk.co.truoffers.app.data.remote.TruOffersApi
import uk.co.truoffers.app.data.remote.apiCall
import uk.co.truoffers.app.data.toCuisine
import uk.co.truoffers.app.data.toOffer
import uk.co.truoffers.app.data.toTakeaway
import java.util.UUID

data class SearchResult(val offers: List<Offer>, val area: String?, val takeawayCount: Int)

data class TakeawayPage(val takeaway: Takeaway, val offers: List<Offer>, val checkingCount: Int)

/** Offers, takeaways and cuisines from the public API. */
class OffersRepository(private val api: TruOffersApi, private val scope: CoroutineScope) {
    private val cuisineCache = mutableMapOf<String, Pair<Long, List<Cuisine>>>()

    // Offers recently shown in a list, so their page can appear at once while it refreshes (bounded, newest kept)
    private val seen = object : LinkedHashMap<String, Offer>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Offer>?) = size > 300
    }

    /** Keeps a distance the list already knew when the newer copy has none (offer pages don't send one). */
    fun remember(offers: List<Offer>) = synchronized(seen) {
        offers.forEach { offer ->
            val known = seen[offer.id]?.takeaway?.distanceMiles
            val takeaway = offer.takeaway
            seen[offer.id] = if (takeaway != null && takeaway.distanceMiles == null && known != null) {
                offer.copy(takeaway = takeaway.copy(distanceMiles = known))
            } else {
                offer
            }
        }
    }

    fun cached(id: String): Offer? = synchronized(seen) { seen[id] }
    private val cuisineLock = Mutex()

    /**
     * Live offers around [location]. The district goes with the position so the area's "Top of search" promotions apply,
     * as on the website. [cuisine] is one cuisine's slug (the server filters by one at a time).
     */
    suspend fun search(location: UserLocation, prefs: SearchPreferences, cuisine: String?, limit: Int = 80): SearchResult = apiCall {
        val result = api.searchOffers(
            lat = location.lat,
            lng = location.lng,
            postcode = location.area,
            category = cuisine,
            radiusKm = prefs.radiusMiles * MILES_TO_KM,
            delivery = prefs.delivery.takeIf { it },
            collection = prefs.collection.takeIf { it },
            verifiedOnly = prefs.verifiedOnly.takeIf { it },
            sort = prefs.sort.apiValue,
            limit = limit,
        )
        val offers = result.offers.map { it.toOffer() }
        remember(offers)
        SearchResult(offers = offers, area = result.searchedArea, takeawayCount = result.businesses.size)
    }

    /** The offer's page data. The list's distance is kept when the page's own data has none. */
    suspend fun offer(id: String): Offer = apiCall {
        val fresh = api.offer(id).toOffer()
        val distance = cached(id)?.takeaway?.distanceMiles
        val merged = if (fresh.takeaway != null && fresh.takeaway.distanceMiles == null && distance != null) fresh.copy(takeaway = fresh.takeaway.copy(distanceMiles = distance)) else fresh
        if (!merged.checkingAvailability) remember(listOf(merged))
        merged
    }

    /**
     * "More offers nearby". Their distance is from the offer being viewed, not from the visitor, so it's dropped rather
     * than shown (or cached) as if it were theirs.
     */
    suspend fun nearby(id: String): List<Offer> = apiCall { api.nearbyOffers(id, 8) }
        .map { dto -> dto.toOffer().let { o -> o.copy(takeaway = o.takeaway?.copy(distanceMiles = null)) } }
        .also(::remember)

    suspend fun takeaway(slug: String): TakeawayPage = apiCall {
        val page = api.business(slug)
        val takeaway = page.business.toTakeaway()
        // The page's offers don't repeat the takeaway: attach it so cards can show it
        val offers = page.offers.map { it.toOffer().copy(takeaway = takeaway, takeawayId = takeaway.id) }
        remember(offers)
        TakeawayPage(takeaway, offers, page.checkingAvailability)
    }

    /** Cuisines with live offers near the district (or everywhere), cached for 10 minutes. */
    suspend fun cuisines(area: String?): List<Cuisine> = cuisineLock.withLock {
        val key = area.orEmpty()
        cuisineCache[key]?.takeIf { System.currentTimeMillis() - it.first < 10 * 60_000 }?.let { return it.second }
        val list = apiCall { api.categories(liveOffers = true, near = area) }.map { it.toCuisine() }
        cuisineCache[key] = System.currentTimeMillis() to list
        list
    }

    /**
     * The API counts one redemption per offer per visit (redemption caps depend on it). The app's visit id is random per
     * launch and kept in memory only: nothing is stored on the phone or ties launches together.
     */
    private val visitId = "app-" + UUID.randomUUID().toString()

    /** Records a use of the offer (code copied, link opened…). Fire and forget: it never holds up the person. */
    fun recordRedemption(offerId: String, channel: String) {
        scope.launch { bestEffort { api.redeem(offerId, RedeemBody(channel = channel, sessionId = visitId)) } }
    }

    private companion object {
        const val MILES_TO_KM = 1.609344
    }
}
