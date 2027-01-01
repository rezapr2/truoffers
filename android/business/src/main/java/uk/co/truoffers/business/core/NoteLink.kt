package uk.co.truoffers.business.core

/** The screens a message from TruOffers can lead to. */
sealed interface NoteTarget {
    data object Today : NoteTarget
    data object Offers : NoteTarget
    data class Offer(val id: String) : NoteTarget
    data object Verification : NoteTarget
    data object Promote : NoteTarget
    data object Plan : NoteTarget
    data object Stats : NoteTarget
    data object Reports : NoteTarget
    data object Profile : NoteTarget
    data object Extras : NoteTarget
    data object Team : NoteTarget
    data object Foodbell : NoteTarget
    data object Support : NoteTarget
    data class Ticket(val id: String) : NoteTarget
    data object Claim : NoteTarget

    /** Something only the website has */
    data class Website(val path: String) : NoteTarget
}

private val ID = Regex("^[a-f0-9]{24}$")

/**
 * Where a notification's link leads. The API writes them as the website's paths ("/dashboard/offers?tab=rejected"), for
 * the website's own inbox; [site] is its address, for the ones written in full. Null for anything that isn't ours.
 */
fun noteTarget(link: String?, site: String): NoteTarget? {
    val text = link?.trim()?.removePrefix(site.trimEnd('/')) ?: return null
    if (!text.startsWith("/") || text.startsWith("//")) return null
    val path = text.substringBefore('#').substringBefore('?').trimEnd('/')
    val parts = path.split('/').filter { it.isNotEmpty() }
    return when (parts.firstOrNull()) {
        "dashboard" -> when (parts.getOrNull(1)) {
            null -> NoteTarget.Today
            "offers" -> parts.getOrNull(2)?.takeIf { ID.matches(it) }?.let { NoteTarget.Offer(it) } ?: NoteTarget.Offers
            "verification" -> NoteTarget.Verification
            "promote" -> NoteTarget.Promote
            "billing" -> NoteTarget.Plan
            "insights" -> NoteTarget.Stats
            "reports" -> NoteTarget.Reports
            "profile" -> NoteTarget.Profile
            "team" -> NoteTarget.Team
            "foodbell" -> NoteTarget.Foodbell
            "support" -> NoteTarget.Support
            // An order for our team's work has a page of its own there
            "addons" -> if (parts.size > 2) NoteTarget.Website(text) else NoteTarget.Extras
            else -> NoteTarget.Website(text)
        }
        "support" -> parts.getOrNull(1)?.takeIf { ID.matches(it) }?.let { NoteTarget.Ticket(it) } ?: NoteTarget.Support
        "claim-your-business" -> NoteTarget.Claim
        else -> NoteTarget.Website(text)
    }
}
