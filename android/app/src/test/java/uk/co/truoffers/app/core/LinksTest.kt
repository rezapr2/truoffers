package uk.co.truoffers.app.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LinksTest {
    @Test fun `order links carry the website's referral parameters and click id`() {
        assertEquals(
            "https://shop.test/order?x=1&utm_source=truoffers&utm_medium=referral&utm_campaign=6750a1b2c3d4e5f601234567&tro=c0123456789abcdef0123#menu",
            ReferralLinks.referralUrl("https://shop.test/order?x=1#menu", "6750a1b2c3d4e5f601234567", "c0123456789abcdef0123"),
        )
    }

    @Test fun `existing referral parameters are replaced, not repeated`() {
        val url = ReferralLinks.referralUrl("https://shop.test/?utm_source=google&utm_campaign=old", "listing", null)
        assertEquals("https://shop.test/?utm_source=truoffers&utm_campaign=listing&utm_medium=referral", url)
    }

    @Test fun `an odd campaign becomes listing and other links are left alone`() {
        assertTrue(ReferralLinks.referralUrl("https://shop.test/", "not safe!", null).contains("utm_campaign=listing"))
        assertEquals("tel:01131234567", ReferralLinks.referralUrl("tel:01131234567", "x", null))
        assertEquals("not a url", ReferralLinks.referralUrl("not a url", "x", null))
    }

    @Test fun `click ids look like the website's`() {
        val id = ReferralLinks.newClickId()
        assertTrue(id, Regex("^c[0-9a-f]{20}$").matches(id))
        assertFalse(id == ReferralLinks.newClickId())
    }

    @Test fun `postcodes are tidied and checked like the API`() {
        assertEquals("LS6 1AA", Postcodes.normalise("ls61aa"))
        assertEquals("M14 5TQ", Postcodes.normalise("  m14 5tq "))
        assertEquals("SW1A 1AA", Postcodes.normalise("sw1a1aa"))
        assertEquals("LS6", Postcodes.normalise("ls6"))
        assertTrue(Postcodes.isPostcodeOrDistrict("LS6 1AA"))
        assertTrue(Postcodes.isPostcodeOrDistrict("ls6"))
        assertFalse(Postcodes.isPostcodeOrDistrict("Leeds"))
        assertFalse(Postcodes.isPostcodeOrDistrict("12345"))
    }
}
