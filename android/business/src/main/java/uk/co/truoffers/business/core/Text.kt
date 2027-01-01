package uk.co.truoffers.business.core

import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

// ---- Money ----

private val SYMBOLS = DecimalFormatSymbols(Locale.UK)

/** "£15", "£24.99": pence only when there are some. */
fun pounds(amount: Double): String = "£" + DecimalFormat(if (isWhole(amount)) "#,##0" else "#,##0.00", SYMBOLS).format(amount)

/** "£5.00": for a column of prices. */
fun price(amount: Double): String = "£" + DecimalFormat("#,##0.00", SYMBOLS).format(amount)

fun count(n: Int): String = DecimalFormat("#,##0", SYMBOLS).format(n)

/** "20", "12.5": as an owner would type it. */
fun plainNumber(n: Double): String = DecimalFormat("0.##", SYMBOLS).format(n)

private fun isWhole(n: Double) = Math.round(n * 100) % 100 == 0L

/** What an owner typed as money: "15", "£15", "15.50". Null when it isn't an amount. */
fun amountOf(text: String): Double? = text.trim().removePrefix("£").trim().replace(",", "").toDoubleOrNull()?.takeIf { it >= 0 && it.isFinite() }

/** "1 click", "2 clicks". */
fun counted(n: Int, one: String, many: String = one + "s"): String = "${count(n)} ${if (n == 1) one else many}"

// ---- Dates, always the UK's ----

val UK: ZoneId = ZoneId.of("Europe/London")
private fun pattern(p: String) = DateTimeFormatter.ofPattern(p, Locale.UK)
private val DAY_MONTH = pattern("d MMM")
private val DAY_MONTH_YEAR = pattern("d MMM yyyy")
private val WEEKDAY_DAY_MONTH = pattern("EEE d MMM")
private val TIME = pattern("HH:mm")

fun ukToday(now: Instant = Instant.now()): LocalDate = now.atZone(UK).toLocalDate()

/** A moment the API sent ("2026-12-24T11:03:00.000Z"), in UK time. */
fun ukTime(iso: String?): ZonedDateTime? = iso?.let { runCatching { OffsetDateTime.parse(it).atZoneSameInstant(UK) }.getOrNull() }

/** "24 Dec", with the year only when it is more than half a year away. */
fun shortDate(date: LocalDate, today: LocalDate = ukToday()): String = (if (ChronoUnit.DAYS.between(date, today) in -180..180) DAY_MONTH else DAY_MONTH_YEAR).format(date)
fun shortDate(iso: String?): String = ukTime(iso)?.toLocalDate()?.let { shortDate(it) }.orEmpty()

/** "24 Dec, 11:03". */
fun dateAndTime(iso: String?): String = ukTime(iso)?.let { "${shortDate(it.toLocalDate())}, ${TIME.format(it)}" }.orEmpty()

/** "Fri 1 Jan". */
fun weekdayDate(date: LocalDate): String = WEEKDAY_DAY_MONTH.format(date)

/** "Today, 31 Dec", "Tomorrow, 1 Jan", "Sat 2 Jan". */
fun nearDate(date: LocalDate, today: LocalDate = ukToday()): String = when (ChronoUnit.DAYS.between(today, date)) {
    0L -> "Today, ${DAY_MONTH.format(date)}"
    1L -> "Tomorrow, ${DAY_MONTH.format(date)}"
    else -> weekdayDate(date)
}

fun parseDay(text: String?): LocalDate? = text?.let { runCatching { LocalDate.parse(it.take(10)) }.getOrNull() }
fun parseTime(text: String?): LocalTime? = text?.let { runCatching { LocalTime.parse(it, TIME) }.getOrNull() }
fun timeText(time: LocalTime): String = TIME.format(time)

/** "1 thing", "2 things and a third", for lists in a sentence. */
fun listed(words: List<String>): String = when (words.size) {
    0 -> ""
    1 -> words[0]
    else -> words.dropLast(1).joinToString(", ") + " and " + words.last()
}

/** "https://www.dialacurryb24.co.uk/menu" → "dialacurryb24.co.uk". */
fun siteName(url: String?): String? = url?.trim()?.takeIf { it.isNotEmpty() }?.substringAfter("://")?.removePrefix("www.")?.substringBefore('/')?.substringBefore('?')?.takeIf { it.isNotEmpty() }
