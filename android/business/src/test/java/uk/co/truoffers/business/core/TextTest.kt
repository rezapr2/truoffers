package uk.co.truoffers.business.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.LocalDate

class TextTest {
    private val today = LocalDate.of(2026, 12, 31)

    @Test fun `money shows pence only when there are some`() {
        assertEquals("£15", pounds(15.0))
        assertEquals("£1,234.50", pounds(1234.5))
        assertEquals("£5.00", price(5.0))
        assertEquals("12.5", plainNumber(12.5))
        assertEquals("20", plainNumber(20.0))
    }

    @Test fun `reads what an owner types as money`() {
        assertEquals(15.5, amountOf(" £15.50 ")!!, 0.0)
        assertEquals(1200.0, amountOf("1,200")!!, 0.0)
        assertNull(amountOf("-3"))
        assertNull(amountOf("ten"))
        assertNull(amountOf("NaN"))
    }

    @Test fun `days are the UK's`() {
        // Half past eleven at night in UTC is already the next day in a UK summer
        assertEquals(LocalDate.of(2026, 7, 2), ukToday(Instant.parse("2026-07-01T23:30:00Z")))
        assertEquals("00:30", timeText(ukTime("2026-07-01T23:30:00.000Z")!!.toLocalTime()))
        assertNull(ukTime("yesterday"))
    }

    @Test fun `near dates in words`() {
        assertEquals("Today, 31 Dec", nearDate(today, today))
        assertEquals("Tomorrow, 1 Jan", nearDate(today.plusDays(1), today))
        assertEquals("Sat 2 Jan", nearDate(today.plusDays(2), today))
        assertEquals("3 Dec", shortDate(LocalDate.of(2026, 12, 3), today))
        assertEquals("3 Dec 2025", shortDate(LocalDate.of(2025, 12, 3), today))
    }

    @Test fun `words in a sentence`() {
        assertEquals("1 click", counted(1, "click"))
        assertEquals("2,000 clicks", counted(2000, "click"))
        assertEquals("name, address and phone", listed(listOf("name", "address", "phone")))
        assertEquals("dialacurryb24.co.uk", siteName("https://www.dialacurryb24.co.uk/menu?x=1"))
        assertNull(siteName(" "))
    }
}
