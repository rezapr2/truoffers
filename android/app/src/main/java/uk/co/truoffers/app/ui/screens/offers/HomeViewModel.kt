package uk.co.truoffers.app.ui.screens.offers

import uk.co.truoffers.app.core.orNull
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uk.co.truoffers.app.analytics.Analytics
import uk.co.truoffers.app.core.discountScore
import uk.co.truoffers.app.core.endsToday
import uk.co.truoffers.app.data.Cuisine
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.SearchPreferences
import uk.co.truoffers.app.data.SortOption
import uk.co.truoffers.app.data.UserLocation
import uk.co.truoffers.app.data.local.AppPreferences
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.repository.OffersRepository
import java.time.Instant

/** Which cuisines the list shows: all, the visitor's favourites, or one. */
sealed interface CuisineFilter {
    data object All : CuisineFilter
    data object ForYou : CuisineFilter
    data class One(val slug: String) : CuisineFilter
}

data class HomeState(
    /** False until the saved location has been read: nothing to show yet. */
    val loaded: Boolean = false,
    val location: UserLocation? = null,
    val prefs: SearchPreferences = SearchPreferences(),
    val cuisines: List<Cuisine> = emptyList(),
    val filter: CuisineFilter = CuisineFilter.All,
    val offers: List<Offer> = emptyList(),
    val topPicks: List<Offer> = emptyList(),
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val error: ApiException? = null,
)

class HomeViewModel(
    private val repository: OffersRepository,
    private val preferences: AppPreferences,
    private val analytics: Analytics,
) : ViewModel() {
    private val _state = MutableStateFlow(HomeState())
    val state: StateFlow<HomeState> = _state.asStateFlow()

    private val filter = MutableStateFlow<CuisineFilter?>(null)
    private var loadJob: Job? = null

    init {
        viewModelScope.launch {
            combine(preferences.location, preferences.searchPreferences, filter) { location, prefs, chosen -> Triple(location, prefs, chosen) }
                .distinctUntilChanged()
                .collect { (location, prefs, chosen) ->
                    // First time: favourites if the visitor picked any
                    val effective = chosen ?: if (prefs.cuisines.isNotEmpty()) CuisineFilter.ForYou else CuisineFilter.All
                    val areaChanged = location?.area != _state.value.location?.area
                    _state.update { it.copy(loaded = true, location = location, prefs = prefs, filter = effective) }
                    if (location != null) {
                        load(refreshing = false)
                        if (areaChanged || _state.value.cuisines.isEmpty()) loadCuisines(location.area)
                    } else {
                        _state.update { it.copy(loading = false, offers = emptyList(), topPicks = emptyList()) }
                    }
                }
        }
    }

    fun selectFilter(value: CuisineFilter) {
        filter.value = value
        analytics.track("filter_apply", extra = mapOf("cuisine" to value.toString()))
    }

    fun refresh() = load(refreshing = true)

    fun retry() = load(refreshing = false)

    fun setSort(sort: SortOption) {
        viewModelScope.launch { preferences.updateSearchPreferences { it.copy(sort = sort) } }
        analytics.track("filter_apply", extra = mapOf("sort" to sort.name))
    }

    fun applyFilters(prefs: SearchPreferences) {
        viewModelScope.launch { preferences.setSearchPreferences(prefs) }
        analytics.track("filter_apply", extra = mapOf("radius" to prefs.radiusMiles.toString(), "delivery" to prefs.delivery.toString(), "collection" to prefs.collection.toString(), "verified" to prefs.verifiedOnly.toString()))
    }

    /** "Search wider": the next distance up, to 15 miles. */
    fun widen() {
        viewModelScope.launch { preferences.updateSearchPreferences { it.copy(radiusMiles = (it.radiusMiles + 5).coerceAtMost(15)) } }
    }

    fun impression(offer: Offer) = analytics.impression(offer.id, offer.takeawayId, _state.value.location?.area)

    private fun load(refreshing: Boolean) {
        val current = _state.value
        val location = current.location ?: return
        loadJob?.cancel()
        _state.update { it.copy(loading = !refreshing, refreshing = refreshing, error = null) }
        loadJob = viewModelScope.launch {
            try {
                val slug = (current.filter as? CuisineFilter.One)?.slug
                val result = repository.search(location, current.prefs, slug)
                val offers = if (current.filter == CuisineFilter.ForYou && current.prefs.cuisines.isNotEmpty()) {
                    result.offers.filter { offer -> offer.takeaway?.cuisines.orEmpty().any { it.slug in current.prefs.cuisines } }
                } else {
                    result.offers
                }
                _state.update { it.copy(offers = offers, topPicks = topPicks(offers, current.prefs), loading = false, refreshing = false, error = null) }
            } catch (e: ApiException) {
                _state.update { it.copy(loading = false, refreshing = false, error = e) }
            }
        }
    }

    private fun loadCuisines(area: String?) {
        viewModelScope.launch {
            val list = orNull { repository.cuisines(area) } ?: return@launch
            _state.update { it.copy(cuisines = list.filter { c -> (c.liveOfferCount ?: 1) > 0 }) }
        }
    }

    companion object {
        /** The search box: every word must appear in the title, deal, description, takeaway, town or a cuisine. */
        fun matches(offer: Offer, query: String): Boolean {
            val words = query.lowercase().split(' ', ',').filter { it.isNotBlank() }
            if (words.isEmpty()) return true
            val takeaway = offer.takeaway
            val haystack = (listOfNotNull(offer.title, offer.displayLabel, offer.description, takeaway?.name, takeaway?.town) +
                takeaway?.cuisines.orEmpty().map { it.name }).joinToString(" ").lowercase()
            return words.all { it in haystack }
        }

        /** The banner: the top picks, or, when there are too few for picks, paid and featured offers then the most generous. */
        fun featured(offers: List<Offer>, picks: List<Offer>): List<Offer> =
            picks.ifEmpty {
                val generous = offers.sortedByDescending { discountScore(it.discountType, it.value, it.minOrder) }
                (offers.filter { it.promoted } + offers.filter { it.featured } + generous).distinctBy { it.id }.take(3)
            }

        /**
         * Five to lead with on the default sort: paid placements first, then featured ones, then the three most generous, then any ending
         * today, then the next most generous. Only when there are plenty of offers, so the carousel doesn't just repeat a
         * short list.
         */
        fun topPicks(offers: List<Offer>, prefs: SearchPreferences, now: Instant = Instant.now()): List<Offer> {
            if (prefs.sort != SortOption.RECOMMENDED || offers.size < 8) return emptyList()
            val promoted = offers.filter { it.promoted }
            val featured = offers.filter { it.featured }
            val generous = offers.sortedByDescending { discountScore(it.discountType, it.value, it.minOrder) }
            val ending = offers.filter { endsToday(it.endsAt, now) }
            return (promoted + featured + generous.take(3) + ending + generous.drop(3)).distinctBy { it.id }.take(5)
        }
    }
}
