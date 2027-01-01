package uk.co.truoffers.business.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import uk.co.truoffers.business.data.local.LocalStore
import uk.co.truoffers.business.data.remote.AppJson
import uk.co.truoffers.business.data.remote.BusinessApi
import uk.co.truoffers.business.data.remote.BusinessDto
import uk.co.truoffers.business.data.remote.ClaimBody
import uk.co.truoffers.business.data.remote.ClaimDto
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.data.remote.NewBusinessBody
import uk.co.truoffers.business.data.remote.NewBusinessDto
import uk.co.truoffers.business.data.remote.apiCall

/** A takeaway someone chose, or typed in, before they had an account or a confirmed email to claim it with. */
@Serializable
data class PendingClaim(val businessId: String? = null, val name: String, val new: NewBusinessDto? = null, val confirmNotDuplicate: Boolean = false)

/** The takeaways this person runs, the one the app is showing, and the claim they are starting. */
class ShopRepository(private val api: BusinessApi, private val store: LocalStore) {
    private val _shops = MutableStateFlow<List<BusinessDto>?>(null)

    /** Null until they have been loaded. */
    val shops: StateFlow<List<BusinessDto>?> = _shops.asStateFlow()

    private val _current = MutableStateFlow<ManageDto?>(null)

    /** The takeaway on screen, with its plan and what this person may do. */
    val current: StateFlow<ManageDto?> = _current.asStateFlow()

    private val lock = Mutex()

    /** The takeaway on screen. Screens that use it are only reachable once it has been loaded. */
    val id: String get() = checkNotNull(_current.value).business.id

    /** Their takeaways, and the one they last looked at. */
    suspend fun load() = lock.withLock {
        val list = apiCall { api.myBusinesses() }
        val wanted = _current.value?.business?.id ?: store.shopId()
        val chosen = list.firstOrNull { it.id == wanted } ?: list.firstOrNull()
        _current.value = chosen?.let { apiCall { api.manage(it.id) } }
        _shops.value = list
    }

    suspend fun select(id: String) = lock.withLock {
        _current.value = apiCall { api.manage(id) }
        store.setShopId(id)
    }

    suspend fun refresh() {
        val shown = _current.value?.business?.id ?: return
        val fresh = apiCall { api.manage(shown) }
        // Not over a takeaway they switched to meanwhile
        _current.update { if (it?.business?.id == shown) fresh else it }
    }

    /** Saves part of the page. Returns the fields our team checks before they show. */
    suspend fun update(fields: JsonObject): List<String> {
        val held = apiCall { api.updateBusiness(id, fields) }.heldFields
        refresh()
        return held
    }

    suspend fun clear() = lock.withLock {
        _shops.value = null
        _current.value = null
        store.setShopId(null)
    }

    // ---- Claiming one ----

    suspend fun pendingClaim(): PendingClaim? = store.pendingClaim()?.let { runCatching { AppJson.decodeFromString(PendingClaim.serializer(), it) }.getOrNull() }

    suspend fun setPendingClaim(claim: PendingClaim?) = store.setPendingClaim(claim?.let { AppJson.encodeToString(PendingClaim.serializer(), it) })

    /** Starts the claim they chose. The choice is forgotten only once there is a claim. */
    suspend fun startClaim(pending: PendingClaim): ClaimDto {
        val claim = apiCall {
            if (pending.new != null) api.addBusiness(NewBusinessBody(pending.new, pending.confirmNotDuplicate))
            else api.startClaim(ClaimBody(checkNotNull(pending.businessId)))
        }
        setPendingClaim(null)
        return claim
    }
}
