package uk.co.truoffers.business.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class HoursTest {
    @Test fun `reads one sitting however the dash is written`() {
        for (text in listOf("17:00–23:00", "17:00 - 23:00", "17.00 — 23.00")) {
            val day = DayHours.parse(text)
            assertEquals(listOf(Sitting("17:00", "23:00")), day.sittings)
            assertEquals("17:00–23:00", day.text())
            assertEquals("17:00 – 23:00", day.shown())
            assertTrue(day.open)
        }
    }

    @Test fun `reads two sittings`() {
        val day = DayHours.parse("12:00–14:00, 17:00–23:30")
        assertEquals(2, day.sittings.size)
        assertEquals("12:00–14:00, 17:00–23:30", day.text())
    }

    @Test fun `closed is known but not open`() {
        val day = DayHours.parse("Closed")
        assertTrue(day.closed && day.known)
        assertFalse(day.open)
        assertEquals("Closed", day.text())
    }

    @Test fun `words it can't read are sent back as they were`() {
        val day = DayHours.parse("5pm till late")
        assertEquals("5pm till late", day.text())
        assertTrue(day.open)
        assertTrue(day.sittings.isEmpty())
    }

    @Test fun `a day without hours isn't known`() {
        assertFalse(DayHours.parse(null).known)
        assertEquals("Not set", DayHours.parse("").shown())
    }

    @Test fun `bank holidays follow the postcode`() {
        val christmasEve = LocalDate.of(2026, 12, 24)
        assertEquals(listOf("Christmas Day", "Boxing Day", "Boxing Day (substitute day)", "New Year’s Day"), comingHolidays("B24 9EP", christmasEve, 14).map { it.name })
        assertEquals("2nd January", BankHolidays.on(LocalDate.of(2026, 1, 2), "EH1 1AA"))
        assertNull(BankHolidays.on(LocalDate.of(2026, 1, 2), "B24 9EP"))
        assertEquals("St Patrick’s Day", BankHolidays.on(LocalDate.of(2026, 3, 17), "BT1 1AA"))
        assertEquals("Good Friday", BankHolidays.on(LocalDate.of(2027, 3, 26), null))
    }

    @Test fun `says how soon a holiday is`() {
        val holiday = ComingHoliday(LocalDate.of(2027, 1, 1), "New Year’s Day")
        assertEquals("New Year’s Day is today", holidayNotice(holiday, LocalDate.of(2027, 1, 1)))
        assertEquals("New Year’s Day is tomorrow", holidayNotice(holiday, LocalDate.of(2026, 12, 31)))
        assertEquals("New Year’s Day is on Fri 1 Jan", holidayNotice(holiday, LocalDate.of(2026, 12, 28)))
    }
}
