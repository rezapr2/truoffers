package uk.co.truoffers.business.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.double
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import uk.co.truoffers.business.data.remote.ExternalDto
import uk.co.truoffers.business.data.remote.OfferDto
import java.time.LocalDate

class OfferDraftTest {
    private val today = LocalDate.of(2026, 12, 31)
    private val link = "https://dialacurryb24.co.uk"
    private fun JsonObject.text(key: String) = (getValue(key) as JsonPrimitive).content

    @Test fun `writes the title from the deal`() {
        assertEquals("20% off your order", OfferDraft().autoTitle)
        assertEquals("20% off orders over £15", OfferDraft(minOrder = 15.0).autoTitle)
        assertEquals("£5 off Biryani when you spend £20", OfferDraft(type = DealType.POUNDS, item = "Biryani", minOrder = 20.0).autoTitle)
        assertEquals("2-for-1 on any pizza", OfferDraft(type = DealType.TWO_FOR_ONE, item = "Any pizza").autoTitle)
        assertEquals("Buy 2 get 1 free on Naan", OfferDraft(type = DealType.TWO_FOR_ONE, buy = 2, item = "Naan").autoTitle)
        assertEquals("Free naan bread when you spend £20", OfferDraft(type = DealType.FREEBIE, item = "Naan bread", minOrder = 20.0).autoTitle)
        assertEquals("2 Curries and pilau rice for £24.99", OfferDraft(type = DealType.MEAL, meal = listOf(MealItem(2, "Curries"), MealItem(1, "Pilau rice")), price = 24.99).autoTitle)
    }

    @Test fun `what has no field of its own goes into the words`() {
        val meal = OfferDraft(type = DealType.MEAL, feeds = 2, usualPrice = 32.0)
        assertEquals("Feeds 2 people. Usually £32.", meal.shownDescription)
        assertEquals("The cheaper one is free.", OfferDraft(type = DealType.TWO_FOR_ONE).shownTerms)
        assertEquals("1 per order.", OfferDraft(type = DealType.FREEBIE).shownTerms)
        assertEquals("", OfferDraft(type = DealType.FREEBIE, perOrder = 0).shownTerms)
    }

    @Test fun `their own words stay when the deal changes`() {
        val mine = OfferDraft(title = "Curry night").copy(percent = 30.0)
        assertEquals("Curry night", mine.shownTitle)
        assertEquals("30% off", mine.shownBadge)
    }

    @Test fun `says what is missing, step by step`() {
        assertNull(OfferDraft().firstProblem(link, today))
        assertEquals(PostStep.DEAL, OfferDraft(type = DealType.FREEBIE).firstProblem(link, today)?.first)
        assertEquals(PostStep.DEAL, OfferDraft(type = DealType.MEAL, meal = listOf(MealItem(1, "Curry"))).firstProblem(link, today)?.first)
        assertEquals(PostStep.DETAILS, OfferDraft(collection = false, delivery = false).firstProblem(link, today)?.first)
        assertEquals(PostStep.CLAIM, OfferDraft().firstProblem(null, today)?.first)
        assertEquals(PostStep.CLAIM, OfferDraft(claimedBy = ClaimedBy.CODE).firstProblem(link, today)?.first)
        assertNull(OfferDraft(claimedBy = ClaimedBy.PHONE).firstProblem(null, today))
        for (bad in listOf(OfferDraft(days = emptySet()), OfferDraft(from = "17:00"), OfferDraft(keepRunning = false), OfferDraft(keepRunning = false, endsOn = "2026-12-30"), OfferDraft(keepRunning = false, startsOn = "2027-01-10", endsOn = "2027-01-09"))) {
            assertEquals(PostStep.WHEN, bad.firstProblem(link, today)?.first)
        }
    }

    @Test fun `sends every day as no days, and writes out what was taken off`() {
        val body = OfferDraft().toBody(submit = true, today = today)
        assertEquals(JsonArray(emptyList()), body["eligibleWeekdays"])
        for (key in listOf("endsAt", "dailyStartTime", "dailyEndTime", "maxDiscount", "promotionalPrice")) assertEquals(key, JsonNull, body[key])
        assertFalse("code" in body)
        assertFalse("startsAt" in body)
        assertEquals("percent", body.text("discountType"))
        assertEquals("20% off", body.text("displayLabel"))
    }

    @Test fun `days go in the week's order, and a lone time isn't sent`() {
        val body = OfferDraft(days = setOf("sun", "mon"), from = "17:00").toBody(submit = false, today = today)
        assertEquals(listOf("mon", "sun"), (body["eligibleWeekdays"] as JsonArray).map { (it as JsonPrimitive).content })
        assertEquals(JsonNull, body["dailyStartTime"])
    }

    @Test fun `a draft can be saved before it is finished`() {
        val body = OfferDraft(type = DealType.FREEBIE, claimedBy = ClaimedBy.CODE).toBody(submit = false, today = today)
        assertEquals("Untitled offer", body.text("title"))
        assertEquals("direct_link", body.text("redemptionType"))
    }

    @Test fun `one that waited for its day starts today when the day is taken off`() {
        assertEquals("2026-12-31", OfferDraft(wasStatus = "scheduled").toBody(submit = true, today = today).text("startsAt"))
        assertEquals("2027-01-04", OfferDraft(wasStatus = "scheduled", startsOn = "2027-01-04").toBody(submit = true, today = today).text("startsAt"))
    }

    /** What the API has after [draft] was sent, as it gives it back. */
    private fun saved(draft: OfferDraft): OfferDto {
        val body = draft.toBody(submit = true, today = today)
        fun words(key: String) = (body[key] as? JsonPrimitive)?.takeIf { it != JsonNull }?.content
        return OfferDto(
            id = "64b0c0ffee64b0c0ffee64b0", title = body.text("title"), description = words("description"), discountType = body.text("discountType"),
            value = (body.getValue("value") as JsonPrimitive).double, item = words("item"), displayLabel = body.text("displayLabel"),
            promotionalPrice = words("promotionalPrice")?.toDouble(), minOrder = (body.getValue("minOrder") as JsonPrimitive).double,
            redemptionType = body.text("redemptionType"), terms = words("terms"), status = "active",
        )
    }

    @Test fun `opens again as it was posted, its words still the app's`() {
        val posted = listOf(
            OfferDraft(percent = 25.0, minOrder = 15.0),
            OfferDraft(type = DealType.POUNDS, pounds = 7.5),
            OfferDraft(type = DealType.TWO_FOR_ONE, buy = 2, get = 1, item = "Any pizza", cheaperOneFree = false),
            OfferDraft(type = DealType.FREEBIE, item = "Chips", perOrder = 2, minOrder = 10.0),
            OfferDraft(type = DealType.FREEBIE, item = "Chips", perOrder = 0),
        )
        for (draft in posted) {
            val again = OfferDraft.from(saved(draft), today)
            assertEquals(draft.copy(offerId = again.offerId, wasStatus = "active"), again)
        }
    }

    @Test fun `a meal deal keeps its price and words, though not its list`() {
        val draft = OfferDraft(type = DealType.MEAL, meal = listOf(MealItem(2, "Curries")), price = 24.99, feeds = 2, usualPrice = 32.0)
        val again = OfferDraft.from(saved(draft), today)
        assertEquals(24.99, again.price!!, 0.0)
        assertEquals("2 Curries for £24.99", again.shownTitle)
        assertEquals(2, again.feeds)
        assertEquals(32.0, again.usualPrice!!, 0.0)
        assertNull(again.firstProblem(link, today))
    }

    @Test fun `a kind of deal the app doesn't ask about stays that kind`() {
        val body = OfferDraft.from(OfferDto(id = "1", title = "Free delivery", discountType = "free_delivery", value = 3.0, displayLabel = "Free delivery", status = "active"), today).toBody(submit = true, today = today)
        assertEquals("free_delivery", body.text("discountType"))
        assertEquals("Free delivery", body.text("title"))
        assertEquals("Free delivery", body.text("displayLabel"))
        assertEquals(3.0, (body.getValue("value") as JsonPrimitive).double, 0.0)
    }

    @Test fun `an end that isn't touched keeps its exact time`() {
        val offer = OfferDto(id = "1", title = "Curry night", discountType = "percent", value = 20.0, status = "active", endsAt = "2027-01-10T21:30:00.000Z")
        val draft = OfferDraft.from(offer, today)
        assertEquals("2027-01-10", draft.endsOn)
        assertEquals("2027-01-10T21:30:00.000Z", draft.toBody(submit = true, today = today).text("endsAt"))
        assertEquals("2027-01-12", draft.copy(endsOn = "2027-01-12", endsAt = null).toBody(submit = true, today = today).text("endsAt"))
    }

    @Test fun `groups, labels and run words`() {
        assertEquals(OfferGroup.ENDED, OfferGroup.of("rejected"))
        assertEquals(OfferGroup.ACTIVE, OfferGroup.of("paused"))
        assertEquals("Being checked", statusLabel("pending"))
        fun run(status: String, starts: String? = null, ends: String? = null) = runWords(OfferDto(id = "1", status = status, startsAt = starts, endsAt = ends), today)
        assertEquals("Ongoing", run("active"))
        assertEquals("Ends today", run("active", ends = "2026-12-31T23:59:00.000Z"))
        assertEquals("Starts Mon 4 Jan", run("scheduled", starts = "2027-01-04T00:00:00.000Z"))
        assertEquals("Ended 3 Dec", run("expired", ends = "2026-12-03T23:59:00.000Z"))
    }

    @Test fun `days in words`() {
        assertEquals("Every day", daysWords(DAYS))
        assertEquals("Weekends", daysWords(setOf("sun", "sat")))
        assertEquals("Mon to Wed", daysWords(listOf("mon", "tue", "wed")))
        assertEquals("Mon, Wed and Fri", daysWords(listOf("fri", "mon", "wed")))
        assertEquals("Weekdays, 17:00 to 22:00", whenWords(DAYS.take(5), "17:00", "22:00"))
        assertEquals("Delivery only", channelWords(collection = false, delivery = true))
    }

    @Test fun `a deal from Foodbell is theirs until it ends`() {
        val deal = OfferDto(id = "1", status = "active", external = ExternalDto("foodbell", "x"))
        assertTrue(deal.fromFoodbell)
        assertFalse(deal.copy(status = "expired").fromFoodbell)
    }
}
