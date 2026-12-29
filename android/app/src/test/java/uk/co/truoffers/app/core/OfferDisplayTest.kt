package uk.co.truoffers.app.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate

/** The app must describe offers exactly as the website does (frontend/lib/offer-display.ts, bank-holidays.ts, takeaway-wording.ts, dates.ts). */
class OfferDisplayTest {
    // Monday 14 December 2026; UK time is UTC in winter
    private fun winter(time: String) = Instant.parse("2026-12-14T${time}:00Z")

    private val usual = OpeningTimes(
        mapOf(
            "monday" to "12:00–14:00, 17:00–23:00",
            "sunday" to "17:00–01:00",
        ),
    )

    @Test fun `open between a split day's ranges`() {
        assertEquals(OpenStatus(true, "Open now · closes 14:00"), openStatus(usual, winter("13:00")))
        assertEquals(OpenStatus(false, "Closed · opens 17:00"), openStatus(usual, winter("15:00")))
        assertEquals(OpenStatus(true, "Open now · closes 23:00"), openStatus(usual, winter("22:59")))
        assertEquals(OpenStatus(false, "Closed"), openStatus(usual, winter("23:30")))
    }

    @Test fun `still open from last night until after midnight`() {
        assertEquals(OpenStatus(true, "Open now · closes 01:00"), openStatus(usual, winter("00:30")))
    }

    @Test fun `unknown hours say nothing rather than guess`() {
        assertNull(openStatus(OpeningTimes(), winter("13:00")))
        // Tuesday isn't listed and Monday doesn't run past midnight
        assertNull(openStatus(usual, Instant.parse("2026-12-15T10:00:00Z")))
        assertEquals(OpenStatus(false, "Closed"), openStatus(OpeningTimes(mapOf("monday" to "Closed")), winter("13:00")))
        assertEquals(OpenStatus(true, "Open now · 24 hours"), openStatus(OpeningTimes(mapOf("monday" to "Open 24 hours")), winter("13:00")))
    }

    @Test fun `opening hours follow UK summer time`() {
        // 16:30 UTC on a July Monday is 17:30 in London
        assertEquals(OpenStatus(true, "Open now · closes 23:00"), openStatus(usual, Instant.parse("2026-07-13T16:30:00Z")))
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

    // The cases of frontend/lib/open-status.test.mjs

    private fun everyDay(hours: String) = HOURS_DAYS.associateWith { hours }
    private val noonToEleven = OpeningTimes(everyDay("12:00–23:00"), postcode = "B45 9QD")
    private fun status(now: String, times: OpeningTimes = noonToEleven) = openStatus(times, Instant.parse(now))?.label
    private fun on(date: String, hours: String) = listOf(HolidayHours(date, hours))
    private val mayDiffer = "Hours may differ today"

    @Test fun `the usual hours on a usual day`() {
        assertEquals("Open now · closes 23:00", status("2026-12-24T18:00:00Z"))
        assertEquals("Closed · opens 12:00", status("2026-12-24T10:00:00Z"))
        assertNull(status("2026-12-24T18:00:00Z", noonToEleven.copy(openingHours = emptyMap())))
    }

    @Test fun `never open on a bank holiday the takeaway has no hours for`() {
        // Christmas Day, Boxing Day on a Saturday, and the Monday it is moved to
        for (day in listOf("2026-12-25", "2026-12-26", "2026-12-28")) assertEquals(mayDiffer, status("${day}T18:00:00Z"))
        assertEquals(mayDiffer, status("2026-12-25T09:00:00Z"))
        // A list's card has only the district
        assertEquals(mayDiffer, status("2026-12-25T18:00:00Z", noonToEleven.copy(postcode = "B45")))
        // Hours that aren't known stay that
        assertNull(status("2026-12-25T18:00:00Z", noonToEleven.copy(openingHours = emptyMap())))
        // Neither open nor closed
        assertEquals(OpenStatus(open = false, label = mayDiffer, mayDiffer = true), openStatus(noonToEleven, Instant.parse("2026-12-25T18:00:00Z")))
    }

    @Test fun `the holiday hours when they are set`() {
        val closed = noonToEleven.copy(holidayHours = on("2026-12-25", "Closed"))
        val short = noonToEleven.copy(holidayHours = on("2026-12-25", "12:00–16:00"))
        assertEquals("Closed", status("2026-12-25T13:00:00Z", closed))
        assertEquals("Open now · closes 16:00", status("2026-12-25T13:00:00Z", short))
        assertEquals("Closed", status("2026-12-25T18:00:00Z", short))
        assertEquals("Open now · closes 16:00", status("2026-12-25T13:00:00Z", short.copy(openingHours = emptyMap())))
        // On any other day too
        assertEquals("Closed", status("2026-12-24T18:00:00Z", noonToEleven.copy(holidayHours = on("2026-12-24", "Closed"))))
    }

    @Test fun `hours after midnight belong to the day before`() {
        val late = noonToEleven.copy(openingHours = everyDay("17:00–02:00"))
        assertEquals("Open now · closes 02:00", status("2026-12-25T00:30:00Z", late))
        assertEquals(mayDiffer, status("2026-12-29T00:30:00Z", late))
        assertEquals("Closed · opens 17:00", status("2026-12-29T00:30:00Z", late.copy(holidayHours = on("2026-12-28", "Closed"))))
    }

    @Test fun `bank holidays go by the UK date, in summer too`() {
        // 23:30 UTC on Sunday 30 August is 00:30 on the bank holiday
        assertEquals(mayDiffer, status("2026-08-30T23:30:00Z", noonToEleven.copy(openingHours = everyDay("00:00–23:00"))))
    }

    @Test fun `the holiday hours that are not over`() {
        val times = OpeningTimes(holidayHours = listOf("2026-12-25", "2026-12-29", "2027-01-01").map { HolidayHours(it, "Closed") })
        assertEquals(listOf("2026-12-29", "2027-01-01"), holidayHoursFrom(times, Instant.parse("2026-12-29T22:00:00Z")).map { it.date })
        assertEquals("Fri 1 Jan · New Year’s Day", holidayLabel("2027-01-01", "B45 9QD"))
        assertEquals("Tue 29 Dec", holidayLabel("2026-12-29", "B45 9QD"))
    }

    // From https://www.gov.uk/bank-holidays, with the weekend days themselves (26 December 2026, 25 and 26 December 2027)
    @Test fun `bank holidays are the official ones in each nation`() {
        fun inYear(year: Int, postcode: String) =
            generateSequence(LocalDate.of(year, 1, 1)) { it.plusDays(1) }.takeWhile { it.year == year }.filter { BankHolidays.on(it, postcode) != null }.map { it.toString() }.toList()
        fun holiday(date: String, postcode: String) = BankHolidays.on(LocalDate.parse(date), postcode)
        assertEquals(listOf("2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-26", "2026-12-28"), inYear(2026, "B1 1AA"))
        assertEquals(listOf("2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-25", "2027-12-26", "2027-12-27", "2027-12-28"), inYear(2027, "B1 1AA"))
        assertEquals("2nd January (substitute day)", holiday("2027-01-04", "EH1 1AA"))
        assertNull(holiday("2027-03-29", "G1 1AA"))
        assertEquals("Summer bank holiday", holiday("2027-08-02", "G1 1AA"))
        assertEquals("St Patrick’s Day", holiday("2027-03-17", "BT1 1AA"))
        assertNull(holiday("2027-03-17", "B1 1AA"))
    }

    // The cases of frontend/lib/takeaway-wording.test.mjs

    private val pizza = ListedAddress("1720 Bristol Road South, rednal,birmingham, Rednal, Rednal", "Rednal", "Birmingham", "B45 9QD")
    private fun address(address: String?, town: String?, postcode: String?, city: String? = null) = fullAddress(ListedAddress(address, town, city, postcode))

    @Test fun `an address says each part once, with capitals and the area before the city`() {
        assertEquals("1720 Bristol Road South, Rednal, Birmingham, B45 9QD", fullAddress(pizza))
        assertEquals("189 New Rd, Rubery, Birmingham, B45 9JP", address("189 New Rd, rubery, Birmingham, Birmingham", "Birmingham", "B45 9JP", "Birmingham"))
        assertEquals("99 Coventry Street, Digbeth, Birmingham, B5 5NY", address("99 Coventry Street, Digbeth", "Digbeth", "B5 5NY", "Birmingham"))
        assertEquals("Unit 9b Premier Trading Estate, Birmingham, B7 4AT", address("Unit 9b Premier Trading Estate, premier trading estate", "Birmingham", "B7 4AT", "Birmingham"))
        assertEquals("12 High Street, Stoke-on-Trent, ST1 1AA", address("12 HIGH STREET, stoke-on-trent", "stoke-on-trent", "ST1 1AA", "Stoke-on-Trent"))
    }

    @Test fun `an address leaves a town out of the city it is not in`() {
        assertEquals("83 Evesham Road, Redditch, B97 4JX", address("83 Evesham Road, Redditch", "Redditch", "B97 4JX"))
        assertEquals("474 Bearwood Road, Bearwood, B66 4HA", address("474 Bearwood Road, Bearwood", "Bearwood", "B66 4HA"))
    }

    @Test fun `an address drops the town, postcode, county and country it repeats`() {
        assertEquals("12 Otley Road, Leeds, LS6 3HN", address("12 Otley Road Leeds LS6 3HN", "Leeds", "LS6 3HN", "Leeds"))
        assertEquals("12 Otley Road, Leeds, LS6 3HN", address("12 Otley Road, Leeds, ls63hn", "Leeds", "LS6 3HN", "Leeds"))
        assertEquals("1 High Street, Birmingham, B1 1AA", address("1 High Street, Birmingham, West Midlands, UK", "Birmingham", "B1 1AA", "Birmingham"))
        assertEquals("5 Birmingham Road, Birmingham, B1 1AA", address("5 Birmingham Road", "Birmingham", "B1 1AA", "Birmingham"))
    }

    @Test fun `an address manages with what there is`() {
        assertEquals("Birmingham, B1 1AA", address(null, null, "B1 1AA", "Birmingham"))
        assertEquals("130 Alcester Rd, Birmingham, B13 8EE", address("130 Alcester Rd, ", "Birmingham ", "B13 8EE", "Birmingham"))
        assertEquals("1 Grey Street, Newcastle, NE1 6EE", address("1 Grey Street", "Newcastle", "NE1 6EE", "Newcastle upon Tyne"))
        assertEquals("ZZ1 1AA", address("", "", "ZZ1 1AA"))
        // The app's models can lack a postcode too
        assertEquals("", address(null, null, null))
    }

    private fun about(place: ListedAddress = pizza, name: String = "Me 2 You Pizza", cuisines: List<String> = listOf("Pizza", "Burgers", "Kebab"), delivery: Boolean? = null, collection: Boolean? = null) =
        aboutTakeaway(name, cuisines, place, delivery, collection)

    @Test fun `the intro names the cuisines, the area and the city`() {
        assertEquals("Me 2 You Pizza is a pizza, burger and kebab takeaway in Rednal, Birmingham, offering delivery and collection.", about())
        assertEquals(
            "Slice is a pizza takeaway in Nechells, Birmingham, offering delivery and collection.",
            about(pizza.copy(address = "3 Bloomsbury St, Nechells", town = "Birmingham"), "Slice", listOf("Pizza")),
        )
    }

    @Test fun `the intro takes only a place for the area`() {
        fun place(address: String, town: String = "Birmingham") = about(pizza.copy(address = address, town = town)).substringAfterLast(" in ").substringBefore(", offering")
        assertEquals("Birmingham", place("32 Newtown, Newtown Shopping Centre"))
        assertEquals("Birmingham", place("96 Weoley Castle Road, Birmingham Halal Food"))
        assertEquals("Birmingham", place("The Old Bank, 40 High Street"))
        assertEquals("Birmingham", place("Unit 9b Premier Trading Estate", "Dartmouth Middleway"))
    }

    @Test fun `the intro says cuisines as they are said`() {
        fun kinds(vararg names: String) = about(cuisines = names.toList()).substringAfter(" is ").substringBefore(" in Rednal")
        assertEquals("an Indian takeaway", kinds("Indian"))
        assertEquals("a fish and chips takeaway", kinds("Fish & Chips"))
        assertEquals("a dessert, cake and ice cream takeaway", kinds("Desserts", "Cakes", "Ice Cream"))
        assertEquals("a BBQ, fries, grocery and pie takeaway", kinds("BBQ", "Fries", "Groceries", "Pies"))
        assertEquals("a takeaway", kinds())
    }

    @Test fun `the intro offers only what the takeaway does`() {
        assertTrue(about(delivery = false).endsWith("Birmingham, offering collection."))
        assertTrue(about(delivery = false, collection = false).endsWith("in Rednal, Birmingham."))
    }
}
