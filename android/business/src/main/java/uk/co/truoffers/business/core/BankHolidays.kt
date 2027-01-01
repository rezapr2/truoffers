package uk.co.truoffers.business.core

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters
import java.util.concurrent.ConcurrentHashMap

/**
 * The UK's bank holidays, worked out from their rules as on the website (frontend/lib/bank-holidays.ts), so nothing has
 * to be fetched or topped up each year.
 */
object BankHolidays {
    private enum class Nation { ENGLAND_AND_WALES, SCOTLAND, NORTHERN_IRELAND }

    /** One-off holidays the government adds, such as for a coronation. Keep in step with the website’s ONE_OFF and the customer app’s. */
    private class OneOff(val date: LocalDate, val name: String, val nations: Set<Nation> = Nation.entries.toSet())
    private val ONE_OFF = emptyList<OneOff>()

    private val POSTCODE_LETTERS = Regex("""^[A-Z]{1,2}(?=\d)""")
    private val SCOTTISH = setOf("AB", "DD", "DG", "EH", "FK", "G", "HS", "IV", "KA", "KW", "KY", "ML", "PA", "PH", "TD", "ZE")

    private val years = ConcurrentHashMap<Pair<Int, Nation>, Map<LocalDate, String>>()

    /** The bank holiday on a date where the postcode (or its district) is, or null on any other day. */
    fun on(date: LocalDate, postcode: String?): String? {
        val nation = nationOf(postcode)
        return years.getOrPut(date.year to nation) { holidaysOf(date.year, nation) }[date]
    }

    /** By the letters a postcode starts with. Without one, England's: the holidays most of the UK has. */
    private fun nationOf(postcode: String?): Nation = when (POSTCODE_LETTERS.find(postcode.orEmpty().trim().uppercase())?.value) {
        "BT" -> Nation.NORTHERN_IRELAND
        in SCOTTISH -> Nation.SCOTLAND
        else -> Nation.ENGLAND_AND_WALES
    }

    private fun holidaysOf(year: Int, nation: Nation): Map<LocalDate, String> {
        val scotland = nation == Nation.SCOTLAND
        val ireland = nation == Nation.NORTHERN_IRELAND
        val sunday = easter(year)
        val days = buildList {
            add(LocalDate.of(year, 1, 1) to "New Year’s Day")
            if (scotland) add(LocalDate.of(year, 1, 2) to "2nd January")
            if (ireland) add(LocalDate.of(year, 3, 17) to "St Patrick’s Day")
            add(sunday.minusDays(2) to "Good Friday")
            if (!scotland) add(sunday.plusDays(1) to "Easter Monday")
            add(firstMonday(year, 5) to "Early May bank holiday")
            add(lastMonday(year, 5) to "Spring bank holiday")
            if (ireland) add(LocalDate.of(year, 7, 12) to "Battle of the Boyne")
            add((if (scotland) firstMonday(year, 8) else lastMonday(year, 8)) to "Summer bank holiday")
            if (scotland) add(LocalDate.of(year, 11, 30) to "St Andrew’s Day")
            add(LocalDate.of(year, 12, 25) to "Christmas Day")
            add(LocalDate.of(year, 12, 26) to "Boxing Day")
        }
        val found = days.toMap().toMutableMap()
        // One at a weekend is moved to the next weekday that isn't a holiday already. The day itself still counts here:
        // no takeaway keeps its usual Saturday on Christmas Day.
        for ((date, name) in days) {
            if (!date.isWeekend()) continue
            var moved = date
            while (moved.isWeekend() || moved in found) moved = moved.plusDays(1)
            found[moved] = "$name (substitute day)"
        }
        ONE_OFF.filter { it.date.year == year && nation in it.nations }.forEach { found[it.date] = it.name }
        return found
    }

    private fun LocalDate.isWeekend() = dayOfWeek == DayOfWeek.SATURDAY || dayOfWeek == DayOfWeek.SUNDAY
    private fun firstMonday(year: Int, month: Int) = LocalDate.of(year, month, 1).with(TemporalAdjusters.firstInMonth(DayOfWeek.MONDAY))
    private fun lastMonday(year: Int, month: Int) = LocalDate.of(year, month, 1).with(TemporalAdjusters.lastInMonth(DayOfWeek.MONDAY))

    /** Easter Sunday (the Gregorian calendar's rule, as Meeus gives it). */
    private fun easter(year: Int): LocalDate {
        val a = year % 19
        val b = year / 100
        val c = year % 100
        val h = (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30
        val l = (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7
        val m = (a + 11 * h + 22 * l) / 451
        val n = h + l - 7 * m + 114
        return LocalDate.of(year, n / 31, n % 31 + 1)
    }
}
