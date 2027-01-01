package uk.co.truoffers.business.ui

import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import uk.co.truoffers.business.core.UK
import uk.co.truoffers.business.data.remote.AlertRulesDto
import uk.co.truoffers.business.data.remote.BusinessDto
import uk.co.truoffers.business.data.remote.CouponDto
import uk.co.truoffers.business.data.remote.FigureDto
import uk.co.truoffers.business.data.remote.InsightsDto
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.data.remote.OpenClaimDto
import uk.co.truoffers.business.data.remote.PlanDto
import uk.co.truoffers.business.data.remote.SubscriptionDto
import uk.co.truoffers.business.ui.screens.areaWords
import uk.co.truoffers.business.ui.screens.busiest
import uk.co.truoffers.business.ui.screens.canSendNow
import uk.co.truoffers.business.ui.screens.changeBody
import uk.co.truoffers.business.ui.screens.changeWords
import uk.co.truoffers.business.ui.screens.couponWords
import uk.co.truoffers.business.ui.screens.looksLikePhone
import uk.co.truoffers.business.ui.screens.savedWords
import uk.co.truoffers.business.ui.screens.startsNow
import uk.co.truoffers.business.ui.screens.tidyPostcode
import uk.co.truoffers.business.ui.screens.verificationWords
import uk.co.truoffers.business.ui.screens.withScheme
import java.time.ZonedDateTime

class ScreenWordsTest {
    @Test fun `tidies a postcode`() {
        assertEquals("B24 9EP", tidyPostcode("b249ep"))
        assertEquals("EC1A 1BB", tidyPostcode(" ec1a-1bb "))
        for (bad in listOf("", "B24", "12345", "B24 9EPX")) assertNull(bad, tidyPostcode(bad))
    }

    @Test fun `phones and links as people type them`() {
        assertTrue(looksLikePhone("0121 496 0123"))
        assertTrue(looksLikePhone("+44 7700 900123"))
        assertFalse(looksLikePhone("999"))
        assertEquals("https://shop.test", withScheme("shop.test"))
        assertEquals("http://shop.test", withScheme("http://shop.test"))
    }

    @Test fun `the week against the one before`() {
        assertEquals("3 more than last week", changeWords(FigureDto(5, 2)))
        assertEquals("3 fewer than last week", changeWords(FigureDto(2, 5)))
        assertEquals("Same as last week", changeWords(FigureDto(2, 2)))
        assertEquals("It starts with a live offer", changeWords(FigureDto()))
    }

    @Test fun `the best day, when there was one`() {
        fun day(day: String, views: Int) = buildJsonObject { put("day", day); put("impressions", views) }
        assertNull(busiest(InsightsDto(series = listOf(day("2026-12-30", 0)))))
        assertTrue(busiest(InsightsDto(series = listOf(day("2026-12-29", 1), day("2026-12-30", 12))))!!.endsWith(", 12 views"))
    }

    @Test fun `alerts go out in the day only`() {
        val rules = AlertRulesDto(fromHour = 9, untilHour = 21)
        fun at(hour: Int) = canSendNow(rules, ZonedDateTime.of(2026, 12, 31, hour, 0, 0, 0, UK))
        assertFalse(at(8))
        assertTrue(at(9))
        assertTrue(at(20))
        assertFalse(at(21))
    }

    @Test fun `says what our team checks`() {
        assertEquals("Saved", savedWords(emptyList()))
        assertEquals("Saved. We’ll check your new phone number and order link before it shows.", savedWords(listOf("phone", "orderUrl")))
    }

    @Test fun `where they deliver`() {
        val shop = BusinessDto(id = "1", name = "Dial A Curry")
        assertEquals("Set miles", areaWords(shop))
        assertEquals("3 miles", areaWords(shop.copy(deliveryRadiusMiles = 3.0)))
        assertEquals("B23, B24", areaWords(shop.copy(deliveryRadiusMiles = 3.0, deliveryAreas = listOf("B23", "B24"))))
    }

    @Test fun `how far the check of their takeaway has come`() {
        val manage = ManageDto(BusinessDto(id = "1", name = "Dial A Curry"))
        assertEquals("Start", verificationWords(manage))
        assertEquals("Being checked", verificationWords(manage.copy(openClaim = OpenClaimDto("c", "pending"))))
        assertEquals("We need more", verificationWords(manage.copy(openClaim = OpenClaimDto("c", "info_requested"))))
    }

    private val standard = PlanDto("standard", "Standard", monthlyPrice = 19.99, annualPrice = 199.9)
    private val professional = PlanDto("professional", "Professional", monthlyPrice = 39.99, annualPrice = 399.9)
    private val plans = listOf(standard, professional)

    @Test fun `a dearer plan starts now and a cheaper one at the renewal`() {
        val sub = SubscriptionDto(planKey = "standard", interval = "monthly", price = 19.99, currentPeriodEnd = "2027-01-20T10:00:00.000Z")
        assertTrue(startsNow(sub, plans, professional, "monthly"))
        assertTrue("We charge the difference" in changeBody(sub, plans, professional, "monthly"))
        val onPro = sub.copy(planKey = "professional", price = 39.99)
        assertFalse(startsNow(onPro, plans, standard, "monthly"))
        assertTrue(changeBody(onPro, plans, standard, "monthly"), changeBody(onPro, plans, standard, "monthly").startsWith("It starts on 20 Jan, at £19.99 + VAT a month."))
        // Yearly costs less by the month, so the API leaves it until the renewal
        assertFalse(startsNow(sub, plans, standard, "annual"))
    }

    @Test fun `discounts in words`() {
        assertEquals("20% off your first payment", couponWords(CouponDto("A", percentOff = 20.0)))
        assertEquals("£5 off for 3 months", couponWords(CouponDto("A", amountOff = 5.0, duration = "repeating", durationInMonths = 3)))
        assertEquals("50% off every payment", couponWords(CouponDto("A", percentOff = 50.0, duration = "forever")))
    }
}
