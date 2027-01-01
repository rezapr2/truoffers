package uk.co.truoffers.business.data.remote

import kotlinx.serialization.json.JsonObject
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.ResponseBody
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.HTTP
import retrofit2.http.Multipart
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Part
import retrofit2.http.Path
import retrofit2.http.Query

/** The parts of the TruOffers API a takeaway's owner and staff use. Paths are relative to …/api/. */
interface BusinessApi {
    // ---- Signing in ----
    @GET("auth/providers") suspend fun providers(): ProvidersDto
    @POST("auth/login") suspend fun login(@Body body: LoginBody): SignInDto
    @POST("auth/register") suspend fun register(@Body body: RegisterBody): SignInDto
    @POST("auth/google") suspend fun google(@Body body: GoogleBody): SignInDto
    @POST("auth/2fa/sms/verify") suspend fun verifySignInCode(@Body body: ChallengeCodeBody): SignInDto
    @POST("auth/2fa/sms/resend") suspend fun resendSignInCode(@Body body: ChallengeBody): CodeSentDto
    @POST("auth/password/forgot") suspend fun forgotPassword(@Body body: EmailBody)
    @POST("auth/email/resend") suspend fun resendEmailCheck()
    @GET("auth/me") suspend fun me(): UserDto
    @POST("auth/sms-2fa/start") suspend fun startSmsCodes(@Body body: PhoneBody): CodeSentDto
    @POST("auth/sms-2fa/enable") suspend fun enableSmsCodes(@Body body: CodeBody)
    @POST("auth/sms-2fa/disable") suspend fun disableSmsCodes(@Body body: PasswordBody)
    @HTTP(method = "DELETE", path = "users/me", hasBody = true) suspend fun closeAccount(@Body body: CloseAccountBody)

    // ---- The takeaway ----
    @GET("businesses/mine") suspend fun myBusinesses(): List<BusinessDto>
    @GET("businesses/mine/stats") suspend fun branches(): BranchesDto
    @GET("businesses") suspend fun searchBusinesses(@Query("q") query: String, @Query("limit") limit: Int = 20): BusinessSearchDto
    @GET("businesses/{id}/manage") suspend fun manage(@Path("id") id: String): ManageDto
    @PATCH("businesses/{id}") suspend fun updateBusiness(@Path("id") id: String, @Body body: JsonObject): UpdatedBusinessDto
    @GET("categories") suspend fun categories(): List<CategoryDto>
    @Multipart @POST("uploads/image") suspend fun uploadImage(@Part file: MultipartBody.Part): UploadedDto
    @Multipart @POST("uploads/menu") suspend fun uploadMenu(@Part file: MultipartBody.Part): UploadedDto

    @GET("businesses/{id}/team") suspend fun team(@Path("id") id: String): TeamDto
    @POST("businesses/{id}/team/invites") suspend fun invite(@Path("id") id: String, @Body body: InviteBody)
    @DELETE("businesses/{id}/team/invites/{invite}") suspend fun cancelInvite(@Path("id") id: String, @Path("invite") invite: String)
    @PATCH("businesses/{id}/team/{user}") suspend fun changeRole(@Path("id") id: String, @Path("user") user: String, @Body body: RoleBody)
    @DELETE("businesses/{id}/team/{user}") suspend fun removeMember(@Path("id") id: String, @Path("user") user: String)

    // ---- Offers ----
    @GET("businesses/{id}/offers/manage") suspend fun offers(@Path("id") id: String, @Query("tab") tab: String? = null): OffersDto
    @GET("offers/{id}/manage") suspend fun offer(@Path("id") id: String): OfferDto
    @POST("businesses/{id}/offers") suspend fun createOffer(@Path("id") id: String, @Body body: JsonObject): SavedOfferDto
    @PATCH("offers/{id}") suspend fun updateOffer(@Path("id") id: String, @Body body: JsonObject): SavedOfferDto
    @POST("offers/{id}/submit") suspend fun submitOffer(@Path("id") id: String): SavedOfferDto
    @POST("offers/{id}/pause") suspend fun pauseOffer(@Path("id") id: String)
    @POST("offers/{id}/resume") suspend fun resumeOffer(@Path("id") id: String)
    @POST("offers/{id}/duplicate") suspend fun duplicateOffer(@Path("id") id: String): OfferDto
    @DELETE("offers/{id}") suspend fun deleteOffer(@Path("id") id: String)

    // ---- Stats and inbox ----
    @GET("businesses/{id}/insights/week") suspend fun week(@Path("id") id: String): WeekDto
    @GET("businesses/{id}/insights") suspend fun insights(@Path("id") id: String, @Query("days") days: Int): InsightsDto
    @GET("businesses/{id}/insights?format=csv") suspend fun insightsCsv(@Path("id") id: String, @Query("days") days: Int): ResponseBody
    @GET("notifications") suspend fun notes(@Query("businessId") businessId: String?): List<NoteDto>
    @GET("notifications/unread-count") suspend fun unreadNotes(): CountDto
    @POST("notifications/read") suspend fun markNotesRead(@Body body: MarkReadBody)

    // ---- Promotions ----
    @GET("businesses/{id}/promotions") suspend fun promotions(@Path("id") id: String): PromotionsDto
    @GET("promotions/availability") suspend fun availability(
        @Query("productKey") productKey: String,
        @Query("startsAt") startsAt: String,
        @Query("unit") unit: String,
        @Query("quantity") quantity: Int,
        @Query("area") area: String? = null,
        @Query("categoryId") categoryId: String? = null,
        @Query("city") city: String? = null,
    ): AvailabilityDto
    @POST("businesses/{id}/promotions") suspend fun bookPromotion(@Path("id") id: String, @Body body: JsonObject): PayDto
    @POST("promotions/{id}/cancel") suspend fun cancelPromotion(@Path("id") id: String)

    // ---- Plan and billing ----
    @GET("businesses/{id}/billing") suspend fun billing(@Path("id") id: String): BillingDto
    @POST("businesses/{id}/billing/checkout") suspend fun checkout(@Path("id") id: String, @Body body: CheckoutBody): PayDto
    @POST("businesses/{id}/billing/change") suspend fun changePlan(@Path("id") id: String, @Body body: CheckoutBody): PayDto
    @POST("businesses/{id}/billing/cancel") suspend fun cancelPlan(@Path("id") id: String)
    @POST("businesses/{id}/billing/resume") suspend fun resumePlan(@Path("id") id: String)
    @POST("businesses/{id}/billing/portal") suspend fun billingPortal(@Path("id") id: String): PayDto
    @POST("billing/coupons/preview") suspend fun previewCoupon(@Body body: CouponBody): CouponDto

    // ---- Extras and Foodbell ----
    @GET("businesses/{id}/addons") suspend fun addons(@Path("id") id: String): AddonsDto
    @GET("businesses/{id}/addons/reach") suspend fun alertReach(@Path("id") id: String, @Query("sendAt") sendAt: String?, @Query("area") area: String?): AlertRulesDto
    @POST("businesses/{id}/addons/orders") suspend fun orderAddon(@Path("id") id: String, @Body body: JsonObject): PayDto
    @POST("addon-orders/{id}/pay") suspend fun payAddon(@Path("id") id: String): PayDto
    @POST("addon-orders/{id}/cancel") suspend fun cancelAddon(@Path("id") id: String)
    @GET("businesses/{id}/foodbell") suspend fun foodbell(@Path("id") id: String): FoodbellDto
    @POST("businesses/{id}/foodbell/connect") suspend fun connectFoodbell(@Path("id") id: String, @Body body: CodeBody)
    @POST("businesses/{id}/foodbell/sync") suspend fun syncFoodbell(@Path("id") id: String)
    @POST("businesses/{id}/foodbell/disconnect") suspend fun disconnectFoodbell(@Path("id") id: String)

    // ---- Reports and support ----
    @GET("businesses/{id}/reports") suspend fun reports(@Path("id") id: String): List<ReportCaseDto>
    @POST("businesses/{id}/reports/{case}/reply") suspend fun replyToReport(@Path("id") id: String, @Path("case") case: String, @Body body: MessageBody)
    @POST("businesses/{id}/reports/{case}/appeal") suspend fun appealReport(@Path("id") id: String, @Path("case") case: String, @Body body: MessageBody)
    @POST("support/tickets") suspend fun openTicket(@Body body: NewTicketBody): NewTicketDto
    @GET("support/tickets/mine") suspend fun myTickets(): List<TicketDto>
    @GET("support/tickets/{id}") suspend fun ticket(@Path("id") id: String): TicketDto
    @POST("support/tickets/{id}/messages") suspend fun replyToTicket(@Path("id") id: String, @Body body: TicketReplyBody): TicketDto

    // ---- Claiming a takeaway ----
    @GET("claims/mine") suspend fun myClaims(): List<MyClaimDto>
    @POST("claims") suspend fun startClaim(@Body body: ClaimBody): ClaimDto
    @POST("claims/new-business") suspend fun addBusiness(@Body body: NewBusinessBody): ClaimDto
    @POST("claims/reverify") suspend fun reverify(@Body body: ClaimBody): ClaimDto
    @GET("claims/{id}") suspend fun claim(@Path("id") id: String): ClaimDto
    @POST("claims/{id}/phone/send") suspend fun sendClaimCode(@Path("id") id: String, @Body body: ChannelBody): CodeSentDto
    @POST("claims/{id}/phone/verify") suspend fun verifyClaimCode(@Path("id") id: String, @Body body: CodeBody): ClaimDto
    @Multipart @POST("claims/{id}/documents") suspend fun addDocument(@Path("id") id: String, @Part file: MultipartBody.Part, @Part("type") type: RequestBody): ClaimDto
    @DELETE("claims/{id}/documents/{document}") suspend fun removeDocument(@Path("id") id: String, @Path("document") document: String): ClaimDto
    @POST("claims/{id}/domain/email") suspend fun sendDomainCode(@Path("id") id: String, @Body body: EmailBody): CodeSentDto
    @POST("claims/{id}/domain/email/verify") suspend fun verifyDomainCode(@Path("id") id: String, @Body body: CodeBody): ClaimDto
    @POST("claims/{id}/domain/site") suspend fun checkSite(@Path("id") id: String, @Body body: SiteMethodBody): ClaimDto
    @GET("claims/{id}/fhrs/search") suspend fun searchHygiene(@Path("id") id: String, @Query("name") name: String, @Query("postcode") postcode: String): List<FhrsResultDto>
    @POST("claims/{id}/fhrs") suspend fun pickHygiene(@Path("id") id: String, @Body body: FhrsBody): ClaimDto
    @POST("claims/{id}/messages") suspend fun messageClaim(@Path("id") id: String, @Body body: TicketReplyBody): ClaimDto
    @POST("claims/{id}/submit") suspend fun submitClaim(@Path("id") id: String): ClaimDto
    @POST("claims/{id}/withdraw") suspend fun withdrawClaim(@Path("id") id: String)

    // ---- Push ----
    @PUT("app/devices") suspend fun registerDevice(@Body body: RegisterDeviceBody): RegisteredDeviceDto
    @HTTP(method = "DELETE", path = "app/devices", hasBody = true) suspend fun forgetDevice(@Body body: ForgetDeviceBody)
}
