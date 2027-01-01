package uk.co.truoffers.business.data.remote

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** What the API sends and takes, named as it names them (frontend/lib/types.ts has the same shapes). */

// ---- Account ----

@Serializable
data class UserDto(
    val id: String = "",
    val name: String = "",
    val email: String = "",
    val phone: String? = null,
    val role: String = "",
    val emailVerified: Boolean = false,
    val smsTwoFactor: SmsTwoFactorDto? = null,
) {
    val firstName get() = name.trim().substringBefore(' ')
}

@Serializable data class SmsTwoFactorDto(val enabled: Boolean = false, val phoneHint: String? = null)

/** A session, or the second step still to do before there is one. */
@Serializable
data class SignInDto(
    val accessToken: String? = null,
    val user: UserDto? = null,
    val twoFactorRequired: Boolean = false,
    val challengeToken: String? = null,
    /** "sms"; anything else is an authenticator app, which only our staff use (on the website) */
    val method: String? = null,
    val phoneHint: String? = null,
    val devCode: String? = null,
    val devVerifyUrl: String? = null,
)

@Serializable data class LoginBody(val email: String, val password: String)
@Serializable data class RegisterBody(val name: String, val email: String, val password: String, val marketingEmails: Boolean, val role: String = "business_owner")
@Serializable data class GoogleBody(val idToken: String, val role: String = "business_owner")
@Serializable data class ChallengeBody(val challengeToken: String)
@Serializable data class ChallengeCodeBody(val challengeToken: String, val code: String)
@Serializable data class EmailBody(val email: String)
@Serializable data class PhoneBody(val phone: String)
@Serializable data class CodeBody(val code: String)
@Serializable data class PasswordBody(val password: String? = null)

/** The password, for an account that has one. An account made with Google has none, and says DELETE instead. */
@Serializable data class CloseAccountBody(val password: String? = null, val confirm: String = "DELETE")
@Serializable data class CodeSentDto(val phoneHint: String? = null, val devCode: String? = null)
@Serializable data class ProvidersDto(val google: Boolean = false, val apple: Boolean = false)

// ---- Takeaways ----

@Serializable
data class CategoryDto(@SerialName("_id") val id: String, val name: String = "", val slug: String = "")

@Serializable data class HolidayHoursDto(val date: String, val hours: String)

@Serializable
data class SocialLinksDto(val facebook: String? = null, val instagram: String? = null, val tiktok: String? = null, val x: String? = null) {
    val all get() = listOf("Facebook" to facebook, "Instagram" to instagram, "TikTok" to tiktok, "X" to x)
}

@Serializable
data class BusinessDto(
    @SerialName("_id") val id: String,
    val name: String = "",
    val slug: String = "",
    val description: String? = null,
    val status: String = "",
    val verificationLevel: Int = 0,
    val claimState: String? = null,
    /** Whole cuisines on the manage answer, only their ids in lists */
    val categories: List<JsonElement> = emptyList(),
    val address: String? = null,
    val postcode: String? = null,
    val postcodeArea: String? = null,
    val town: String? = null,
    val phone: String? = null,
    val email: String? = null,
    val website: String? = null,
    val orderUrl: String? = null,
    val delivery: Boolean? = null,
    val collection: Boolean? = null,
    val deliveryRadiusMiles: Double? = null,
    val deliveryAreas: List<String> = emptyList(),
    val minOrder: Double? = null,
    val openingHours: Map<String, String> = emptyMap(),
    val openingHoursSource: String? = null,
    val holidayHours: List<HolidayHoursDto> = emptyList(),
    val socialLinks: SocialLinksDto? = null,
    val menuPdfUrl: String? = null,
    val logoUrl: String? = null,
    val coverUrl: String? = null,
    val photos: List<String> = emptyList(),
    val followerCount: Int = 0,
    val activeOfferCount: Int = 0,
    val myRole: String? = null,
) {
    val verified get() = verificationLevel >= 2
    val initial get() = name.trim().firstOrNull()?.uppercase() ?: "?"

    /** "9 Edwards Rd, Birmingham B24 9EP": an address often ends with the town already */
    val fullAddress: String
        get() {
            val street = address?.trim().orEmpty()
            val withTown = if (town.isNullOrBlank() || street.contains(town, ignoreCase = true)) street else listOf(street, town).filter { it.isNotBlank() }.joinToString(", ")
            return if (postcode.isNullOrBlank() || withTown.contains(postcode, ignoreCase = true)) withTown else "$withTown $postcode".trim()
        }

    val cuisines: List<CategoryDto>
        get() = categories.mapNotNull { c -> (c as? JsonObject)?.let { o -> o.text("_id")?.let { CategoryDto(it, o.text("name").orEmpty(), o.text("slug").orEmpty()) } } }
}

@Serializable data class BusinessSearchDto(val items: List<BusinessDto> = emptyList())

@Serializable data class PlanLimitsDto(val maxLiveOffers: Int = 0, val maxPhotos: Int = 0, val maxBranches: Int = 0)

@Serializable
data class PlanFlagsDto(
    val scheduledOffers: Boolean = false,
    val couponCodes: Boolean = false,
    val analytics: String = "views",
)

@Serializable
data class SubscriptionDto(
    @SerialName("_id") val id: String? = null,
    val planKey: String = "",
    val interval: String = "monthly",
    val price: Double = 0.0,
    val status: String = "",
    val currentPeriodEnd: String? = null,
    val cancelAtPeriodEnd: Boolean = false,
    val pendingPlanKey: String? = null,
    /** Given by our team: nothing to pay, and nothing to change here */
    val comp: Boolean = false,
)

@Serializable
data class CurrentPlanDto(
    val key: String = "free",
    val name: String = "Free",
    val limits: PlanLimitsDto = PlanLimitsDto(),
    val flags: PlanFlagsDto = PlanFlagsDto(),
    val autoApprove: Boolean = false,
    val subscription: SubscriptionDto? = null,
)

@Serializable data class UsageDto(val liveOffers: Int = 0, val photos: Int = 0)

@Serializable
data class OpenClaimDto(
    @SerialName("_id") val id: String,
    val status: String = "",
    val kind: String = "",
    val notes: String? = null,
    val userId: String? = null,
)

@Serializable data class FieldChangeDto(val field: String = "", val to: JsonElement? = null)
@Serializable data class ChangeRequestDto(@SerialName("_id") val id: String, val changes: List<FieldChangeDto> = emptyList())

/** Everything about one takeaway: its page, the plan and what it allows, verification (GET /businesses/:id/manage). */
@Serializable
data class ManageDto(
    val business: BusinessDto,
    val myRole: String? = null,
    val plan: CurrentPlanDto = CurrentPlanDto(),
    val usage: UsageDto = UsageDto(),
    val openClaim: OpenClaimDto? = null,
    val lockedFields: List<String> = emptyList(),
    val pendingChanges: List<ChangeRequestDto> = emptyList(),
    /** broken | none | invalid | own_domain | ordering_provider | mismatch */
    val orderLinkCheck: String = "",
    val reverificationDue: Boolean = false,
) {
    val isOwner get() = myRole == "owner"
}

@Serializable data class UpdatedBusinessDto(val heldFields: List<String> = emptyList())
@Serializable data class UploadedDto(val url: String)

@Serializable data class BranchStatsDto(val impressions: Int = 0, val orderClicks: Int = 0)
@Serializable data class BranchDto(val business: BusinessDto, val role: String = "", val stats: BranchStatsDto = BranchStatsDto())
@Serializable data class BranchesDto(val locations: List<BranchDto> = emptyList())

@Serializable
data class MemberDto(
    val userId: String,
    val role: String = "staff",
    val addedAt: String? = null,
    val primary: Boolean = false,
    val name: String? = null,
    val email: String? = null,
)

@Serializable data class InviteDto(@SerialName("_id") val id: String, val email: String = "", val role: String = "staff", val expiresAt: String? = null)
@Serializable data class TeamDto(val members: List<MemberDto> = emptyList(), val invites: List<InviteDto> = emptyList(), val myRole: String? = null)
@Serializable data class InviteBody(val email: String, val role: String)
@Serializable data class RoleBody(val role: String)

// ---- Offers ----

@Serializable data class ExternalDto(val provider: String = "", val id: String = "")

@Serializable
data class OfferDto(
    @SerialName("_id") val id: String,
    val slug: String? = null,
    val title: String = "",
    val description: String? = null,
    val discountType: String = "custom",
    val value: Double = 0.0,
    val item: String? = null,
    val maxDiscount: Double? = null,
    val displayLabel: String = "",
    val promotionalPrice: Double? = null,
    val minOrder: Double = 0.0,
    val redemptionType: String = "direct_link",
    val code: String? = null,
    val redemptionUrl: String? = null,
    val terms: String? = null,
    val imageUrl: String? = null,
    val collection: Boolean = true,
    val delivery: Boolean = true,
    val newCustomersOnly: Boolean = false,
    val startsAt: String? = null,
    val endsAt: String? = null,
    val eligibleWeekdays: List<String> = emptyList(),
    val dailyStartTime: String? = null,
    val dailyEndTime: String? = null,
    val maxRedemptions: Int = 0,
    val status: String = "",
    val moderationNote: String? = null,
    val publishedAt: String? = null,
    val submitWhenVerified: Boolean = false,
    val impressions: Int = 0,
    val orderClicks: Int = 0,
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val external: ExternalDto? = null,
) {
    /** A deal from their Foodbell site that is still running: it is changed and switched off there. */
    val fromFoodbell get() = external?.provider == "foodbell" && status != "expired"
}

@Serializable data class OffersDto(val offers: List<OfferDto> = emptyList(), val counts: Map<String, Int> = emptyMap())
@Serializable data class DecisionDto(val status: String = "")
@Serializable data class SavedOfferDto(val offer: OfferDto? = null, val decision: DecisionDto = DecisionDto())

// ---- Stats ----

@Serializable data class FigureDto(val value: Int = 0, val previous: Int = 0)

@Serializable
data class WeekDto(
    val views: FigureDto = FigureDto(),
    val redeemTaps: FigureDto = FigureDto(),
    val orderClicks: FigureDto = FigureDto(),
    val calls: FigureDto = FigureDto(),
)

@Serializable data class MetricDto(val key: String, val label: String = "")

@Serializable
data class InsightsDto(
    /** "views" on the Free plan, "full" or "full_report" on the others */
    val level: String = "views",
    val days: Int = 30,
    val metrics: List<MetricDto> = emptyList(),
    val lockedMetrics: List<MetricDto> = emptyList(),
    val totals: Map<String, Double> = emptyMap(),
    /** One row a day: the day, and a number per metric */
    val series: List<JsonObject> = emptyList(),
    val offers: List<JsonObject> = emptyList(),
    val canExport: Boolean = false,
) {
    val full get() = level != "views"
    fun total(key: String) = totals[key]?.toInt() ?: 0
}

// ---- Inbox ----

@Serializable
data class NoteDto(
    @SerialName("_id") val id: String,
    val type: String = "",
    val title: String = "",
    val body: String? = null,
    val link: String? = null,
    val businessId: String? = null,
    val readAt: String? = null,
    val createdAt: String? = null,
)

@Serializable data class CountDto(val count: Int = 0)
@Serializable data class MarkReadBody(val ids: List<String>? = null)

// ---- Promotions ----

@Serializable data class PromotionPriceDto(val unit: String, val price: Double = 0.0, val hours: Int = 0)

@Serializable
data class PromotionProductDto(
    val key: String,
    val name: String = "",
    val description: String? = null,
    val prices: List<PromotionPriceDto> = emptyList(),
    val scope: String = "site",
    val slots: Int = 0,
    val minVerificationLevel: Int = 2,
    val approvalRequired: Boolean = false,
    val active: Boolean = true,
    val sortOrder: Int = 0,
)

@Serializable
data class BookingDto(
    @SerialName("_id") val id: String,
    /** The offer with its title, or only its id */
    val offerId: JsonElement? = null,
    val productKey: String = "",
    val startsAt: String? = null,
    val endsAt: String? = null,
    val price: Double = 0.0,
    val status: String = "",
    val source: String = "purchase",
)

@Serializable data class CreditsDto(val allowance: Int = 0, val used: Int = 0, val left: Int = 0)
@Serializable data class PromotionPlaceDto(val town: String? = null, val postcodeArea: String? = null, val categories: List<String> = emptyList())

@Serializable
data class PromotionsDto(
    val items: List<BookingDto> = emptyList(),
    val products: List<PromotionProductDto> = emptyList(),
    val credits: CreditsDto = CreditsDto(),
    val business: PromotionPlaceDto = PromotionPlaceDto(),
)

@Serializable data class PriceDto(val amount: Double = 0.0, val vat: Double = 0.0, val total: Double = 0.0, val vatRatePercent: Double = 20.0, val inclusive: Boolean = false)

@Serializable
data class AvailabilityDto(
    val available: Boolean = false,
    val used: Int = 0,
    val slots: Int = 0,
    val startsAt: String? = null,
    val endsAt: String? = null,
    val price: PriceDto = PriceDto(),
    val nextFreeDate: String? = null,
)

/** A payment to make on Stripe's page ([url]), or something that is done already. */
@Serializable data class PayDto(val mode: String = "", val url: String? = null)

// ---- Plan and billing ----

@Serializable
data class PlanDto(
    val key: String,
    val name: String = "",
    val monthlyPrice: Double = 0.0,
    val annualPrice: Double = 0.0,
    val vatRatePercent: Double? = null,
    val pricesIncludeVat: Boolean = false,
    val trialDays: Int = 0,
    val features: List<String> = emptyList(),
    val badgeText: String? = null,
    val sortOrder: Int = 0,
)

@Serializable
data class PaymentDto(
    @SerialName("_id") val id: String,
    val description: String = "",
    val total: Double = 0.0,
    val status: String = "",
    val number: String? = null,
    val pdfUrl: String? = null,
    val hostedUrl: String? = null,
    val paidAt: String? = null,
    val createdAt: String? = null,
)

@Serializable data class BillingBusinessDto(val hasStripeCustomer: Boolean = false, val plannedPlanKey: String? = null)
@Serializable data class PlanNameDto(val key: String = "free", val name: String = "Free")

@Serializable
data class BillingDto(
    /** False until the takeaway is verified */
    val canBuy: Boolean = false,
    val plan: PlanNameDto = PlanNameDto(),
    val subscription: SubscriptionDto? = null,
    val plans: List<PlanDto> = emptyList(),
    val payments: List<PaymentDto> = emptyList(),
    val stripeEnabled: Boolean = false,
    val business: BillingBusinessDto = BillingBusinessDto(),
)

@Serializable data class CheckoutBody(val planKey: String, val interval: String, val couponCode: String? = null)
@Serializable data class CouponBody(val code: String, val planKey: String, val interval: String)

@Serializable
data class CouponDto(
    val code: String = "",
    val description: String? = null,
    val percentOff: Double? = null,
    val amountOff: Double? = null,
    /** once | repeating | forever */
    val duration: String = "once",
    val durationInMonths: Int? = null,
    val firstPayment: PriceDto = PriceDto(),
)

// ---- Extras ----

@Serializable
data class AddonProductDto(
    val key: String,
    /** alert | service | enquiry */
    val kind: String = "",
    val name: String = "",
    val description: String = "",
    /** alert | one-off | month */
    val per: String = "",
    val price: PriceDto = PriceDto(),
    val test: Boolean = false,
)

@Serializable data class AddonOfferDto(@SerialName("_id") val id: String, val title: String = "")

/** What an alert brought in. */
@Serializable data class AlertResultsDto(val opened: Int = 0, val orderClicks: Int = 0, val callClicks: Int = 0)

@Serializable
data class AddonOrderDto(
    @SerialName("_id") val id: String,
    val productKey: String = "",
    val kind: String = "",
    val name: String = "",
    val status: String = "",
    val offerId: AddonOfferDto? = null,
    val brief: String? = null,
    val sendAt: String? = null,
    val area: String? = null,
    val sentPush: Int = 0,
    val sentEmail: Int = 0,
    val results: AlertResultsDto? = null,
    val ownerSent: String? = null,
    val cancelReason: String? = null,
    val refundDueAt: String? = null,
    val refundedAt: String? = null,
    val createdAt: String? = null,
)

@Serializable data class AreaReachDto(val area: String, val reach: Int = 0)

@Serializable
data class AlertRulesDto(
    /** Enough people said yes nearby to sell one */
    val enough: Boolean = false,
    val reach: Int? = null,
    val areas: List<AreaReachDto> = emptyList(),
    val minReach: Int = 0,
    val radiusMiles: Double = 0.0,
    val perWeek: Int = 0,
    val fromHour: Int = 9,
    val untilHour: Int = 21,
    val bookAheadDays: Int = 14,
    val approval: Boolean = false,
    val test: Boolean = false,
)

@Serializable
data class FoodbellSaleDto(
    val name: String = "",
    val description: String = "",
    val per: String = "",
    val price: PriceDto = PriceDto(),
    val setupTerms: String? = null,
    val agreement: String = "",
)

@Serializable data class AddonBusinessDto(val verified: Boolean = false, val live: Boolean = false, val phone: String? = null)

@Serializable
data class AddonsDto(
    val products: List<AddonProductDto> = emptyList(),
    val orders: List<AddonOrderDto> = emptyList(),
    val offers: List<AddonOfferDto> = emptyList(),
    val alert: AlertRulesDto = AlertRulesDto(),
    val foodbell: FoodbellSaleDto? = null,
    val business: AddonBusinessDto = AddonBusinessDto(),
)

// ---- Foodbell connection ----

@Serializable
data class FoodbellConnectionDto(
    val domain: String? = null,
    val status: String = "",
    val lastSyncAt: String? = null,
    val lastSyncError: String? = null,
)

@Serializable data class FoodbellOrdersDto(val orders: Int = 0, val revenue: Double = 0.0)
@Serializable data class FoodbellOfferDto(@SerialName("_id") val id: String, val title: String = "", val status: String = "")

@Serializable
data class FoodbellDto(
    val configured: Boolean = false,
    val connection: FoodbellConnectionDto? = null,
    val offers: List<FoodbellOfferDto> = emptyList(),
    val last30Days: FoodbellOrdersDto = FoodbellOrdersDto(),
) {
    val connected get() = connection?.status == "connected"
}

// ---- Customer reports ----

@Serializable data class ReportOfferDto(@SerialName("_id") val id: String, val title: String = "", val status: String = "")
@Serializable data class ReportReasonDto(val label: String = "", val count: Int = 0)
@Serializable data class ReportReplyDto(val message: String = "", val at: String? = null)
@Serializable data class AppealDto(val message: String = "", val at: String? = null, val status: String = "", val response: String? = null)

@Serializable
data class ReportCaseDto(
    @SerialName("_id") val id: String,
    val offer: ReportOfferDto? = null,
    val status: String = "",
    val reportCount: Int = 0,
    val reasons: List<ReportReasonDto> = emptyList(),
    val decisionReason: String? = null,
    val decisionNote: String? = null,
    val decidedAt: String? = null,
    val infoMessage: String? = null,
    val infoDeadline: String? = null,
    val businessReplies: List<ReportReplyDto> = emptyList(),
    val appeal: AppealDto? = null,
    val canAppeal: Boolean = false,
    val canReply: Boolean = false,
)

@Serializable data class MessageBody(val message: String)

// ---- Support ----

@Serializable data class NewTicketBody(val topic: String, val subject: String, val message: String, val businessId: String? = null)
@Serializable data class NewTicketDto(@SerialName("_id") val id: String, val number: String = "")
@Serializable data class TicketReplyBody(val body: String)
@Serializable data class TicketMessageDto(@SerialName("_id") val id: String = "", val from: String = "", val name: String = "", val body: String = "", val createdAt: String? = null)

@Serializable
data class TicketDto(
    @SerialName("_id") val id: String,
    val number: String = "",
    val subject: String = "",
    val status: String = "",
    val updatedAt: String? = null,
    val messages: List<TicketMessageDto> = emptyList(),
)

// ---- Claims ----

@Serializable data class ClaimBody(val businessId: String)
@Serializable data class ChannelBody(val channel: String)
@Serializable data class SiteMethodBody(val method: String)
@Serializable data class FhrsBody(val fhrsId: String)

@Serializable
data class NewBusinessDto(
    val name: String,
    val address: String,
    val town: String,
    val postcode: String,
    val phone: String,
    val website: String? = null,
    val categories: List<String>? = null,
)

@Serializable data class NewBusinessBody(val business: NewBusinessDto, val confirmNotDuplicate: Boolean = false)

@Serializable
data class MyClaimDto(
    @SerialName("_id") val id: String,
    val status: String = "",
    val kind: String = "",
    val business: BusinessDto? = null,
    val createdAt: String? = null,
) {
    val open get() = status in OPEN

    companion object {
        val OPEN = setOf("draft", "pending", "info_requested", "disputed")
    }
}

@Serializable
data class PhoneCheckDto(
    val phoneHint: String? = null,
    /** False for a landline: many can't get texts, so the call is offered first */
    val canText: Boolean = true,
    val sentAt: String? = null,
    val attemptsLeft: Int = 0,
    val sendsLeft: Int = 0,
    val passedAt: String? = null,
)

@Serializable
data class DomainCheckDto(
    val domain: String? = null,
    val email: String? = null,
    val passedAt: String? = null,
    val lastError: String? = null,
    val metaTag: String? = null,
)

@Serializable
data class FhrsMatchDto(val fhrsId: String = "", val name: String = "", val nameMatches: Boolean = false, val postcodeMatches: Boolean = false)

@Serializable data class FhrsResultDto(val fhrsId: String, val name: String = "", val address: String = "", val postcode: String? = null, val rating: String? = null)
@Serializable data class DocumentDto(@SerialName("_id") val id: String, val type: String = "", val originalName: String? = null, val status: String = "")

@Serializable
data class EvidenceDto(
    val phone: Boolean = false,
    val domain: Boolean = false,
    val fhrs: Boolean = false,
    val documents: Int = 0,
    val shopPhoto: Boolean = false,
    val canSubmit: Boolean = false,
)

@Serializable data class ClaimMessageDto(@SerialName("_id") val id: String = "", val from: String = "", val body: String = "", val createdAt: String? = null)

/** One claim as the person who made it sees it (GET /claims/:id). */
@Serializable
data class ClaimDto(
    @SerialName("_id") val id: String,
    val status: String = "draft",
    val kind: String = "existing",
    val business: BusinessDto,
    val phoneOtpPassed: Boolean = false,
    val phoneCheck: PhoneCheckDto = PhoneCheckDto(),
    val domainCheckPassed: Boolean = false,
    val domainCheck: DomainCheckDto = DomainCheckDto(),
    val fhrsMatch: Boolean = false,
    val fhrs: FhrsMatchDto? = null,
    val shopPhotoCode: String? = null,
    val documents: List<DocumentDto> = emptyList(),
    val evidence: EvidenceDto = EvidenceDto(),
    val messages: List<ClaimMessageDto> = emptyList(),
    val notes: String? = null,
    val submittedAt: String? = null,
) {
    val editable get() = status in MyClaimDto.OPEN
}

// ---- This phone ----

@Serializable
data class RegisterDeviceBody(
    val installationId: String,
    val previousInstallationId: String? = null,
    val appVersion: String,
    val device: String,
    val app: String = "business",
)

@Serializable data class RegisteredDeviceDto(val linked: Boolean = false, val pushEnabled: Boolean = false)
@Serializable data class ForgetDeviceBody(val installationId: String)

// ---- Helpers ----

fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull
fun JsonObject.number(key: String): Int = (this[key] as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull()?.toInt() ?: 0

/** Lists of possible matches come inside an error body. */
fun JsonObject.list(key: String): List<JsonObject> = (this[key] as? JsonArray)?.mapNotNull { it as? JsonObject }.orEmpty()
