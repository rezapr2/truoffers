package uk.co.truoffers.app.data

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import okhttp3.ResponseBody
import uk.co.truoffers.app.data.remote.BusinessPageDto
import uk.co.truoffers.app.data.remote.CategoryDto
import uk.co.truoffers.app.data.remote.DealsQuestionDto
import uk.co.truoffers.app.data.remote.DeleteMeBody
import uk.co.truoffers.app.data.remote.EventBatchBody
import uk.co.truoffers.app.data.remote.FollowBody
import uk.co.truoffers.app.data.remote.FollowResultDto
import uk.co.truoffers.app.data.remote.ForgetDeviceBody
import uk.co.truoffers.app.data.remote.OfferDto
import uk.co.truoffers.app.data.remote.PlaceDto
import uk.co.truoffers.app.data.remote.RedeemBody
import uk.co.truoffers.app.data.remote.RegisterDeviceBody
import uk.co.truoffers.app.data.remote.RegisterDeviceDto
import uk.co.truoffers.app.data.remote.SaveOfferBody
import uk.co.truoffers.app.data.remote.SaveResultDto
import uk.co.truoffers.app.data.remote.SavedDto
import uk.co.truoffers.app.data.remote.SearchResultDto
import uk.co.truoffers.app.data.remote.SessionDto
import uk.co.truoffers.app.data.remote.StartLoginBody
import uk.co.truoffers.app.data.remote.StartLoginDto
import uk.co.truoffers.app.data.remote.SuggestDto
import uk.co.truoffers.app.data.remote.TruOffersApi
import uk.co.truoffers.app.data.remote.UpdateMeBody
import uk.co.truoffers.app.data.remote.UserDto
import uk.co.truoffers.app.data.remote.VerifyLoginBody
import uk.co.truoffers.app.data.local.SessionStore

/** A TruOffersApi for tests: every call fails unless the test overrides it. */
open class FakeApi : TruOffersApi {
    private fun unexpected(name: String): Nothing = throw AssertionError("Unexpected API call: $name")

    override suspend fun searchOffers(lat: Double?, lng: Double?, postcode: String?, category: String?, radiusKm: Double?, delivery: Boolean?, collection: Boolean?, verifiedOnly: Boolean?, sort: String?, limit: Int?): SearchResultDto = unexpected("searchOffers")
    override suspend fun suggest(query: String): SuggestDto = unexpected("suggest")
    override suspend fun locate(postcode: String?, lat: Double?, lng: Double?): PlaceDto = unexpected("locate")
    override suspend fun categories(liveOffers: Boolean?, near: String?): List<CategoryDto> = unexpected("categories")
    override suspend fun offer(id: String): OfferDto = unexpected("offer")
    override suspend fun nearbyOffers(id: String, limit: Int): List<OfferDto> = unexpected("nearbyOffers")
    override suspend fun redeem(id: String, body: RedeemBody): JsonElement = unexpected("redeem")
    override suspend fun business(slug: String): BusinessPageDto = unexpected("business")
    override suspend fun trackBatch(body: EventBatchBody): ResponseBody = unexpected("trackBatch")
    override suspend fun startLogin(body: StartLoginBody): StartLoginDto = unexpected("startLogin")
    override suspend fun verifyLogin(body: VerifyLoginBody): SessionDto = unexpected("verifyLogin")
    override suspend fun renewSession(): SessionDto = unexpected("renewSession")
    override suspend fun me(): UserDto = unexpected("me")
    override suspend fun dealsQuestion(): DealsQuestionDto = unexpected("dealsQuestion")
    override suspend fun updateMe(body: UpdateMeBody): JsonElement = unexpected("updateMe")
    override suspend fun deleteMe(body: DeleteMeBody): JsonElement = unexpected("deleteMe")
    override suspend fun toggleFollow(body: FollowBody): FollowResultDto = unexpected("toggleFollow")
    override suspend fun toggleSave(body: SaveOfferBody): SaveResultDto = unexpected("toggleSave")
    override suspend fun saved(): SavedDto = unexpected("saved")
    override suspend fun following(): SavedDto = unexpected("following")
    override suspend fun registerDevice(body: RegisterDeviceBody): RegisterDeviceDto = unexpected("registerDevice")
    override suspend fun forgetDevice(body: ForgetDeviceBody): JsonElement = unexpected("forgetDevice")

    companion object {
        val EMPTY = JsonObject(emptyMap())
    }
}

/** Session storage in memory. */
class FakeSessionStore(var token: String? = null, var account: String? = null) : SessionStore {
    override suspend fun sessionToken() = token
    override suspend fun sessionAccount() = account
    override suspend fun setSession(token: String?, accountJson: String?) {
        this.token = token
        this.account = accountJson
    }
}
