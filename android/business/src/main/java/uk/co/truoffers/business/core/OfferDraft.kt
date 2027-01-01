package uk.co.truoffers.business.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.add
import uk.co.truoffers.business.data.remote.OfferDto
import java.time.LocalDate

enum class DealType(val api: String, val label: String, val sign: String) {
    PERCENT("percent", "% off", "%"),
    POUNDS("fixed", "£ off", "£"),
    TWO_FOR_ONE("bogof", "2-for-1", "2×"),
    FREEBIE("free_item", "Freebie", "0"),
    MEAL("meal_deal", "Meal deal", "+"),
    OTHER("custom", "Other", "?"),
    ;

    companion object {
        fun of(api: String) = entries.firstOrNull { it.api == api } ?: OTHER
    }
}

enum class ClaimedBy(val api: String, val label: String, val hint: String) {
    ORDER_ONLINE("direct_link", "Order online", "Opens your ordering page"),
    PHONE("phone", "Call the shop", "They mention TruOffers"),
    IN_STORE("show_in_store", "Show in store", "They show their phone"),
    CODE("code", "Coupon code", "They copy it to order or call"),
    ;

    companion object {
        fun of(api: String) = entries.firstOrNull { it.api == api } ?: ORDER_ONLINE
    }
}

/** The steps of posting an offer, in order. */
enum class PostStep { TYPE, DEAL, DETAILS, CLAIM, WHEN, REVIEW }

@Serializable
data class MealItem(val quantity: Int, val name: String)

val DAYS = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")
private val DAY_NAMES = mapOf("mon" to "Mon", "tue" to "Tue", "wed" to "Wed", "thu" to "Thu", "fri" to "Fri", "sat" to "Sat", "sun" to "Sun")

/** What the quick picks call things: lower case inside a sentence, unlike a brand name an owner types. */
val FREEBIES = listOf("Naan bread", "Poppadoms", "Pilau rice", "Chips", "Garlic bread", "Soft drink")
const val WHOLE_ORDER = "Whole order"

private const val TITLE_MAX = 120
const val BADGE_MAX = 40

/** The API wants a title for a draft too. */
private const val UNTITLED = "Untitled offer"

/**
 * An offer being written. [title], [description], [terms] and [badge] are null while the app writes them from the deal;
 * once the owner types their own, those stay.
 *
 * Some answers have no field of their own in the API (how many to buy and get, which one is free, how many each, what is
 * in a meal, its usual price, how many it feeds): they go into the words customers read, which the owner sees and can
 * change on the next step.
 */
@Serializable
data class OfferDraft(
    /** Set when it already exists: a saved draft, or an offer being changed */
    val offerId: String? = null,
    val wasStatus: String? = null,

    val type: DealType = DealType.PERCENT,
    val percent: Double = 20.0,
    val pounds: Double = 5.0,
    /** What the discount is off, which items are two for one, or what is free. Blank: the whole order */
    val item: String = "",
    val maxDiscount: Double? = null,
    val minOrder: Double = 0.0,
    val buy: Int = 1,
    val get: Int = 1,
    val cheaperOneFree: Boolean = true,
    /** The price of a meal deal, of one of a two-for-one, or of any other deal that has one */
    val price: Double? = null,
    /** How many freebies an order gets; 0 for no limit */
    val perOrder: Int = 1,
    val meal: List<MealItem> = emptyList(),
    val usualPrice: Double? = null,
    val feeds: Int? = null,
    val ownWords: String = "",
    /** A kind of deal the website or Foodbell has and this app doesn't ("free_delivery"), and its value: they stay as they are */
    val otherKind: String? = null,
    val otherValue: Double = 0.0,

    val title: String? = null,
    val description: String? = null,
    val terms: String? = null,
    val badge: String? = null,
    val imageUrl: String? = null,
    val collection: Boolean = true,
    val delivery: Boolean = true,
    val newCustomersOnly: Boolean = false,

    val claimedBy: ClaimedBy = ClaimedBy.ORDER_ONLINE,
    val code: String = "",
    /** An ordering page for this offer only; otherwise the takeaway's own */
    val orderLink: String = "",

    val days: Set<String> = DAYS.toSet(),
    val from: String? = null,
    val until: String? = null,
    val endsOn: String? = null,
    /** The exact end the offer already had, kept until another day is picked */
    val endsAt: String? = null,
    val keepRunning: Boolean = true,
    val startsOn: String? = null,
    val cap: Int = 0,
) {
    /** In an offer's words; the amount off, or the meal deal's price. */
    private val value: Double
        get() = when (type) {
            DealType.PERCENT -> percent
            DealType.POUNDS -> pounds
            DealType.MEAL -> price ?: 0.0
            DealType.OTHER -> otherValue
            else -> 0.0
        }

    private val minOrderWords get() = if (minOrder > 0) " when you spend ${pounds(minOrder)}" else ""

    val autoTitle: String
        get() {
            val thing = item.trim()
            val words = when (type) {
                DealType.PERCENT, DealType.POUNDS -> {
                    val off = if (type == DealType.PERCENT) "${plainNumber(percent)}% off" else "${pounds(pounds)} off"
                    when {
                        thing.isNotEmpty() -> "$off ${inSentence(thing)}$minOrderWords"
                        minOrder > 0 -> "$off orders over ${pounds(minOrder)}"
                        else -> "$off your order"
                    }
                }
                DealType.TWO_FOR_ONE -> {
                    val deal = if (buy == 1 && get == 1) "2-for-1" else "Buy $buy get $get free"
                    "$deal${if (thing.isEmpty()) "" else " on ${inSentence(thing)}"}$minOrderWords"
                }
                DealType.FREEBIE -> if (thing.isEmpty()) "" else "Free ${inSentence(thing)}$minOrderWords"
                DealType.MEAL -> {
                    val inIt = listed(meal.filter { it.name.isNotBlank() }.map { if (it.quantity == 1) inSentence(it.name.trim()) else "${it.quantity} ${inSentence(it.name.trim())}" })
                    val deal = inIt.replaceFirstChar { it.uppercase() }
                    if (deal.isEmpty()) "" else "$deal${price?.let { " for ${pounds(it)}" }.orEmpty()}"
                }
                DealType.OTHER -> ownWords.trim()
            }
            return words.take(TITLE_MAX)
        }

    val autoDescription: String
        get() = if (type != DealType.MEAL) "" else listOfNotNull(
            feeds?.let { if (it == 1) "Feeds 1 person." else "Feeds $it people." },
            usualPrice?.let { "Usually ${pounds(it)}." },
        ).joinToString(" ")

    val autoTerms: String
        get() = when (type) {
            DealType.TWO_FOR_ONE -> if (cheaperOneFree) "The cheaper one is free." else "Both must be the same."
            DealType.FREEBIE -> if (perOrder > 0) "$perOrder per order." else ""
            else -> ""
        }

    /** The same words the API and the website put on the coupon (autoLabel in the website's OfferEditor). */
    val autoBadge: String
        get() = when (type) {
            DealType.PERCENT -> "${plainNumber(percent)}% off"
            DealType.POUNDS -> "£${plainNumber(pounds)} off"
            DealType.TWO_FOR_ONE -> "Buy $buy Get $get Free"
            DealType.FREEBIE -> "Freebie"
            DealType.MEAL -> price?.let { "Deal £${plainNumber(it)}" } ?: "Meal deal"
            DealType.OTHER -> "Special offer"
        }

    val shownTitle get() = title ?: autoTitle
    val shownDescription get() = description ?: autoDescription
    val shownTerms get() = terms ?: autoTerms
    val shownBadge get() = badge?.takeIf { it.isNotBlank() } ?: autoBadge

    /** Changing one that customers can see, or that is waiting to be checked. */
    val alreadyPosted get() = wasStatus in setOf("active", "scheduled", "pending", "revision_pending", "paused")

    /** What is missing on a step, in words, or null when it is done. */
    fun problem(step: PostStep, shopOrderLink: String?, today: LocalDate = ukToday()): String? = when (step) {
        PostStep.TYPE, PostStep.REVIEW -> null
        PostStep.DEAL -> when (type) {
            DealType.PERCENT -> "Pick how much comes off".takeIf { percent <= 0 || percent > 100 }
            DealType.POUNDS -> "Pick how much comes off".takeIf { pounds <= 0 }
            DealType.TWO_FOR_ONE -> "Say which items it’s on".takeIf { item.isBlank() && title == null }
            DealType.FREEBIE -> "Say what’s free, e.g. naan bread".takeIf { item.isBlank() && title == null }
            DealType.MEAL -> when {
                meal.none { it.name.isNotBlank() } && title == null -> "Add what’s in the deal"
                (price ?: 0.0) <= 0 -> "Add the price"
                else -> null
            }
            DealType.OTHER -> "Tell customers what the deal is".takeIf { shownTitle.length < 4 }
        }
        PostStep.DETAILS -> when {
            shownTitle.trim().length < 4 -> "Give it a title of at least 4 letters"
            !collection && !delivery -> "Choose collection, delivery or both"
            else -> null
        }
        PostStep.CLAIM -> when {
            claimedBy == ClaimedBy.CODE && code.isBlank() -> "Add the code"
            claimedBy == ClaimedBy.ORDER_ONLINE && orderLink.isBlank() && shopOrderLink.isNullOrBlank() -> "Add the link to your ordering page"
            else -> null
        }
        PostStep.WHEN -> {
            val end = parseDay(endsOn)
            val start = parseDay(startsOn)
            when {
                days.isEmpty() -> "Pick at least one day"
                (from == null) != (until == null) -> "Set both times, or neither"
                !keepRunning && end == null -> "Pick the last day, or keep it running"
                !keepRunning && end != null && end.isBefore(today) -> "That last day has gone"
                !keepRunning && end != null && start != null && end.isBefore(start) -> "It can’t end before it starts"
                else -> null
            }
        }
    }

    /** The first step with something missing. */
    fun firstProblem(shopOrderLink: String?, today: LocalDate = ukToday()): Pair<PostStep, String>? =
        PostStep.entries.firstNotNullOfOrNull { step -> problem(step, shopOrderLink, today)?.let { step to it } }

    /** What the API is sent. Nulls are written out: they take off an end, a price or times set before. */
    fun toBody(submit: Boolean, today: LocalDate = ukToday()): JsonObject = buildJsonObject {
        put("title", shownTitle.trim().take(TITLE_MAX).let { if (!submit && it.length < 4) UNTITLED else it })
        put("description", shownDescription.trim())
        put("discountType", if (type == DealType.OTHER) otherKind ?: type.api else type.api)
        put("value", value)
        put("promotionalPrice", if (type == DealType.PERCENT || type == DealType.POUNDS || type == DealType.FREEBIE) null else price)
        put("item", item.trim().take(60))
        put("maxDiscount", if (type == DealType.PERCENT) maxDiscount else null)
        put("displayLabel", shownBadge.take(BADGE_MAX))
        put("minOrder", minOrder)
        // A draft can wait for its code; the API can't
        put("redemptionType", if (!submit && claimedBy == ClaimedBy.CODE && code.isBlank()) ClaimedBy.ORDER_ONLINE.api else claimedBy.api)
        if (claimedBy == ClaimedBy.CODE && code.isNotBlank()) put("code", code.trim())
        if (claimedBy == ClaimedBy.ORDER_ONLINE && orderLink.isNotBlank()) put("redemptionUrl", orderLink.trim())
        put("terms", shownTerms.trim())
        put("imageUrl", imageUrl.orEmpty())
        when {
            startsOn != null -> put("startsAt", startsOn)
            // One that was waiting for its day, and now starts straight away
            wasStatus == "scheduled" -> put("startsAt", today.toString())
        }
        // A calendar day ends at 23:59 UK time
        put("endsAt", if (keepRunning) null else endsAt ?: endsOn)
        putJsonArray("eligibleWeekdays") { if (days.size < DAYS.size) DAYS.filter { it in days }.forEach { add(it) } }
        put("dailyStartTime", from.takeIf { until != null })
        put("dailyEndTime", until.takeIf { from != null })
        put("maxRedemptions", cap)
        put("delivery", delivery)
        put("collection", collection)
        put("newCustomersOnly", newCustomersOnly)
        put("submit", submit)
    }

    private fun kotlinx.serialization.json.JsonObjectBuilder.put(key: String, value: String?) {
        if (value == null) put(key, JsonNull) else put(key, kotlinx.serialization.json.JsonPrimitive(value))
    }

    private fun kotlinx.serialization.json.JsonObjectBuilder.put(key: String, value: Double?) {
        if (value == null) put(key, JsonNull) else put(key, kotlinx.serialization.json.JsonPrimitive(value))
    }

    companion object {
        /** An offer the API has, to carry on with or change. Words that are what the app would write stay the app's. */
        fun from(offer: OfferDto, today: LocalDate = ukToday()): OfferDraft {
            val type = DealType.of(offer.discountType)
            val end = ukTime(offer.endsAt)?.toLocalDate()
            val start = ukTime(offer.startsAt)?.toLocalDate()?.takeIf { it.isAfter(today) }
            val counts = Regex("""[Bb]uy (\d+) [Gg]et (\d+)""").find(offer.displayLabel)?.destructured
            val draft = OfferDraft(
                offerId = offer.id,
                wasStatus = offer.status,
                type = type,
                percent = offer.value.takeIf { type == DealType.PERCENT && it > 0 } ?: 20.0,
                pounds = offer.value.takeIf { type == DealType.POUNDS && it > 0 } ?: 5.0,
                item = offer.item.orEmpty(),
                maxDiscount = offer.maxDiscount?.takeIf { it > 0 },
                minOrder = offer.minOrder,
                buy = counts?.component1()?.toIntOrNull() ?: 1,
                get = counts?.component2()?.toIntOrNull() ?: 1,
                cheaperOneFree = offer.terms?.contains("must be the same") != true,
                price = offer.promotionalPrice?.takeIf { it > 0 } ?: offer.value.takeIf { type == DealType.MEAL && it > 0 },
                perOrder = Regex("""(\d+) per order""").find(offer.terms.orEmpty())?.groupValues?.get(1)?.toIntOrNull() ?: if (type == DealType.FREEBIE && offer.terms.isNullOrBlank()) 0 else 1,
                feeds = Regex("""Feeds (\d+)""").find(offer.description.orEmpty())?.groupValues?.get(1)?.toIntOrNull(),
                usualPrice = Regex("""Usually £([\d.]+\d)""").find(offer.description.orEmpty())?.groupValues?.get(1)?.toDoubleOrNull(),
                ownWords = if (type == DealType.OTHER && offer.title != UNTITLED) offer.title else "",
                otherKind = offer.discountType.takeIf { type == DealType.OTHER && it != DealType.OTHER.api },
                otherValue = offer.value.takeIf { type == DealType.OTHER } ?: 0.0,
                title = offer.title.takeIf { it != UNTITLED },
                description = offer.description.orEmpty(),
                terms = offer.terms.orEmpty(),
                badge = offer.displayLabel,
                imageUrl = offer.imageUrl?.takeIf { it.isNotBlank() },
                collection = offer.collection,
                delivery = offer.delivery,
                newCustomersOnly = offer.newCustomersOnly,
                claimedBy = ClaimedBy.of(offer.redemptionType),
                code = offer.code.orEmpty(),
                orderLink = offer.redemptionUrl.orEmpty(),
                days = offer.eligibleWeekdays.toSet().ifEmpty { DAYS.toSet() },
                from = offer.dailyStartTime,
                until = offer.dailyEndTime,
                endsOn = end?.toString(),
                endsAt = offer.endsAt,
                keepRunning = end == null,
                startsOn = start?.toString(),
                cap = offer.maxRedemptions,
            )
            return draft.copy(
                title = draft.title.takeIf { it != draft.autoTitle },
                description = draft.description.takeIf { it != draft.autoDescription },
                terms = draft.terms.takeIf { it != draft.autoTerms },
                badge = draft.badge.takeIf { it != draft.autoBadge },
            )
        }

        private fun inSentence(thing: String) = if (FREEBIES.any { it.equals(thing, ignoreCase = true) } || thing.startsWith("Any ") || thing.startsWith("All ")) thing.replaceFirstChar { it.lowercase() } else thing
    }
}

/** "Every day", "Weekends", "Mon to Wed", "Mon, Wed and Fri". */
fun daysWords(days: Collection<String>): String {
    val on = DAYS.filter { it in days }
    val at = on.map { DAYS.indexOf(it) }
    return when {
        on.isEmpty() || on.size == DAYS.size -> "Every day"
        on == DAYS.takeLast(2) -> "Weekends"
        on == DAYS.take(5) -> "Weekdays"
        on.size > 2 && at.last() - at.first() == on.size - 1 -> "${DAY_NAMES[on.first()]} to ${DAY_NAMES[on.last()]}"
        else -> listed(on.map { DAY_NAMES.getValue(it) })
    }
}

/** "Every day, 17:00 to 22:00". */
fun whenWords(days: Collection<String>, from: String?, until: String?): String = daysWords(days) + if (from != null && until != null) ", $from to $until" else ""

/** "Collection and delivery", "Collection only". */
fun channelWords(collection: Boolean, delivery: Boolean): String = when {
    collection && !delivery -> "Collection only"
    delivery && !collection -> "Delivery only"
    else -> "Collection and delivery"
}

/** An offer's place in the app: what customers can see or soon will, what is still being written, and what is over. */
enum class OfferGroup(val label: String) {
    ACTIVE("Active"),
    DRAFTS("Drafts"),
    ENDED("Ended"),
    ;

    companion object {
        fun of(status: String): OfferGroup = when (status) {
            "draft" -> DRAFTS
            "expired", "rejected", "removed" -> ENDED
            else -> ACTIVE
        }
    }
}

/** The offer's status on its badge. */
fun statusLabel(status: String): String = when (status) {
    "active" -> "Live"
    "pending", "revision_pending" -> "Being checked"
    "scheduled" -> "Scheduled"
    "paused" -> "Paused"
    "rejected" -> "Not approved"
    "draft" -> "Draft"
    "expired" -> "Ended"
    "hidden_by_reports" -> "Hidden"
    "possibly_removed", "expiry_review" -> "On hold"
    else -> "Off"
}

/** "Ongoing", "Ends 24 Dec", "Starts Mon 4 Jan", "Ended 3 Dec". */
fun runWords(offer: OfferDto, today: LocalDate = ukToday()): String {
    val start = ukTime(offer.startsAt)?.toLocalDate()
    val end = ukTime(offer.endsAt)?.toLocalDate()
    return when {
        offer.status == "expired" -> if (end != null && !end.isAfter(today)) "Ended ${shortDate(end, today)}" else "Ended"
        offer.status == "scheduled" && start != null -> "Starts ${weekdayDate(start)}"
        end == today -> "Ends today"
        end != null -> "Ends ${shortDate(end, today)}"
        else -> "Ongoing"
    }
}
