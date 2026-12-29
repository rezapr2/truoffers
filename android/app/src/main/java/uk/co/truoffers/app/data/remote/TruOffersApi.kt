package uk.co.truoffers.app.data.remote

import kotlinx.serialization.json.JsonElement
import okhttp3.ResponseBody
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.HTTP
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/** The public and customer endpoints of the TruOffers API the app uses. Paths are relative to …/api/. */
interface TruOffersApi {
    @GET("search/offers")
    suspend fun searchOffers(
        @Query("lat") lat: Double?,
        @Query("lng") lng: Double?,
        @Query("postcode") postcode: String?,
        @Query("category") category: String?,
        @Query("radiusKm") radiusKm: Double?,
        @Query("delivery") delivery: Boolean?,
        @Query("collection") collection: Boolean?,
        @Query("verifiedOnly") verifiedOnly: Boolean?,
        @Query("sort") sort: String?,
        @Query("limit") limit: Int?,
    ): SearchResultDto

    @GET("search/suggest")
    suspend fun suggest(@Query("q") query: String): SuggestDto

    @GET("search/locate")
    suspend fun locate(@Query("postcode") postcode: String?, @Query("lat") lat: Double?, @Query("lng") lng: Double?): PlaceDto

    @GET("categories")
    suspend fun categories(@Query("liveOffers") liveOffers: Boolean?, @Query("near") near: String?): List<CategoryDto>

    @GET("offers/{id}")
    suspend fun offer(@Path("id") id: String): OfferDto

    @GET("offers/{id}/nearby")
    suspend fun nearbyOffers(@Path("id") id: String, @Query("limit") limit: Int): List<OfferDto>

    @POST("offers/{id}/redeem")
    suspend fun redeem(@Path("id") id: String, @Body body: RedeemBody): JsonElement

    @GET("businesses/{slug}")
    suspend fun business(@Path("slug") slug: String): BusinessPageDto

    @POST("events/batch")
    suspend fun trackBatch(@Body body: EventBatchBody): ResponseBody

    // ---- Customer sign-in ----

    @POST("auth/login-code")
    suspend fun startLogin(@Body body: StartLoginBody): StartLoginDto

    @POST("auth/login-code/verify")
    suspend fun verifyLogin(@Body body: VerifyLoginBody): SessionDto

    @POST("auth/session/renew")
    suspend fun renewSession(): SessionDto

    @GET("auth/me")
    suspend fun me(): UserDto

    /** Needs no sign-in: it is also asked on the sign-in screen. */
    @GET("users/local-deals")
    suspend fun dealsQuestion(): DealsQuestionDto

    // ---- The signed-in customer ----

    @PATCH("users/me")
    suspend fun updateMe(@Body body: UpdateMeBody): JsonElement

    @HTTP(method = "DELETE", path = "users/me", hasBody = true)
    suspend fun deleteMe(@Body body: DeleteMeBody): JsonElement

    @POST("users/me/follow")
    suspend fun toggleFollow(@Body body: FollowBody): FollowResultDto

    @POST("users/me/save-offer")
    suspend fun toggleSave(@Body body: SaveOfferBody): SaveResultDto

    @GET("users/me/saved")
    suspend fun saved(): SavedDto

    @GET("users/me/following")
    suspend fun following(): SavedDto

    // ---- Push notifications (this phone) ----

    @PUT("app/devices")
    suspend fun registerDevice(@Body body: RegisterDeviceBody): RegisterDeviceDto

    @HTTP(method = "DELETE", path = "app/devices", hasBody = true)
    suspend fun forgetDevice(@Body body: ForgetDeviceBody): JsonElement
}
