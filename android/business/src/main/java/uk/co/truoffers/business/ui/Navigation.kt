package uk.co.truoffers.business.ui

import androidx.navigation.NavHostController
import kotlinx.serialization.Serializable
import uk.co.truoffers.business.core.NoteTarget

// Before there is a session
@Serializable data object SignInRoute
@Serializable data class SignInCodeRoute(val challenge: String, val phoneHint: String? = null, val devCode: String? = null)
@Serializable data class ForgotPasswordRoute(val email: String = "")
@Serializable data object CreateAccountRoute
@Serializable data object ConfirmEmailRoute

/** Loads their takeaways and goes to the right place. */
@Serializable data object OpeningRoute

// Claiming a takeaway. [start]: the first screen of someone who has none yet
@Serializable data class FindShopRoute(val start: Boolean = false)
@Serializable data object AddShopRoute
@Serializable data class VerifyRoute(val claimId: String)

// The bar at the bottom
@Serializable data object TodayRoute
@Serializable data object OffersRoute
@Serializable data object StatsRoute
@Serializable data object ShopRoute

@Serializable data class OfferRoute(val id: String)
@Serializable data class PostRoute(val offerId: String? = null)
@Serializable data object InboxRoute
@Serializable data class PromoteRoute(val offerId: String? = null)
@Serializable data class BookRoute(val product: String, val offerId: String? = null)
@Serializable data object ExtrasRoute
@Serializable data object AlertRoute
@Serializable data object ProfileRoute
@Serializable data object PhotosRoute
@Serializable data object HoursRoute
@Serializable data object HolidaysRoute
@Serializable data object FoodbellRoute
@Serializable data object TeamRoute
@Serializable data object BranchesRoute
@Serializable data object PlanRoute
@Serializable data object ReportsRoute
@Serializable data object SecurityRoute
@Serializable data object SupportRoute
@Serializable data object RequestsRoute
@Serializable data class RequestRoute(val id: String)

/** What screens use to move on. */
class Nav(private val controller: NavHostController, private val openWeb: (String) -> Unit) {
    fun go(route: Any) = controller.navigate(route) { launchSingleTop = true }

    fun back() {
        // Never off the first screen
        if (controller.previousBackStackEntry != null) controller.popBackStack()
    }

    /** One of the bottom bar's screens, as it was left. */
    fun tab(route: Any) = controller.navigate(route) {
        popUpTo(TodayRoute) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }

    /** Done with this screen: it goes, and one of the bottom bar's comes to the front. */
    fun finish(route: Any) {
        controller.popBackStack()
        tab(route)
    }

    /** Leaves everything behind: signing in or out, a finished claim, another takeaway. */
    fun restart(route: Any = OpeningRoute) = controller.navigate(route) { popUpTo(0) { inclusive = true } }

    /** In place of this screen. */
    fun swap(route: Any) {
        val here = controller.currentDestination?.id
        controller.navigate(route) { if (here != null) popUpTo(here) { inclusive = true } }
    }

    /** A page on the website, or anywhere else on the web. */
    fun web(url: String) = openWeb(url)

    fun to(target: NoteTarget) {
        when (target) {
            NoteTarget.Today -> tab(TodayRoute)
            NoteTarget.Offers -> tab(OffersRoute)
            NoteTarget.Stats -> tab(StatsRoute)
            is NoteTarget.Offer -> go(OfferRoute(target.id))
            NoteTarget.Promote -> go(PromoteRoute())
            NoteTarget.Plan -> go(PlanRoute)
            NoteTarget.Reports -> go(ReportsRoute)
            NoteTarget.Profile -> go(ProfileRoute)
            NoteTarget.Extras -> go(ExtrasRoute)
            NoteTarget.Team -> go(TeamRoute)
            NoteTarget.Foodbell -> go(FoodbellRoute)
            NoteTarget.Support -> go(RequestsRoute)
            is NoteTarget.Ticket -> go(RequestRoute(target.id))
            // The Shop screen knows which claim is open
            NoteTarget.Verification -> tab(ShopRoute)
            NoteTarget.Claim -> go(FindShopRoute())
            is NoteTarget.Website -> web(target.path)
        }
    }
}
