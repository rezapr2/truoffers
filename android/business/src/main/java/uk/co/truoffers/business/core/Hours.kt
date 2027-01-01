package uk.co.truoffers.business.core

import uk.co.truoffers.business.core.BankHolidays
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** The weekdays as the API names opening hours, in order. */
val WEEK = listOf("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")

data class Sitting(val open: String, val close: String) {
    override fun toString() = "$open–$close"
}

/**
 * One day's hours. The API keeps them as the words customers read: "17:00–23:00", two sittings with a comma between, or
 * "Closed". Words this can't read (typed on the website, or from Google) are kept in [words] until they are changed.
 */
data class DayHours(val sittings: List<Sitting> = emptyList(), val closed: Boolean = false, val words: String? = null) {
    val known get() = closed || sittings.isNotEmpty() || words != null
    val open get() = !closed && known

    /** As the API keeps it; empty for a day without any. */
    fun text(): String = when {
        closed -> "Closed"
        sittings.isNotEmpty() -> sittings.joinToString(", ")
        else -> words.orEmpty()
    }

    /** "17:00 – 00:00", as the screen shows it. */
    fun shown(): String = when {
        closed -> "Closed"
        sittings.isNotEmpty() -> sittings.joinToString(", ") { "${it.open} – ${it.close}" }
        words != null -> words
        else -> "Not set"
    }

    companion object {
        val EVENING = DayHours(listOf(Sitting("17:00", "23:00")))
        private val RANGE = Regex("""(\d{1,2})[:.](\d{2})\s*[–—-]\s*(\d{1,2})[:.](\d{2})""")

        fun parse(text: String?): DayHours {
            val words = text?.trim().orEmpty()
            if (words.isEmpty()) return DayHours()
            if (words.contains("closed", ignoreCase = true)) return DayHours(closed = true)
            val sittings = RANGE.findAll(words).map { m ->
                val (h1, m1, h2, m2) = m.destructured
                Sitting("${h1.padStart(2, '0')}:$m1", "${h2.padStart(2, '0')}:$m2")
            }.toList()
            return if (sittings.isEmpty()) DayHours(words = words) else DayHours(sittings)
        }
    }
}

data class ComingHoliday(val date: LocalDate, val name: String)

/** The next bank holidays where the takeaway is, out of those in the next [within] days. */
fun comingHolidays(postcode: String?, today: LocalDate, within: Int): List<ComingHoliday> =
    (0..within).mapNotNull { n -> today.plusDays(n.toLong()).let { day -> BankHolidays.on(day, postcode)?.let { ComingHoliday(day, it) } } }

/** "New Year’s Day is tomorrow", "Christmas Day is on Fri 25 Dec". */
fun holidayNotice(holiday: ComingHoliday, today: LocalDate): String = when (ChronoUnit.DAYS.between(today, holiday.date)) {
    0L -> "${holiday.name} is today"
    1L -> "${holiday.name} is tomorrow"
    else -> "${holiday.name} is on ${weekdayDate(holiday.date)}"
}
