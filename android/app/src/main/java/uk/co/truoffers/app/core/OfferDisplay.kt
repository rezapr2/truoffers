package uk.co.truoffers.app.core

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * How offers and takeaways are described, ported from the website (frontend/lib/offer-display.ts, lib/dates.ts) so the
 * app and the site say the same thing. Opening hours and offer days are UK times wherever the phone is.
 */
object UkTime {
    val ZONE: ZoneId = ZoneId.of("Europe/London")
    fun now(instant: Instant): ZonedDateTime = instant.atZone(ZONE)
}

/** The backend's ISO timestamps ("2026-12-14T13:00:00.000Z"); null when missing or unreadable. */
fun parseInstant(iso: String?): Instant? = iso?.let { runCatching { Instant.parse(it) }.getOrNull() }

// en-GB short months, as the website writes them ("Sept", not "Sep")
private val SHORT_MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")
private val WEEK = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")
private val SHORT_DAY = mapOf("mon" to "Mon", "tue" to "Tue", "wed" to "Wed", "thu" to "Thu", "fri" to "Fri", "sat" to "Sat", "sun" to "Sun")
private val LONG_DAY = mapOf("mon" to "Monday", "tue" to "Tuesday", "wed" to "Wednesday", "thu" to "Thursday", "fri" to "Friday", "sat" to "Saturday", "sun" to "Sunday")

/** Opening-hours keys, Monday first. */
val HOURS_DAYS = listOf("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")

private fun DayOfWeek.key(): String = WEEK[value - 1]

/** "25 Sept", or "25 Sept 2029" when it isn't this UK year. */
fun ukDayMonth(instant: Instant, now: Instant): String {
    val date = UkTime.now(instant)
    val sameYear = date.year == UkTime.now(now).year
    return "${date.dayOfMonth} ${SHORT_MONTHS[date.monthValue - 1]}" + if (sameYear) "" else " ${date.year}"
}

/** "Ends Friday" within the coming week, "Ends 31 Dec" further out, "Ends 25 Sept 2029" in another year. */
fun endsLabel(endsAt: Instant, now: Instant): String {
    val days = (endsAt.toEpochMilli() - now.toEpochMilli()) / 86_400_000.0
    return if (days < 6) "Ends ${UkTime.now(endsAt).dayOfWeek.getDisplayName(TextStyle.FULL, Locale.UK)}" else "Ends ${ukDayMonth(endsAt, now)}"
}

/** "Mon–Wed", "Tue", "Mon, Wed, Fri", "Weekends", "Weekdays" ("" for every day). */
fun dayList(days: List<String>): String {
    val sorted = WEEK.filter { it in days }
    if (sorted.size == 7) return ""
    if (sorted == listOf("sat", "sun")) return "Weekends"
    if (sorted == listOf("mon", "tue", "wed", "thu", "fri")) return "Weekdays"
    val idx = sorted.map { WEEK.indexOf(it) }
    val consecutive = idx.withIndex().all { (i, v) -> i == 0 || v == idx[i - 1] + 1 }
    if (consecutive && sorted.size >= 3) return "${SHORT_DAY[sorted.first()]}–${SHORT_DAY[sorted.last()]}"
    return sorted.joinToString(", ") { SHORT_DAY.getValue(it) }
}

private fun toMinutes(hhmm: String): Int {
    val parts = hhmm.replace('.', ':').split(':')
    return (parts.getOrNull(0)?.toIntOrNull() ?: 0) * 60 + (parts.getOrNull(1)?.toIntOrNull() ?: 0)
}

fun hhmm(minutes: Int): String = "%02d:%02d".format((minutes / 60) % 24, minutes % 60)

private val RANGE = Regex("""(\d{1,2}[:.]\d{2})\s*[–—-]\s*(\d{1,2}[:.]\d{2})""")

/** "17:00–23:00", "12:00-14:00, 17:00-23:30", "Open 24 hours" or "Closed" → minute ranges (a close after midnight runs on). */
fun hourRanges(text: String?): List<IntRange>? {
    if (text.isNullOrBlank()) return null
    if (Regex("closed", RegexOption.IGNORE_CASE).containsMatchIn(text)) return emptyList()
    if (Regex("24 ?hours", RegexOption.IGNORE_CASE).containsMatchIn(text)) return listOf(0 until 24 * 60)
    val found = RANGE.findAll(text).map { m ->
        val open = toMinutes(m.groupValues[1])
        var close = toMinutes(m.groupValues[2])
        if (close <= open) close += 24 * 60
        open until close
    }.toList()
    return found.ifEmpty { null }
}

/** Hours on one UK date (YYYY-MM-DD) in place of the usual ones: "12:00–18:00" or "Closed". */
data class HolidayHours(val date: String, val hours: String)

/** The parts of a listing that say when it is open. The postcode, or its district, tells which bank holidays it has. */
data class OpeningTimes(
    val openingHours: Map<String, String> = emptyMap(),
    val holidayHours: List<HolidayHours> = emptyList(),
    val postcode: String? = null,
)

/** [mayDiffer]: a bank holiday the listing has no hours for, so neither open nor closed is known. */
data class OpenStatus(val open: Boolean, val label: String, val mayDiffer: Boolean = false)

private val MAY_DIFFER = OpenStatus(false, "Hours may differ today", mayDiffer = true)

private class DayHours(val ranges: List<IntRange>?, val mayDiffer: Boolean)

/** The hours on a UK calendar day: its holiday hours when there are any, and otherwise its weekday's. */
private fun hoursOn(times: OpeningTimes, date: LocalDate): DayHours {
    val holiday = times.holidayHours.firstOrNull { it.date == date.toString() }
    if (holiday != null) return DayHours(hourRanges(holiday.hours), mayDiffer = false)
    return DayHours(hourRanges(times.openingHours[HOURS_DAYS[date.dayOfWeek.value - 1]]), mayDiffer = BankHolidays.on(date, times.postcode) != null)
}

/**
 * "Open now · closes 23:00", "Closed · opens 17:00" or "Closed", from the listing's opening hours; null when the hours
 * aren't known (better to say nothing than guess). On a bank holiday the usual hours prove nothing: unless the listing
 * has hours for that date, it is "Hours may differ today".
 */
fun openStatus(times: OpeningTimes, now: Instant): OpenStatus? {
    val uk = UkTime.now(now)
    val minutes = uk.hour * 60 + uk.minute
    val today = hoursOn(times, uk.toLocalDate())
    val yesterday = hoursOn(times, uk.toLocalDate().minusDays(1))
    // Still open from last night (e.g. until 01:00)
    val lateNight = yesterday.ranges.orEmpty().firstOrNull { it.last + 1 > 24 * 60 && minutes < it.last + 1 - 24 * 60 }
    if (lateNight != null) return if (yesterday.mayDiffer) MAY_DIFFER else OpenStatus(true, "Open now · closes ${hhmm(lateNight.last + 1)}")
    // Today's hours not listed: unknown, not closed
    if (today.ranges == null) return null
    if (today.mayDiffer) return MAY_DIFFER
    val current = today.ranges.firstOrNull { minutes >= it.first && minutes <= it.last }
    if (current != null) {
        return OpenStatus(true, if (current.last + 1 - current.first == 24 * 60) "Open now · 24 hours" else "Open now · closes ${hhmm(current.last + 1)}")
    }
    val later = today.ranges.firstOrNull { it.first > minutes }
    return OpenStatus(false, if (later != null) "Closed · opens ${hhmm(later.first)}" else "Closed")
}

/** The listing's holiday hours from today on. */
fun holidayHoursFrom(times: OpeningTimes, now: Instant): List<HolidayHours> {
    val today = ukDate(now)
    return times.holidayHours.filter { it.date >= today }
}

/** Today in the UK, as YYYY-MM-DD. */
fun ukDate(now: Instant): String = UkTime.now(now).toLocalDate().toString()

/** "Fri 1 Jan · New Year’s Day", or just the day when it isn't a bank holiday there. */
fun holidayLabel(date: String, postcode: String?): String {
    val day = runCatching { LocalDate.parse(date) }.getOrNull() ?: return date
    val short = "${SHORT_DAY.getValue(day.dayOfWeek.key())} ${day.dayOfMonth} ${SHORT_MONTHS[day.monthValue - 1]}"
    return listOfNotNull(short, BankHolidays.on(day, postcode)).joinToString(" · ")
}

/** Today's opening-hours key in the UK ("monday"). */
fun ukWeekdayKey(now: Instant): String = HOURS_DAYS[UkTime.now(now).dayOfWeek.value - 1]

/** The parts of an offer its timing depends on. */
data class OfferTimingInput(
    val startsAt: Instant? = null,
    val endsAt: Instant? = null,
    val eligibleWeekdays: List<String> = emptyList(),
    val dailyStartTime: String? = null,
    val dailyEndTime: String? = null,
    val maxRedemptions: Int = 0,
    val redemptionCount: Int = 0,
)

/**
 * When the offer can be used, in a few words: "Ends Sunday", "Mon–Wed only", "17:00–21:00 only", "Starts 3 Dec",
 * "First 50 customers". Null when it's simply on every day.
 */
fun offerTiming(offer: OfferTimingInput, now: Instant): String? {
    val bits = mutableListOf<String>()
    if (offer.startsAt != null && offer.startsAt > now) bits += "Starts ${ukDayMonth(offer.startsAt, now)}"
    val days = if (offer.eligibleWeekdays.isNotEmpty()) dayList(offer.eligibleWeekdays) else ""
    val times = if (offer.dailyStartTime != null && offer.dailyEndTime != null) "${offer.dailyStartTime}–${offer.dailyEndTime}" else ""
    if (days.isNotEmpty() || times.isNotEmpty()) bits += "${listOf(days, times).filter { it.isNotEmpty() }.joinToString(", ")} only"
    if (offer.endsAt != null) bits += endsLabel(offer.endsAt, now)
    else if (offer.maxRedemptions > 0) bits += "First ${offer.maxRedemptions} customers"
    return bits.takeIf { it.isNotEmpty() }?.joinToString(" · ")
}

enum class ValidityTone { NOW, LATER, OFF }

data class Validity(val tone: ValidityTone, val label: String)

/**
 * Can the offer be used right now? "Valid now until 21:00", "Valid today from 17:00", "Not valid today · available on
 * Monday", "Starts 3 Dec", "This offer has ended".
 */
fun validityNow(offer: OfferTimingInput, now: Instant): Validity {
    if (offer.endsAt != null && offer.endsAt <= now) return Validity(ValidityTone.OFF, "This offer has ended")
    if (offer.maxRedemptions > 0 && offer.redemptionCount >= offer.maxRedemptions) return Validity(ValidityTone.OFF, "All claimed")
    if (offer.startsAt != null && offer.startsAt > now) {
        val start = UkTime.now(offer.startsAt)
        val sameYear = start.year == UkTime.now(now).year
        val label = "${start.dayOfWeek.getDisplayName(TextStyle.FULL, Locale.UK)} ${start.dayOfMonth} ${SHORT_MONTHS[start.monthValue - 1]}" + if (sameYear) "" else " ${start.year}"
        return Validity(ValidityTone.LATER, "Starts $label")
    }
    val uk = UkTime.now(now)
    val minutes = uk.hour * 60 + uk.minute
    val days = offer.eligibleWeekdays.ifEmpty { WEEK }
    val today = uk.dayOfWeek.key()
    fun nextDay(): String? {
        for (i in 1..7) {
            val d = uk.dayOfWeek.plus(i.toLong()).key()
            if (d in days) return if (i == 1) "tomorrow" else "on ${LONG_DAY[d]}"
        }
        return null
    }
    val start = offer.dailyStartTime?.let(::toMinutes)
    val end = offer.dailyEndTime?.let(::toMinutes)
    val endsToday = offer.endsAt != null && UkTime.now(offer.endsAt).toLocalDate() == uk.toLocalDate()
    if (today !in days) {
        val next = nextDay()
        return Validity(ValidityTone.LATER, if (next != null) "Not valid today · available $next" else "Not valid today")
    }
    if (start != null && end != null) {
        if (minutes < start) return Validity(ValidityTone.LATER, "Valid today from ${offer.dailyStartTime}")
        if (minutes >= end) {
            val next = if (endsToday) null else nextDay()
            return Validity(ValidityTone.LATER, if (next != null) "Finished for today · back $next at ${offer.dailyStartTime}" else "Finished for today")
        }
        return Validity(ValidityTone.NOW, "Valid now until ${offer.dailyEndTime}")
    }
    return Validity(ValidityTone.NOW, if (endsToday) "Valid now · last day today" else "Valid now")
}

/** "Ends today" when the offer's last UK day is today. */
fun endsToday(endsAt: Instant?, now: Instant): Boolean =
    endsAt != null && endsAt > now && UkTime.now(endsAt).toLocalDate() == UkTime.now(now).toLocalDate()

/** Posted in the last 3 days. */
fun isNew(createdAt: Instant?, now: Instant): Boolean =
    createdAt != null && now.toEpochMilli() - createdAt.toEpochMilli() in 0..(3L * 86_400_000)

/** "0.8 mi", "12 mi", "Under 0.1 mi"; null when unknown. */
fun distanceLabel(miles: Double?): String? = when {
    miles == null -> null
    miles < 0.1 -> "Under 0.1 mi"
    miles < 10 -> "%.1f mi".format(Locale.UK, miles)
    else -> "${miles.roundToInt()} mi"
}

/** "£12.99", "£15" (no pence when whole), or "£15.00" with [pence]. */
fun money(value: Double, pence: Boolean = true): String =
    if (!pence && value % 1.0 == 0.0) "£${value.toLong()}" else "£" + "%,.2f".format(Locale.UK, value)

/** What the deal costs, when it has a price (a £12.99 meal deal). */
fun offerPrice(promotionalPrice: Double?, discountType: String, value: Double): Double? = when {
    promotionalPrice != null && promotionalPrice > 0 -> promotionalPrice
    discountType == "meal_deal" && value > 0 -> value
    else -> null
}

private val POUNDS = Regex("""£\s?(\d+(?:\.\d{1,2})?)""")

/** The price to show beside the badge, unless the badge already says it ("Deal £12.99"). */
fun shownPrice(displayLabel: String, promotionalPrice: Double?, discountType: String, value: Double): Double? {
    val price = offerPrice(promotionalPrice, discountType, value) ?: return null
    val inBadge = POUNDS.findAll(displayLabel).any { abs((it.groupValues[1].toDoubleOrNull() ?: -1.0) - price) < 0.005 }
    return if (inBadge) null else price
}

/** "4.6" from a 0–5 rating. */
fun ratingLabel(rating: Double): String = "%.1f".format(Locale.UK, rating)

/**
 * Roughly how generous an offer is, on the search API's scale (backend search.service.ts discountScore): a percentage
 * as itself, £ off against the minimum order (or a £20 order), a second item free as half off, freebies less.
 */
fun discountScore(discountType: String, value: Double, minOrder: Double): Double = when (discountType) {
    "percent", "collection_discount", "delivery_discount" -> if (value <= 100) value else 0.0
    "fixed" -> minOf(60.0, value / maxOf(if (minOrder > 0) minOrder else 20.0, 1.0) * 100)
    "bogof", "multi_buy" -> 50.0
    "meal_deal", "free_item" -> 20.0
    "free_delivery" -> 10.0
    else -> 0.0
}
