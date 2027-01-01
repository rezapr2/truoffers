package uk.co.truoffers.business.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NoteLinkTest {
    private val site = "https://truoffers.co.uk"
    private val id = "64b0c0ffee64b0c0ffee64b0"
    private fun to(link: String?) = noteTarget(link, site)

    @Test fun `every link the API writes has a screen`() {
        // backend: grep "link: '/" in src
        assertEquals(NoteTarget.Today, to("/dashboard"))
        assertEquals(NoteTarget.Offers, to("/dashboard/offers?tab=rejected"))
        assertEquals(NoteTarget.Verification, to("/dashboard/verification"))
        assertEquals(NoteTarget.Promote, to("/dashboard/promote"))
        assertEquals(NoteTarget.Plan, to("/dashboard/billing"))
        assertEquals(NoteTarget.Reports, to("/dashboard/reports"))
        assertEquals(NoteTarget.Profile, to("/dashboard/profile"))
        assertEquals(NoteTarget.Extras, to("/dashboard/addons"))
        assertEquals(NoteTarget.Team, to("/dashboard/team"))
        assertEquals(NoteTarget.Support, to("/dashboard/support"))
        assertEquals(NoteTarget.Stats, to("/dashboard/insights"))
        assertEquals(NoteTarget.Claim, to("/claim-your-business"))
        assertEquals(NoteTarget.Ticket(id), to("/support/$id"))
    }

    @Test fun `knows an offer, an order and a full address`() {
        assertEquals(NoteTarget.Offer(id), to("/dashboard/offers/$id"))
        assertEquals(NoteTarget.Website("/dashboard/addons/orders/$id"), to("/dashboard/addons/orders/$id"))
        assertEquals(NoteTarget.Ticket(id), to("$site/support/$id?t=abc"))
        assertEquals(NoteTarget.Website("/help"), to("/help"))
    }

    @Test fun `nothing that isn't ours`() {
        assertNull(to(null))
        assertNull(to("https://example.com/dashboard"))
        assertNull(to("//example.com"))
        assertNull(to("javascript:alert(1)"))
    }
}
