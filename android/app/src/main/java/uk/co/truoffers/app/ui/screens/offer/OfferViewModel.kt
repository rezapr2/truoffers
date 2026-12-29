package uk.co.truoffers.app.ui.screens.offer

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uk.co.truoffers.app.analytics.Analytics
import uk.co.truoffers.app.core.ReferralLinks
import uk.co.truoffers.app.core.orNull
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.RedemptionType
import uk.co.truoffers.app.data.local.AppPreferences
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.repository.OffersRepository

data class OfferState(
    val offer: Offer? = null,
    val nearby: List<Offer> = emptyList(),
    val loading: Boolean = true,
    val error: ApiException? = null,
)

class OfferViewModel(
    private val id: String,
    private val repository: OffersRepository,
    private val analytics: Analytics,
    private val preferences: AppPreferences,
    /** The paid alert this was opened from, until it has been counted. */
    private var alertId: String? = null,
) : ViewModel() {
    // An offer already shown in a list appears at once; the page then refreshes it
    private val _state = MutableStateFlow(repository.cached(id).let { OfferState(offer = it, loading = it == null) })
    val state: StateFlow<OfferState> = _state.asStateFlow()
    private var area: String? = null

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = it.offer == null, error = null) }
        viewModelScope.launch {
            area = orNull { preferences.location.first()?.area }
            val nearby = async { orNull { repository.nearby(id) }.orEmpty() }
            try {
                val offer = repository.offer(id)
                _state.update { it.copy(offer = offer, loading = false) }
                offer.takeawayId?.let { takeaway ->
                    alertId?.let { analytics.alertOpened(it, offer.id, takeaway, area) }
                    alertId = null
                }
                if (!offer.checkingAvailability) analytics.track("offer_detail_view", offer.id, offer.takeawayId, area)
                _state.update { it.copy(nearby = nearby.await().filter { n -> n.id != offer.id }) }
            } catch (e: ApiException) {
                nearby.cancel()
                // Keep showing what we had if the refresh fails (offline); a 404 means the offer has gone
                _state.update { if (it.offer != null && !e.isNotFound) it.copy(loading = false) else it.copy(offer = null, loading = false, error = e) }
            }
        }
    }

    private fun redeemed(offer: Offer, channel: String) {
        analytics.track("redeem_click", offer.id, offer.takeawayId, area, mapOf("channel" to channel))
        repository.recordRedemption(offer.id, channel)
    }

    fun codeCopied(offer: Offer) {
        analytics.track("code_copy", offer.id, offer.takeawayId, area)
        redeemed(offer, "code_copy")
    }

    /** The order link to open: with the referral parameters and a fresh click id, tracked like the website's. */
    fun orderLink(offer: Offer): String? {
        val url = offer.orderLink ?: return null
        val clickId = ReferralLinks.newClickId()
        analytics.track("order_click", offer.id, offer.takeawayId, area, mapOf("clickId" to clickId))
        if (offer.redemptionType == RedemptionType.DIRECT_LINK) redeemed(offer, "order_link")
        return ReferralLinks.referralUrl(url, offer.id, clickId)
    }

    fun called(offer: Offer) {
        analytics.track("call_click", offer.id, offer.takeawayId, area)
        if (offer.redemptionType == RedemptionType.PHONE) redeemed(offer, "call")
    }

    fun shownInStore(offer: Offer) = redeemed(offer, "show_in_store")

    fun shared(offer: Offer) = analytics.track("share_offer", offer.id, offer.takeawayId, area, mapOf("network" to "android_share"))
}
