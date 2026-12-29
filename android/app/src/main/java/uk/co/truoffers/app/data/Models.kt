package uk.co.truoffers.app.data

import androidx.compose.runtime.Immutable
import kotlinx.serialization.json.JsonObject
import uk.co.truoffers.app.core.HolidayHours
import uk.co.truoffers.app.core.ListedAddress
import uk.co.truoffers.app.core.OfferTimingInput
import uk.co.truoffers.app.core.OpeningTimes
import uk.co.truoffers.app.core.parseInstant
import uk.co.truoffers.app.data.remote.AppJson
import uk.co.truoffers.app.data.remote.BusinessDto
import uk.co.truoffers.app.data.remote.CategoryDto
import uk.co.truoffers.app.data.remote.OfferDto
import uk.co.truoffers.app.data.remote.stringOrNull
import java.time.Instant

@Immutable
data class Cuisine(val id: String, val name: String, val slug: String, val liveOfferCount: Int? = null)

@Immutable
data class Takeaway(
    val id: String,
    val name: String,
    val slug: String,
    val town: String?,
    /** The city its address ends with, when the town is part of one ("Birmingham" for Rednal). */
    val city: String?,
    val postcode: String?,
    val postcodeArea: String?,
    val address: String?,
    val phone: String?,
    val website: String?,
    val orderUrl: String?,
    val verificationLevel: Int,
    val rating: Double?,
    val reviewCount: Int,
    val reviewProvider: String?,
    val logoUrl: String?,
    val coverUrl: String?,
    val photos: List<String>,
    val openingHours: Map<String, String>,
    val holidayHours: List<HolidayHours>,
    val cuisines: List<Cuisine>,
    val distanceMiles: Double?,
    /** [lat, lng] when the postcode itself is known (not just the district). */
    val position: Pair<Double, Double>?,
    val activeOfferCount: Int,
    val followerCount: Int,
    val delivery: Boolean?,
    val collection: Boolean?,
    val description: String?,
    val hygieneRating: String?,
    val hygieneRatingDate: Instant?,
    val hygieneScheme: String?,
    val isFoodbellPartner: Boolean,
) {
    val verified get() = verificationLevel >= 2
    val mainCuisine get() = cuisines.firstOrNull()
    val openingTimes get() = OpeningTimes(openingHours, holidayHours, postcode ?: postcodeArea)
    val listedAddress get() = ListedAddress(address, town, city, postcode)
    val ratingShown get() = rating != null && rating > 0 && reviewCount > 0
}

enum class RedemptionType { CODE, SHOW_IN_STORE, DIRECT_LINK, PHONE;
    companion object {
        fun of(value: String) = when (value) {
            "code" -> CODE
            "show_in_store" -> SHOW_IN_STORE
            "phone" -> PHONE
            else -> DIRECT_LINK
        }
    }
}

@Immutable
data class Offer(
    val id: String,
    val title: String,
    val description: String?,
    val discountType: String,
    val value: Double,
    val displayLabel: String,
    val promotionalPrice: Double?,
    val minOrder: Double,
    val redemptionType: RedemptionType,
    val code: String?,
    val redemptionUrl: String?,
    val terms: String?,
    val excludedItems: List<String>,
    val imageUrl: String?,
    val collection: Boolean,
    val delivery: Boolean,
    val newCustomersOnly: Boolean,
    val freeItem: String?,
    val startsAt: Instant?,
    val endsAt: Instant?,
    val eligibleWeekdays: List<String>,
    val dailyStartTime: String?,
    val dailyEndTime: String?,
    val maxRedemptions: Int,
    val redemptionCount: Int,
    val createdAt: Instant?,
    val promoted: Boolean,
    /** Marked Featured by an admin: a top pick after the paid placements. */
    val featured: Boolean = false,
    val slug: String?,
    val takeawayId: String?,
    val takeaway: Takeaway?,
    /** An imported offer hidden while a recheck confirms it's still running: only the takeaway is known. */
    val checkingAvailability: Boolean,
) {
    val timing get() = OfferTimingInput(startsAt, endsAt, eligibleWeekdays, dailyStartTime, dailyEndTime, maxRedemptions, redemptionCount)

    /** A real photo for the card: the offer's own, else the takeaway's cover or first photo. */
    val photo: String? get() = imageUrl ?: takeaway?.coverUrl ?: takeaway?.photos?.firstOrNull()

    /** Where "Order now" goes: the offer's own link, else the takeaway's ordering site. */
    val orderLink: String? get() = redemptionUrl?.takeIf { it.isNotBlank() } ?: takeaway?.orderUrl?.takeIf { it.isNotBlank() }

    /** The website's page for this offer, for sharing. */
    val webPath: String get() = "/offer/$id" + (slug?.takeIf { it.isNotBlank() }?.let { "-$it" } ?: "")
}

fun CategoryDto.toCuisine() = Cuisine(id = id, name = name, slug = slug, liveOfferCount = liveOfferCount)

fun BusinessDto.toTakeaway(): Takeaway {
    val coords = location?.coordinates
    return Takeaway(
        id = id,
        name = name,
        slug = slug,
        town = town,
        city = city,
        postcode = postcode,
        postcodeArea = postcodeArea,
        address = address,
        phone = phone?.takeIf { it.isNotBlank() },
        website = website?.takeIf { it.isNotBlank() },
        orderUrl = orderUrl?.takeIf { it.isNotBlank() },
        verificationLevel = verificationLevel,
        rating = reviews?.rating,
        reviewCount = reviews?.count ?: 0,
        reviewProvider = reviews?.provider,
        logoUrl = logoUrl,
        coverUrl = coverUrl,
        photos = photos,
        openingHours = openingHours.orEmpty().mapNotNull { (k, v) -> v?.let { k to it } }.toMap(),
        holidayHours = holidayHours.orEmpty().filter { it.date.isNotBlank() && it.hours.isNotBlank() }.map { HolidayHours(it.date, it.hours) },
        cuisines = categories.mapNotNull { element ->
            (element as? JsonObject)?.let { runCatching { AppJson.decodeFromJsonElement(CategoryDto.serializer(), it).toCuisine() }.getOrNull() }
        },
        distanceMiles = distanceMiles,
        position = if (coords != null && coords.size == 2 && locationAccuracy != "district") coords[1] to coords[0] else null,
        activeOfferCount = activeOfferCount,
        followerCount = followerCount,
        delivery = delivery,
        collection = collection,
        description = description?.takeIf { it.isNotBlank() },
        hygieneRating = fhrsRating,
        hygieneRatingDate = parseInstant(fhrsRatingDate),
        hygieneScheme = fhrsScheme,
        isFoodbellPartner = isFoodbellClient,
    )
}

fun OfferDto.toOffer(): Offer {
    val populated = (businessId as? JsonObject)?.let { runCatching { AppJson.decodeFromJsonElement(BusinessDto.serializer(), it) }.getOrNull() }
    val takeaway = (business ?: populated)?.toTakeaway()
    return Offer(
        id = id,
        title = title,
        description = description?.takeIf { it.isNotBlank() },
        discountType = discountType,
        value = value,
        displayLabel = displayLabel.ifBlank { title.take(20) },
        promotionalPrice = promotionalPrice,
        minOrder = minOrder,
        redemptionType = RedemptionType.of(redemptionType),
        code = code?.takeIf { it.isNotBlank() },
        redemptionUrl = redemptionUrl,
        terms = terms?.takeIf { it.isNotBlank() },
        excludedItems = excludedItems,
        imageUrl = imageUrl?.takeIf { it.isNotBlank() },
        collection = collection,
        delivery = delivery,
        newCustomersOnly = newCustomersOnly == true,
        freeItem = freeItem?.takeIf { it.isNotBlank() },
        startsAt = parseInstant(startsAt),
        endsAt = parseInstant(endsAt),
        eligibleWeekdays = eligibleWeekdays.orEmpty(),
        dailyStartTime = dailyStartTime?.takeIf { it.isNotBlank() },
        dailyEndTime = dailyEndTime?.takeIf { it.isNotBlank() },
        maxRedemptions = maxRedemptions,
        redemptionCount = redemptionCount,
        createdAt = parseInstant(publishedAt) ?: parseInstant(createdAt),
        promoted = promoted,
        featured = featured,
        slug = slug,
        takeawayId = takeaway?.id ?: businessId?.stringOrNull(),
        takeaway = takeaway,
        checkingAvailability = availability == "checking",
    )
}

/** Where offers are searched from: a place the visitor chose or their phone's position. */
@Immutable
data class UserLocation(
    val label: String,
    val area: String?,
    val lat: Double,
    val lng: Double,
    val postcode: String? = null,
    val fromDevice: Boolean = false,
)

enum class SortOption(val apiValue: String?, val label: String) {
    RECOMMENDED(null, "Recommended"),
    NEAREST("nearest", "Nearest"),
    DISCOUNT("discount", "Biggest discount"),
    NEWEST("newest", "Newest"),
    ENDING("ending", "Ending soon");

    companion object {
        fun of(name: String?) = entries.firstOrNull { it.name == name } ?: RECOMMENDED
    }
}

/** The visitor's preferences: they shape the offers list and "new offers near you" alerts. */
@Immutable
data class SearchPreferences(
    val cuisines: Set<String> = emptySet(),
    val radiusMiles: Int = 5,
    val delivery: Boolean = false,
    val collection: Boolean = false,
    val verifiedOnly: Boolean = false,
    val sort: SortOption = SortOption.RECOMMENDED,
) {
    /** Filters other than sort and cuisine that narrow the list, for the badge on the filter button. */
    val activeFilterCount get() = listOf(delivery, collection, verifiedOnly, radiusMiles != 5).count { it }
}

@Immutable
data class AlertPreferences(val nearby: Boolean = true, val followed: Boolean = true)

enum class ThemeMode { SYSTEM, LIGHT, DARK }

@Immutable
data class Account(
    val id: String,
    val name: String,
    val email: String,
    val emailAlerts: Boolean,
    val marketingEmails: Boolean,
    /** Said yes to alerts that takeaways nearby pay for. */
    val localDeals: Boolean = false,
    val postcode: String? = null,
)
