package uk.co.truoffers.app.ui.screens.takeaway

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uk.co.truoffers.app.analytics.Analytics
import uk.co.truoffers.app.core.ReferralLinks
import uk.co.truoffers.app.core.orNull
import uk.co.truoffers.app.data.Takeaway
import uk.co.truoffers.app.data.local.AppPreferences
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.repository.OffersRepository
import uk.co.truoffers.app.data.repository.TakeawayPage

data class TakeawayState(val page: TakeawayPage? = null, val loading: Boolean = true, val error: ApiException? = null)

class TakeawayViewModel(
    private val slug: String,
    private val repository: OffersRepository,
    private val analytics: Analytics,
    private val preferences: AppPreferences,
) : ViewModel() {
    private val _state = MutableStateFlow(TakeawayState())
    val state: StateFlow<TakeawayState> = _state.asStateFlow()
    private var area: String? = null

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            area = orNull { preferences.location.first()?.area }
            try {
                val page = repository.takeaway(slug)
                _state.update { it.copy(page = page, loading = false) }
                analytics.track("business_profile_view", takeawayId = page.takeaway.id, area = area)
            } catch (e: ApiException) {
                _state.update { it.copy(loading = false, error = e) }
            }
        }
    }

    fun called(takeaway: Takeaway) = analytics.track("call_click", takeawayId = takeaway.id, area = area)

    fun directions(takeaway: Takeaway) = analytics.track("directions_click", takeawayId = takeaway.id, area = area)

    /** The takeaway's ordering site with the referral parameters ("listing": not a particular offer). */
    fun orderLink(takeaway: Takeaway): String? {
        val url = takeaway.orderUrl ?: return null
        val clickId = ReferralLinks.newClickId()
        analytics.track("order_click", takeawayId = takeaway.id, area = area, extra = mapOf("clickId" to clickId))
        return ReferralLinks.referralUrl(url, "listing", clickId)
    }
}
