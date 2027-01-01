package uk.co.truoffers.business.ui

import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.core.noteTarget
import uk.co.truoffers.business.BuildConfig
import uk.co.truoffers.business.data.remote.ApiClient
import uk.co.truoffers.business.push.PushTarget
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcon
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.bottomSpace
import uk.co.truoffers.business.ui.screens.AddShopScreen
import uk.co.truoffers.business.ui.screens.AlertScreen
import uk.co.truoffers.business.ui.screens.BookScreen
import uk.co.truoffers.business.ui.screens.BranchesScreen
import uk.co.truoffers.business.ui.screens.ConfirmEmailScreen
import uk.co.truoffers.business.ui.screens.CreateAccountScreen
import uk.co.truoffers.business.ui.screens.ExtrasScreen
import uk.co.truoffers.business.ui.screens.FindShopScreen
import uk.co.truoffers.business.ui.screens.FoodbellScreen
import uk.co.truoffers.business.ui.screens.ForgotPasswordScreen
import uk.co.truoffers.business.ui.screens.HolidaysScreen
import uk.co.truoffers.business.ui.screens.HoursScreen
import uk.co.truoffers.business.ui.screens.InboxScreen
import uk.co.truoffers.business.ui.screens.OfferScreen
import uk.co.truoffers.business.ui.screens.OffersScreen
import uk.co.truoffers.business.ui.screens.OpeningScreen
import uk.co.truoffers.business.ui.screens.PhotosScreen
import uk.co.truoffers.business.ui.screens.PlanScreen
import uk.co.truoffers.business.ui.screens.PostScreen
import uk.co.truoffers.business.ui.screens.ProfileScreen
import uk.co.truoffers.business.ui.screens.PromoteScreen
import uk.co.truoffers.business.ui.screens.ReportsScreen
import uk.co.truoffers.business.ui.screens.RequestScreen
import uk.co.truoffers.business.ui.screens.RequestsScreen
import uk.co.truoffers.business.ui.screens.SecurityScreen
import uk.co.truoffers.business.ui.screens.ShopScreen
import uk.co.truoffers.business.ui.screens.SignInCodeScreen
import uk.co.truoffers.business.ui.screens.SignInScreen
import uk.co.truoffers.business.ui.screens.StatsScreen
import uk.co.truoffers.business.ui.screens.SupportScreen
import uk.co.truoffers.business.ui.screens.TeamScreen
import uk.co.truoffers.business.ui.screens.TodayScreen
import uk.co.truoffers.business.ui.screens.VerifyScreen
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

private val LONG_ID = Regex("^[a-f0-9]{24}$")

@Composable
fun BusinessRoot(app: AppContainer, tapped: StateFlow<PushTarget?> = MutableStateFlow(null), onTapHandled: () -> Unit = {}) {
    val controller = rememberNavController()
    val context = LocalContext.current
    val messages = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val say: (String) -> Unit = remember(messages, scope) {
        { text ->
            scope.launch {
                messages.currentSnackbarData?.dismiss()
                messages.showSnackbar(text)
            }
        }
    }
    val nav = remember(controller, context) {
        Nav(controller) { url -> if (!Web.open(context, ApiClient.siteUrl(url))) say("There’s no browser on this phone to open that.") }
    }
    val start: Any = remember { if (app.session.user.value == null) SignInRoute else OpeningRoute }
    val shop by app.shops.current.collectAsStateWithLifecycle()
    val entry by controller.currentBackStackEntryAsState()

    // Signed out, here or by the API: everything of theirs goes
    LaunchedEffect(Unit) {
        app.session.user.map { it == null }.distinctUntilChanged().drop(1).collect { signedOut ->
            if (signedOut) {
                app.shops.clear()
                nav.restart(SignInRoute)
            }
        }
    }
    LaunchedEffect(Unit) { app.session.expired.collect { say("Please sign in again.") } }

    // A tapped notification, once their takeaways are loaded (after signing in, if they had to)
    val target by tapped.collectAsStateWithLifecycle()
    val loaded = shop != null && entry?.destination?.let { !it.hasRoute<OpeningRoute>() && !it.hasRoute<SignInRoute>() } == true
    LaunchedEffect(target, loaded) {
        val to = target ?: return@LaunchedEffect
        if (!loaded) return@LaunchedEffect
        onTapHandled()
        if (to.businessId != null && LONG_ID.matches(to.businessId) && to.businessId != app.shops.current.value?.business?.id) bestEffort { app.shops.select(to.businessId) }
        noteTarget(to.link, BuildConfig.SITE_URL)?.let(nav::to)
    }

    CompositionLocalProvider(LocalApp provides app, LocalSay provides say, LocalMessages provides messages) {
        Box(Modifier.fillMaxSize().background(Tone.White)) {
            Column(Modifier.fillMaxSize()) {
                NavHost(
                    navController = controller,
                    startDestination = start,
                    modifier = Modifier.weight(1f),
                    enterTransition = { if (sameLevel(initialState.destination, targetState.destination)) fadeIn(tween(160)) else slideInHorizontally(tween(260)) { it / 5 } + fadeIn(tween(220)) },
                    exitTransition = { fadeOut(tween(140)) },
                    popEnterTransition = { fadeIn(tween(180)) },
                    popExitTransition = { if (sameLevel(initialState.destination, targetState.destination)) fadeOut(tween(140)) else slideOutHorizontally(tween(220)) { it / 5 } + fadeOut(tween(180)) },
                ) {
                    composable<SignInRoute> { SignInScreen(nav) }
                    composable<SignInCodeRoute> { SignInCodeScreen(nav, it.toRoute()) }
                    composable<ForgotPasswordRoute> { ForgotPasswordScreen(nav, it.toRoute<ForgotPasswordRoute>().email) }
                    composable<CreateAccountRoute> { CreateAccountScreen(nav) }
                    composable<ConfirmEmailRoute> { ConfirmEmailScreen(nav) }
                    composable<OpeningRoute> { OpeningScreen(nav) }
                    composable<FindShopRoute> { FindShopScreen(nav, it.toRoute<FindShopRoute>().start) }
                    composable<AddShopRoute> { AddShopScreen(nav) }
                    composable<VerifyRoute> { VerifyScreen(nav, it.toRoute<VerifyRoute>().claimId) }

                    // These all show the current takeaway, which is there once OpeningRoute has run. After Android has closed the
                    // app in the background they come back first, without it: load it again
                    fun guarded(screen: @Composable () -> Unit): @Composable () -> Unit = { if (shop != null) screen() else OpeningScreen(nav, stay = true) }
                    composable<TodayRoute> { guarded { TodayScreen(nav) }() }
                    composable<OffersRoute> { guarded { OffersScreen(nav) }() }
                    composable<StatsRoute> { guarded { StatsScreen(nav) }() }
                    composable<ShopRoute> { guarded { ShopScreen(nav) }() }
                    composable<OfferRoute> { val route = it.toRoute<OfferRoute>(); guarded { OfferScreen(nav, route.id) }() }
                    composable<PostRoute> { val route = it.toRoute<PostRoute>(); guarded { PostScreen(nav, route.offerId) }() }
                    composable<InboxRoute> { guarded { InboxScreen(nav) }() }
                    composable<PromoteRoute> { val route = it.toRoute<PromoteRoute>(); guarded { PromoteScreen(nav, route.offerId) }() }
                    composable<BookRoute> { val route = it.toRoute<BookRoute>(); guarded { BookScreen(nav, route) }() }
                    composable<ExtrasRoute> { guarded { ExtrasScreen(nav) }() }
                    composable<AlertRoute> { guarded { AlertScreen(nav) }() }
                    composable<ProfileRoute> { guarded { ProfileScreen(nav) }() }
                    composable<PhotosRoute> { guarded { PhotosScreen(nav) }() }
                    composable<HoursRoute> { guarded { HoursScreen(nav) }() }
                    composable<HolidaysRoute> { guarded { HolidaysScreen(nav) }() }
                    composable<FoodbellRoute> { guarded { FoodbellScreen(nav) }() }
                    composable<TeamRoute> { guarded { TeamScreen(nav) }() }
                    composable<BranchesRoute> { guarded { BranchesScreen(nav) }() }
                    composable<PlanRoute> { guarded { PlanScreen(nav) }() }
                    composable<ReportsRoute> { guarded { ReportsScreen(nav) }() }
                    composable<SecurityRoute> { guarded { SecurityScreen(nav) }() }
                    composable<SupportRoute> { guarded { SupportScreen(nav) }() }
                    composable<RequestsRoute> { guarded { RequestsScreen(nav) }() }
                    composable<RequestRoute> { val route = it.toRoute<RequestRoute>(); guarded { RequestScreen(nav, route.id) }() }
                }
                val here = entry?.destination
                if (here != null && shop != null && here.isTab()) BottomBar(here, nav)
            }
            SnackbarHost(messages, Modifier.align(Alignment.BottomCenter).imePadding().padding(bottom = 96.dp)) { data ->
                Snackbar(data, shape = RoundedCornerShape(16.dp), containerColor = Tone.Ink, contentColor = Tone.White, modifier = Modifier.padding(horizontal = 24.dp))
            }
        }
    }
}

private enum class Tab(val route: Any, val label: String, val icon: LineIcon) {
    TODAY(TodayRoute, "Today", LineIcons.Home),
    OFFERS(OffersRoute, "Offers", LineIcons.Tag),
    STATS(StatsRoute, "Stats", LineIcons.Chart),
    SHOP(ShopRoute, "Shop", LineIcons.Shop),
}

private fun Tab.isAt(here: NavDestination) = here.hasRoute(route::class)
private fun NavDestination.isTab() = Tab.entries.any { it.isAt(this) }
private fun sameLevel(from: NavDestination, to: NavDestination) = from.isTab() && to.isTab()

@Composable
private fun BottomBar(here: NavDestination, nav: Nav) {
    Column(Modifier.fillMaxWidth().background(Tone.White)) {
        Divider()
        Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 7.dp, bottom = bottomSpace(26.dp) - 8.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            TabButton(Tab.TODAY, here, nav)
            TabButton(Tab.OFFERS, here, nav)
            Box(
                Modifier.size(56.dp).clip(RoundedCornerShape(18.dp)).background(Tone.Yellow).clickable(role = Role.Button) { nav.go(PostRoute()) },
                contentAlignment = Alignment.Center,
            ) { Glyph(LineIcons.Plus, Tone.Ink, size = 28.dp, weight = 2.4f, label = "Post an offer") }
            TabButton(Tab.STATS, here, nav)
            TabButton(Tab.SHOP, here, nav)
        }
    }
}

@Composable
private fun TabButton(tab: Tab, here: NavDestination, nav: Nav) {
    val on = tab.isAt(here)
    val color = if (on) Tone.Green else Tone.Tab
    Column(
        Modifier.width(64.dp).heightIn(min = 56.dp).clip(RoundedCornerShape(14.dp)).selectable(selected = on, role = Role.Tab) { if (!on) nav.tab(tab.route) },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
    ) {
        Glyph(tab.icon, color, size = 24.dp, weight = if (on) 2.4f else 2f)
        Text(tab.label, style = if (on) Type.Bold12 else Type.Mid12, color = color, maxLines = 1)
    }
}
