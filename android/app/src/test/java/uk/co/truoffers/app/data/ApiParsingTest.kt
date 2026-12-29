package uk.co.truoffers.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import uk.co.truoffers.app.core.HolidayHours
import uk.co.truoffers.app.core.OpeningTimes
import uk.co.truoffers.app.data.remote.ApiErrors
import uk.co.truoffers.app.data.remote.AppJson
import uk.co.truoffers.app.data.remote.DeleteMeBody
import uk.co.truoffers.app.data.remote.StartLoginBody
import uk.co.truoffers.app.data.remote.UpdateMeBody
import uk.co.truoffers.app.data.remote.OfferDto
import uk.co.truoffers.app.data.remote.SearchResultDto
import uk.co.truoffers.app.push.NotificationTarget

/** The API's JSON (shapes from backend search.service.ts and offers.service.ts) turned into the app's models. */
class ApiParsingTest {
    @Test fun `a search result carries the takeaway alongside, with distance and cuisines`() {
        val json = """
            {"offers":[{"_id":"6750a1b2c3d4e5f601234567","businessId":"6750a1b2c3d4e5f601234500","title":"Any large pizza","discountType":"percent",
              "value":20,"displayLabel":"20% off","minOrder":15,"redemptionType":"code","code":"PIZZA20","collection":true,"delivery":false,
              "endsAt":"2026-12-20T23:59:59.999Z","createdAt":"2026-12-10T10:00:00.000Z","promoted":true,"slug":"any-large-pizza-bella-napoli",
              "someNewField":{"nested":1},
              "business":{"_id":"6750a1b2c3d4e5f601234500","name":"Bella Napoli","slug":"bella-napoli-leeds","town":"Leeds","verificationLevel":2,
                "reviews":{"provider":"google","rating":4.6,"count":128},"photos":[],"openingHours":{"monday":"17:00-23:00","tuesday":null},
                "holidayHours":[{"date":"2026-12-25","hours":"Closed"},{"date":"2026-12-26"}],"postcodeArea":"LS1",
                "categories":[{"_id":"c1","name":"Pizza","slug":"pizza","emoji":"🍕"}],"distanceMiles":0.8,"orderUrl":"https://bellanapoli.test/order"}}],
             "businesses":[],"searchedArea":"LS1","count":1}
        """.trimIndent()
        val offer = AppJson.decodeFromString(SearchResultDto.serializer(), json).offers.single().toOffer()
        assertEquals("20% off", offer.displayLabel)
        assertEquals(RedemptionType.CODE, offer.redemptionType)
        assertEquals("PIZZA20", offer.code)
        assertTrue(offer.promoted)
        assertEquals("6750a1b2c3d4e5f601234500", offer.takeawayId)
        val takeaway = offer.takeaway!!
        assertEquals("Bella Napoli", takeaway.name)
        assertTrue(takeaway.verified)
        assertTrue(takeaway.ratingShown)
        assertEquals(0.8, takeaway.distanceMiles!!, 0.0)
        assertEquals("pizza", takeaway.mainCuisine?.slug)
        assertEquals(mapOf("monday" to "17:00-23:00"), takeaway.openingHours)
        // One without hours says nothing; the district stands in for the postcode
        assertEquals(OpeningTimes(mapOf("monday" to "17:00-23:00"), listOf(HolidayHours("2026-12-25", "Closed")), "LS1"), takeaway.openingTimes)
        assertEquals("https://bellanapoli.test/order", offer.orderLink)
        assertEquals("/offer/6750a1b2c3d4e5f601234567-any-large-pizza-bella-napoli", offer.webPath)
    }

    @Test fun `an offer page has the takeaway populated in businessId and missing fields get defaults`() {
        val json = """
            {"_id":"6750a1b2c3d4e5f601234567","title":"Free delivery","redemptionType":"direct_link","redemptionUrl":"https://shop.test/deal",
             "businessId":{"_id":"b1","name":"Golden Dragon","slug":"golden-dragon","town":"Rednal","city":"Birmingham","verificationLevel":0,"categories":["c1"],
               "location":{"type":"Point","coordinates":[-1.55,53.8]},"locationAccuracy":"district"},"minOrder":null}
        """.trimIndent()
        val offer = AppJson.decodeFromString(OfferDto.serializer(), json).toOffer()
        assertEquals("Golden Dragon", offer.takeaway?.name)
        assertEquals("Birmingham", offer.takeaway?.city)
        assertEquals(emptyList<HolidayHours>(), offer.takeaway?.holidayHours)
        assertFalse(offer.takeaway!!.verified)
        // Bare category ids are skipped, and a district-only position isn't used for directions
        assertTrue(offer.takeaway.cuisines.isEmpty())
        assertNull(offer.takeaway.position)
        assertEquals(0.0, offer.minOrder, 0.0)
        assertEquals("Free delivery", offer.displayLabel)
        assertEquals("https://shop.test/deal", offer.orderLink)
        assertFalse(offer.checkingAvailability)
    }

    @Test fun `an offer being rechecked is recognised`() {
        val offer = AppJson.decodeFromString(OfferDto.serializer(), """{"_id":"x","availability":"checking","business":{"_id":"b","name":"Shop","slug":"shop"}}""").toOffer()
        assertTrue(offer.checkingAvailability)
        assertEquals("shop", offer.takeaway?.slug)
    }

    @Test fun `API error messages are passed on, except server internals`() {
        assertEquals("That code is not right", ApiErrors.messageFrom("""{"statusCode":400,"message":"That code is not right"}""", 400))
        assertEquals("email must be an email, code is required", ApiErrors.messageFrom("""{"message":["email must be an email","code is required"]}""", 400))
        assertEquals("Nested", ApiErrors.messageFrom("""{"message":{"message":"Nested","code":"X"}}""", 409))
        assertEquals("TruOffers is having trouble right now. Please try again in a minute.", ApiErrors.messageFrom("""{"message":"MongoServerError: boom"}""", 500))
        assertEquals("Too many tries. Please wait a moment and try again.", ApiErrors.messageFrom("", 429))
        assertEquals("We couldn't find that.", ApiErrors.messageFrom("<html>not json</html>", 404))
    }

    @Test fun `request bodies carry their default values but not nulls`() {
        // The API refuses account deletion without confirm=DELETE, which is the property's default
        assertEquals("""{"confirm":"DELETE"}""", AppJson.encodeToString(DeleteMeBody.serializer(), DeleteMeBody()))
        // Partial updates send only what changed
        assertEquals("""{"offerAlerts":false}""", AppJson.encodeToString(UpdateMeBody.serializer(), UpdateMeBody(offerAlerts = false)))
        assertEquals("""{"email":"a@b.co","marketingEmails":false}""", AppJson.encodeToString(StartLoginBody.serializer(), StartLoginBody("a@b.co")))
    }

    @Test fun `notification extras only accept well-formed ids`() {
        assertEquals(NotificationTarget("6750a1b2c3d4e5f601234567", null), NotificationTarget.from("6750a1b2c3d4e5f601234567", null))
        assertEquals(NotificationTarget(null, "bella-napoli-leeds"), NotificationTarget.from("nope", "bella-napoli-leeds"))
        assertNull(NotificationTarget.from("../../etc", "Bad Slug!"))
        assertNull(NotificationTarget.from(null, null))
        // A paid alert's id comes along with its offer, and only with one
        val id = "6750a1b2c3d4e5f601234567"
        val alert = "6750a1b2c3d4e5f60123abcd"
        assertEquals(NotificationTarget(id, "bella-napoli-leeds", alert), NotificationTarget.from(id, "bella-napoli-leeds", alert))
        assertNull(NotificationTarget.from(id, null, "<script>")?.alertId)
        assertNull(NotificationTarget.from(null, "bella-napoli-leeds", alert)?.alertId)
    }
}
