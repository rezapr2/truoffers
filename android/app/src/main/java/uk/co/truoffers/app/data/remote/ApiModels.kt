package uk.co.truoffers.app.data.remote

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

// The JSON the TruOffers API sends (backend/src). Every field has a default: the app ignores fields it doesn't know and
// copes with ones that are missing, so an API change can't crash it.

@Serializable
data class ReviewsDto(val provider: String? = null, val rating: Double = 0.0, val count: Int = 0)

@Serializable
data class CategoryDto(
    @SerialName("_id") val id: String = "",
    val name: String = "",
    val slug: String = "",
    val businessCount: Int = 0,
    val liveOfferCount: Int? = null,
)

@Serializable
data class GeoPointDto(val type: String = "Point", val coordinates: List<Double> = emptyList())

/** Hours on one date (YYYY-MM-DD, UK) in place of the usual ones. */
@Serializable
data class HolidayHoursDto(val date: String = "", val hours: String = "")

/** A takeaway as offers, search and its own page send it. `categories` are objects or bare ids depending on the endpoint. */
@Serializable
data class BusinessDto(
    @SerialName("_id") val id: String = "",
    val name: String = "",
    val slug: String = "",
    val description: String? = null,
    val town: String? = null,
    /** The city its address ends with, when the town is part of one. Only its own page and an offer's send it. */
    val city: String? = null,
    val postcode: String? = null,
    val postcodeArea: String? = null,
    val address: String? = null,
    val phone: String? = null,
    val website: String? = null,
    val orderUrl: String? = null,
    val verificationLevel: Int = 0,
    val claimState: String? = null,
    val isFoodbellClient: Boolean = false,
    val reviews: ReviewsDto? = null,
    val logoUrl: String? = null,
    val coverUrl: String? = null,
    val photos: List<String> = emptyList(),
    val openingHours: Map<String, String?>? = null,
    val holidayHours: List<HolidayHoursDto>? = null,
    val categories: List<JsonElement> = emptyList(),
    val distanceMiles: Double? = null,
    val location: GeoPointDto? = null,
    val locationAccuracy: String? = null,
    val activeOfferCount: Int = 0,
    val followerCount: Int = 0,
    val delivery: Boolean? = null,
    val collection: Boolean? = null,
    val minOrder: Double? = null,
    val fhrsRating: String? = null,
    val fhrsRatingDate: String? = null,
    val fhrsScheme: String? = null,
    val status: String? = null,
)

@Serializable
data class OfferDto(
    @SerialName("_id") val id: String = "",
    val title: String = "",
    val description: String? = null,
    val discountType: String = "custom",
    val value: Double = 0.0,
    val displayLabel: String = "",
    val promotionalPrice: Double? = null,
    val minOrder: Double = 0.0,
    val redemptionType: String = "direct_link",
    val code: String? = null,
    val redemptionUrl: String? = null,
    val terms: String? = null,
    val excludedItems: List<String> = emptyList(),
    val imageUrl: String? = null,
    val collection: Boolean = true,
    val delivery: Boolean = true,
    val newCustomersOnly: Boolean? = null,
    val freeItem: String? = null,
    val requiredSpend: Double? = null,
    val startsAt: String? = null,
    val endsAt: String? = null,
    val eligibleWeekdays: List<String>? = null,
    val dailyStartTime: String? = null,
    val dailyEndTime: String? = null,
    val maxRedemptions: Int = 0,
    val redemptionCount: Int = 0,
    val createdAt: String? = null,
    val publishedAt: String? = null,
    val promoted: Boolean = false,
    /** Marked Featured by an admin. */
    val featured: Boolean = false,
    val slug: String? = null,
    /** Search results carry the takeaway here, with its distance. */
    val business: BusinessDto? = null,
    /** Elsewhere the takeaway is populated in businessId; in search results it's the bare id. */
    val businessId: JsonElement? = null,
    /** "checking": an imported offer hidden while a recheck confirms it is still running. */
    val availability: String? = null,
)

@Serializable
data class SearchResultDto(
    val offers: List<OfferDto> = emptyList(),
    val businesses: List<BusinessDto> = emptyList(),
    val searchedArea: String? = null,
    val count: Int = 0,
)

@Serializable
data class BusinessPageDto(
    val business: BusinessDto = BusinessDto(),
    val offers: List<OfferDto> = emptyList(),
    val checkingAvailability: Int = 0,
)

@Serializable
data class SuggestTownDto(val name: String = "", val area: String? = null)

@Serializable
data class SuggestTakeawayDto(val name: String = "", val slug: String = "", val town: String? = null, val area: String? = null)

@Serializable
data class SuggestDto(
    val postcodes: List<String> = emptyList(),
    val towns: List<SuggestTownDto> = emptyList(),
    val takeaways: List<SuggestTakeawayDto> = emptyList(),
)

@Serializable
data class PlaceDto(
    val postcode: String? = null,
    val area: String = "",
    val town: String? = null,
    val lat: Double = 0.0,
    val lng: Double = 0.0,
    val label: String = "",
)

@Serializable
data class UserDto(
    val id: String = "",
    val name: String = "",
    val email: String = "",
    val role: String = "customer",
    val postcode: String? = null,
    val offerAlerts: Boolean = true,
    val marketingEmails: Boolean = false,
    /** Said yes to alerts that takeaways nearby pay for; off unless the account says so. */
    val localDeals: Boolean = false,
    val savedOffers: List<String> = emptyList(),
    val followedBusinesses: List<String> = emptyList(),
)

@Serializable
data class SessionDto(val accessToken: String = "", val user: UserDto = UserDto())

@Serializable
data class StartLoginBody(val email: String, val marketingEmails: Boolean = false)

@Serializable
data class StartLoginDto(val sent: Boolean = false, val resendAfterSeconds: Int = 30, val devCode: String? = null)

@Serializable
data class VerifyLoginBody(val email: String, val code: String)

@Serializable
data class UpdateMeBody(
    val name: String? = null,
    val offerAlerts: Boolean? = null,
    val marketingEmails: Boolean? = null,
    val localDeals: Boolean? = null,
    val localDealsWording: String? = null,
    val postcode: String? = null,
)

/** What a customer is asked before any paid alert. [wording] goes back with a yes, so the account keeps what they were shown. */
@Serializable
data class DealsQuestionDto(val question: String, val details: String, val perWeek: Int = 0, val wording: String)

@Serializable
data class DeleteMeBody(val confirm: String = "DELETE")

@Serializable
data class FollowBody(val businessId: String)

@Serializable
data class FollowResultDto(val following: Boolean = false, val followedBusinesses: List<String> = emptyList())

@Serializable
data class SaveOfferBody(val offerId: String)

@Serializable
data class SaveResultDto(val saved: Boolean = false, val savedOffers: List<String> = emptyList())

@Serializable
data class SavedDto(val offers: List<OfferDto> = emptyList(), val businesses: List<BusinessDto> = emptyList())

@Serializable
data class RedeemBody(val channel: String, val sessionId: String? = null)

@Serializable
data class RegisterDeviceBody(
    /** The app's Firebase installation ID, which FCM sends to. */
    val installationId: String,
    val previousInstallationId: String? = null,
    val platform: String = "android",
    val lat: Double? = null,
    val lng: Double? = null,
    val area: String? = null,
    val radiusMiles: Int,
    val cuisines: List<String>,
    val nearbyAlerts: Boolean,
    val followAlerts: Boolean,
    val appVersion: String,
    val device: String,
)

@Serializable
data class RegisterDeviceDto(val registered: Boolean = false, val linked: Boolean = false, val pushEnabled: Boolean = false)

@Serializable
data class ForgetDeviceBody(val installationId: String)

@Serializable
data class EventBody(
    val eventName: String,
    val offerId: String? = null,
    val businessId: String? = null,
    val postcodeArea: String? = null,
    val metadata: JsonObject? = null,
)

@Serializable
data class EventBatchBody(val events: List<EventBody>)
