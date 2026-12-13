package uk.co.truoffers.app.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** The app must describe offers exactly as the website does (frontend/lib/offer-display.ts, lib/dates.ts). */
class OfferDisplayTest {
    // Monday 14 December 2026; UK time is UTC in winter
    private fun winter(time: String) = Instant.parse("2026-12-14T${time}:00Z")

    private val hours = mapOf(
        "monday" to "12:00–14:00, 17:00–23:00",
        "sunday" to "17:00–01:00",
    )

    @Test fun `open between a split day's ranges`() {
        assertEquals(OpenStatus(true, "Open now · closes 14:00"), openStatus(hours, winter("13:00")))
        assertEquals(OpenStatus(false, "Closed · opens 17:00"), openStatus(hours, winter("15:00")))
        assertEquals(OpenStatus(true, "Open now · closes 23:00"), openStatus(hours, winter("22:59")))
        assertEquals(OpenStatus(false, "Closed"), openStatus(hours, winter("23:30")))
    }

    @Test fun `still open from last night until after midnight`() {
        assertEquals(OpenStatus(true, "Open now · closes 01:00"), openStatus(hours, winter("00:30")))
    }

    @Test fun `unknown hours say nothing rather than guess`() {
        assertNull(openStatus(emptyMap(), winter("13:00")))
        assertNull(openStatus(null, winter("13:00")))
        // Tuesday isn't listed and Monday doesn't run past midnight
        assertNull(openStatus(hours, Instant.parse("2026-12-15T10:00:00Z")))
        assertEquals(OpenStatus(false, "Closed"), openStatus(mapOf("monday" to "Closed"), winter("13:00")))
        assertEquals(OpenStatus(true, "Open now · 24 hours"), openStatus(mapOf("monday" to "Open 24 hours"), winter("13:00")))
    }

    @Test fun `opening hours follow UK summer time`() {
        // 16:30 UTC on a July Monday is 17:30 in London
        assertEquals(OpenStatus(true, "Open now · closes 23:00"), openStatus(hours, Instant.parse("2026-07-13T16:30:00Z")))
    }

    @Test fun `day lists read like the website`() {
        assertEquals("Mon–Wed", dayList(listOf("tue", "mon", "wed")))
        assertEquals("Weekends", dayList(listOf("sun", "sat")))
        assertEquals("Weekdays", dayList(listOf("mon", "tue", "wed", "thu", "fri")))
        assertEquals("Mon, Wed, Fri", dayList(listOf("fri", "wed", "mon")))
        assertEquals("", dayList(listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")))
    }

    @Test fun `end dates use the weekday this week and the date further out`() {
        val now = winter("12:00")
        assertEquals("Ends Friday", endsLabel(Instant.parse("2026-12-18T23:59:00Z"), now))
        assertEquals("Ends 20 Dec", endsLabel(Instant.parse("2026-12-20T23:59:00Z"), now))
        assertEquals("Ends 25 Sept 2029", endsLabel(Instant.parse("2029-09-25T22:59:00Z"), now))
    }

    @Test fun `timing summarises days, times and the end`() {
        val now = winter("12:00")
        assertNull(offerTiming(OfferTimingInput(), now))
        assertEquals("Mon–Wed, 17:00–21:00 only · Ends Friday", offerTiming(OfferTimingInput(eligibleWeekdays = listOf("mon", "tue", "wed"), dailyStartTime = "17:00", dailyEndTime = "21:00", endsAt = Instant.parse("2026-12-18T23:59:00Z")), now))
        assertEquals("First 50 customers", offerTiming(OfferTimingInput(maxRedemptions = 50), now))
        assertEquals("Starts 3 Jan 2027", offerTiming(OfferTimingInput(startsAt = Instant.parse("2027-01-03T00:00:00Z")), now))
    }

    @Test fun `validity right now`() {
        val evenings = OfferTimingInput(dailyStartTime = "17:00", dailyEndTime = "21:00")
        assertEquals(Validity(ValidityTone.LATER, "Valid today from 17:00"), validityNow(evenings, winter("13:00")))
        assertEquals(Validity(ValidityTone.NOW, "Valid now until 21:00"), validityNow(evenings, winter("18:00")))
        assertEquals(Validity(ValidityTone.LATER, "Finished for today · back tomorrow at 17:00"), validityNow(evenings, winter("21:30")))
        assertEquals(Validity(ValidityTone.LATER, "Not valid today · available tomorrow"), validityNow(OfferTimingInput(eligibleWeekdays = listOf("tue")), winter("13:00")))
        assertEquals(Validity(ValidityTone.LATER, "Not valid today · available on Friday"), validityNow(OfferTimingInput(eligibleWeekdays = listOf("fri")), winter("13:00")))
        assertEquals(Validity(ValidityTone.OFF, "This offer has ended"), validityNow(OfferTimingInput(endsAt = winter("11:00")), winter("13:00")))
        assertEquals(Validity(ValidityTone.OFF, "All claimed"), validityNow(OfferTimingInput(maxRedemptions = 10, redemptionCount = 10), winter("13:00")))
        assertEquals(Validity(ValidityTone.NOW, "Valid now · last day today"), validityNow(OfferTimingInput(endsAt = winter("23:59")), winter("13:00")))
        assertEquals(Validity(ValidityTone.NOW, "Valid now"), validityNow(OfferTimingInput(), winter("13:00")))
    }

    @Test fun `ends today and new`() {
        val now = winter("13:00")
        assertTrue(endsToday(winter("23:00"), now))
        assertFalse(endsToday(Instant.parse("2026-12-15T10:00:00Z"), now))
        assertFalse(endsToday(winter("12:00"), now)) // already over
        assertTrue(isNew(Instant.parse("2026-12-12T13:00:00Z"), now))
        assertFalse(isNew(Instant.parse("2026-12-01T13:00:00Z"), now))
    }

    @Test fun `distances, money and prices`() {
        assertNull(distanceLabel(null))
        assertEquals("Under 0.1 mi", distanceLabel(0.05))
        assertEquals("0.8 mi", distanceLabel(0.84))
        assertEquals("12 mi", distanceLabel(12.4))
        assertEquals("£15", money(15.0, pence = false))
        assertEquals("£12.50", money(12.5))
        assertEquals("£12.50", money(12.5, pence = false))
        assertEquals("£1,234.50", money(1234.5))
        // The badge already says the price
        assertNull(shownPrice("Meal deal £12.99", 12.99, "meal_deal", 0.0))
        assertEquals(15.0, shownPrice("2 large pizzas", 15.0, "custom", 0.0)!!, 0.0)
        assertEquals(9.99, shownPrice("Family deal", null, "meal_deal", 9.99)!!, 0.0)
        assertNull(shownPrice("20% off", null, "percent", 20.0))
    }

    @Test fun `generosity on the search API's scale`() {
        assertEquals(20.0, discountScore("percent", 20.0, 0.0), 0.0)
        assertEquals(25.0, discountScore("fixed", 5.0, 0.0), 0.0)
        assertEquals(20.0, discountScore("fixed", 5.0, 25.0), 0.0)
        assertEquals(50.0, discountScore("bogof", 0.0, 0.0), 0.0)
        assertEquals(10.0, discountScore("free_delivery", 0.0, 0.0), 0.0)
        assertEquals(0.0, discountScore("percent", 150.0, 0.0), 0.0)
    }
}
