package uk.co.truoffers.app.data.repository

import uk.co.truoffers.app.core.bestEffort
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import uk.co.truoffers.app.data.Account
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.Takeaway
import uk.co.truoffers.app.data.local.SessionStore
import uk.co.truoffers.app.data.remote.AppJson
import uk.co.truoffers.app.data.remote.DealsQuestionDto
import uk.co.truoffers.app.data.remote.DeleteMeBody
import uk.co.truoffers.app.data.remote.FollowBody
import uk.co.truoffers.app.data.remote.SaveOfferBody
import uk.co.truoffers.app.data.remote.SessionDto
import uk.co.truoffers.app.data.remote.SessionTokenHolder
import uk.co.truoffers.app.data.remote.StartLoginBody
import uk.co.truoffers.app.data.remote.StartLoginDto
import uk.co.truoffers.app.data.remote.TruOffersApi
import uk.co.truoffers.app.data.remote.UpdateMeBody
import uk.co.truoffers.app.data.remote.UserDto
import uk.co.truoffers.app.data.remote.VerifyLoginBody
import uk.co.truoffers.app.data.remote.apiCall
import uk.co.truoffers.app.data.toOffer
import uk.co.truoffers.app.data.toTakeaway

data class FollowingFeed(val offers: List<Offer>, val takeaways: List<Takeaway>)

sealed interface AccountEvent {
    /** The session was refused (expired, signed out everywhere, or banned). */
    data object SessionExpired : AccountEvent
}

/**
 * The signed-in customer, if any: the session, their saved offers and followed takeaways. Signing in is optional; it's
 * needed to save offers and follow takeaways.
 */
class AccountRepository(
    private val api: TruOffersApi,
    private val prefs: SessionStore,
    private val tokens: SessionTokenHolder,
    private val scope: CoroutineScope,
    /** Offers this repository loads are shared with the offers cache (AppContainer wires it). */
    private val onOffersSeen: (List<Offer>) -> Unit = {},
) {
    private val _account = MutableStateFlow<Account?>(null)
    val account: StateFlow<Account?> = _account.asStateFlow()

    private val _savedOfferIds = MutableStateFlow<Set<String>>(emptySet())
    val savedOfferIds: StateFlow<Set<String>> = _savedOfferIds.asStateFlow()

    private val _followedIds = MutableStateFlow<Set<String>>(emptySet())
    val followedIds: StateFlow<Set<String>> = _followedIds.asStateFlow()

    private val _events = MutableSharedFlow<AccountEvent>(extraBufferCapacity = 4)
    val events: SharedFlow<AccountEvent> = _events.asSharedFlow()

    private val sessionLock = Mutex()

    init {
        tokens.onSessionRejected = { rejected ->
            scope.launch { if (tokens.token == rejected) clearSession(expired = true) }
        }
    }

    val signedIn get() = _account.value != null

    /** At start-up: the saved session, then (in the background) a fresh copy of the account and a renewed token. */
    suspend fun restore() {
        val token = prefs.sessionToken()
        val user = prefs.sessionAccount()?.let { runCatching { AppJson.decodeFromString(UserDto.serializer(), it) }.getOrNull() }
        if (token == null || user == null || isExpired(token)) {
            if (token != null || user != null) prefs.setSession(null, null)
            return
        }
        tokens.token = token
        apply(user)
        scope.launch {
            bestEffort { renewIfOlderThanADay(token) }
            bestEffort { refresh() }
        }
    }

    suspend fun startSignIn(email: String, marketingEmails: Boolean): StartLoginDto =
        apiCall { api.startLogin(StartLoginBody(email.trim(), marketingEmails)) }

    suspend fun verifyCode(email: String, code: String) {
        val session = apiCall { api.verifyLogin(VerifyLoginBody(email.trim(), code.trim())) }
        save(session)
    }

    suspend fun refresh() {
        if (tokens.token == null) return
        val me = apiCall { api.me() }
        sessionLock.withLock {
            val token = tokens.token ?: return
            prefs.setSession(token, AppJson.encodeToString(UserDto.serializer(), me))
            apply(me)
        }
    }

    suspend fun signOut() = clearSession(expired = false)

    suspend fun deleteAccount() {
        apiCall { api.deleteMe(DeleteMeBody()) }
        clearSession(expired = false)
    }

    suspend fun setEmailAlerts(on: Boolean) {
        apiCall { api.updateMe(UpdateMeBody(offerAlerts = on)) }
        _account.update { it?.copy(emailAlerts = on) }
        bestEffort { refresh() }
    }

    suspend fun setName(name: String) {
        apiCall { api.updateMe(UpdateMeBody(name = name.trim())) }
        _account.update { it?.copy(name = name.trim()) }
        bestEffort { refresh() }
    }

    /** "Want alerts about deals near you?", as the API asks it now. */
    suspend fun dealsQuestion(): DealsQuestionDto = apiCall { api.dealsQuestion() }

    /**
     * Yes to alerts that takeaways nearby pay for, with the [wording] the person had in front of them. The API refuses
     * a wording it no longer uses. [postcode] is only for an account without one, or to change it.
     */
    suspend fun turnOnDeals(wording: String, postcode: String? = null) {
        val at = postcode?.trim()?.uppercase()
        apiCall { api.updateMe(UpdateMeBody(localDeals = true, localDealsWording = wording, postcode = at)) }
        _account.update { it?.copy(localDeals = true, postcode = at ?: it.postcode) }
        bestEffort { refresh() }
    }

    suspend fun turnOffDeals() {
        apiCall { api.updateMe(UpdateMeBody(localDeals = false)) }
        _account.update { it?.copy(localDeals = false) }
        bestEffort { refresh() }
    }

    /** Saves or unsaves straight away on screen, then confirms with the server (undoing it if that fails). */
    suspend fun toggleSave(offerId: String): Boolean {
        val wasSaved = offerId in _savedOfferIds.value
        _savedOfferIds.update { if (wasSaved) it - offerId else it + offerId }
        return try {
            val result = apiCall { api.toggleSave(SaveOfferBody(offerId)) }
            _savedOfferIds.value = result.savedOffers.toSet()
            result.saved
        } catch (e: Exception) {
            _savedOfferIds.update { if (wasSaved) it + offerId else it - offerId }
            throw e
        }
    }

    suspend fun toggleFollow(takeawayId: String): Boolean {
        val wasFollowing = takeawayId in _followedIds.value
        _followedIds.update { if (wasFollowing) it - takeawayId else it + takeawayId }
        return try {
            val result = apiCall { api.toggleFollow(FollowBody(takeawayId)) }
            _followedIds.value = result.followedBusinesses.toSet()
            result.following
        } catch (e: Exception) {
            _followedIds.update { if (wasFollowing) it + takeawayId else it - takeawayId }
            throw e
        }
    }

    suspend fun savedOffers(): List<Offer> = apiCall { api.saved() }.offers.map { it.toOffer() }.also { onOffersSeen(it) }

    suspend fun following(): FollowingFeed = apiCall { api.following() }.let { feed ->
        FollowingFeed(feed.offers.map { it.toOffer() }.also { onOffersSeen(it) }, feed.businesses.map { it.toTakeaway() })
    }

    private suspend fun save(session: SessionDto) = sessionLock.withLock {
        tokens.token = session.accessToken
        prefs.setSession(session.accessToken, AppJson.encodeToString(UserDto.serializer(), session.user))
        apply(session.user)
    }

    private fun apply(user: UserDto) {
        _account.value = Account(
            id = user.id,
            name = user.name,
            email = user.email,
            emailAlerts = user.offerAlerts,
            marketingEmails = user.marketingEmails,
            localDeals = user.localDeals,
            postcode = user.postcode?.takeIf { it.isNotBlank() },
        )
        _savedOfferIds.value = user.savedOffers.toSet()
        _followedIds.value = user.followedBusinesses.toSet()
    }

    /** Called when the API stops recognising the session (also from the push registration). */
    suspend fun onSessionExpired() = clearSession(expired = true)

    private suspend fun clearSession(expired: Boolean) = sessionLock.withLock {
        val hadSession = tokens.token != null || _account.value != null
        tokens.token = null
        prefs.setSession(null, null)
        _account.value = null
        _savedOfferIds.value = emptySet()
        _followedIds.value = emptySet()
        if (expired && hadSession) _events.tryEmit(AccountEvent.SessionExpired)
    }

    /** Customer sessions last a week; the app swaps a day-old one for a fresh one so people stay signed in. */
    private suspend fun renewIfOlderThanADay(token: String) {
        val issuedAt = claim(token, "iat") ?: return
        if (System.currentTimeMillis() / 1000 - issuedAt < 24 * 60 * 60) return
        val session = apiCall { api.renewSession() }
        if (tokens.token == token) save(session)
    }

    private fun isExpired(token: String): Boolean {
        val exp = claim(token, "exp") ?: return false
        return System.currentTimeMillis() / 1000 >= exp
    }

    private fun claim(token: String, name: String): Long? = runCatching {
        val payload = String(java.util.Base64.getUrlDecoder().decode(token.split('.')[1]), Charsets.UTF_8)
        (AppJson.parseToJsonElement(payload) as JsonObject)[name]?.jsonPrimitive?.longOrNull
    }.getOrNull()
}
