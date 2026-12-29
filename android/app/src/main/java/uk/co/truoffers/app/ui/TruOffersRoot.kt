package uk.co.truoffers.app.ui

import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Storefront
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ShortNavigationBarItemDefaults
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.WideNavigationRailDefaults
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteDefaults
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteItem
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffold
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffoldValue
import androidx.compose.material3.adaptive.navigationsuite.rememberNavigationSuiteScaffoldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import kotlinx.coroutines.flow.StateFlow
import uk.co.truoffers.app.AppContainer
import uk.co.truoffers.app.data.repository.AccountEvent
import uk.co.truoffers.app.push.NotificationTarget
import uk.co.truoffers.app.ui.components.LocalNavAnimatedScope
import uk.co.truoffers.app.ui.components.LocalSharedTransitionScope
import uk.co.truoffers.app.ui.navigation.AccountRoute
import uk.co.truoffers.app.ui.navigation.ChooseLocationRoute
import uk.co.truoffers.app.ui.navigation.FollowingRoute
import uk.co.truoffers.app.ui.navigation.HomeRoute
import uk.co.truoffers.app.ui.navigation.NotificationSettingsRoute
import uk.co.truoffers.app.ui.navigation.OfferRoute
import uk.co.truoffers.app.ui.navigation.OnboardingRoute
import uk.co.truoffers.app.ui.navigation.PreferencesRoute
import uk.co.truoffers.app.ui.navigation.SavedRoute
import uk.co.truoffers.app.ui.navigation.SignInRoute
import uk.co.truoffers.app.ui.navigation.TakeawayRoute
import uk.co.truoffers.app.ui.screens.account.AccountScreen
import uk.co.truoffers.app.ui.screens.account.NotificationSettingsScreen
import uk.co.truoffers.app.ui.screens.account.PreferencesScreen
import uk.co.truoffers.app.ui.screens.account.SignInScreen
import uk.co.truoffers.app.ui.screens.following.FollowingScreen
import uk.co.truoffers.app.ui.screens.location.ChooseLocationScreen
import uk.co.truoffers.app.ui.screens.offer.OfferScreen
import uk.co.truoffers.app.ui.screens.offers.HomeScreen
import uk.co.truoffers.app.ui.screens.onboarding.OnboardingScreen
import uk.co.truoffers.app.ui.screens.saved.SavedScreen
import uk.co.truoffers.app.ui.screens.takeaway.TakeawayScreen

private data class Tab(val route: Any, val label: String, val icon: ImageVector, val selectedIcon: ImageVector)

private val TABS = listOf(
    Tab(HomeRoute, "Home", Icons.Outlined.Home, Icons.Rounded.Home),
    Tab(FollowingRoute, "Following", Icons.Outlined.Storefront, Icons.Rounded.Storefront),
    Tab(SavedRoute, "Saved", Icons.Outlined.FavoriteBorder, Icons.Rounded.Favorite),
    Tab(AccountRoute, "Profile", Icons.Outlined.Person, Icons.Rounded.Person),
)

/** Navigation actions the screens use. */
class AppNavigator(private val nav: NavHostController) {
    fun back() { nav.popBackStack() }
    fun offer(id: String, origin: String = "link", alertId: String? = null) = nav.navigate(OfferRoute(id, origin, alertId)) { launchSingleTop = true }
    fun takeaway(slug: String) = nav.navigate(TakeawayRoute(slug)) { launchSingleTop = true }
    fun signIn(reason: String? = null) = nav.navigate(SignInRoute(reason)) { launchSingleTop = true }
    fun chooseLocation() = nav.navigate(ChooseLocationRoute) { launchSingleTop = true }
    fun preferences() = nav.navigate(PreferencesRoute) { launchSingleTop = true }
    fun notificationSettings() = nav.navigate(NotificationSettingsRoute) { launchSingleTop = true }

    fun tab(route: Any) = nav.navigate(route) {
        popUpTo(nav.graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }

    /** After onboarding: the offers, with onboarding gone from the back stack. */
    fun finishOnboarding() = nav.navigate(HomeRoute) {
        popUpTo(OnboardingRoute) { inclusive = true }
        launchSingleTop = true
    }
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun TruOffersRoot(container: AppContainer, onboarded: Boolean, pendingTarget: StateFlow<NotificationTarget?>, onTargetHandled: () -> Unit) {
    val nav = rememberNavController()
    val navigator = remember(nav) { AppNavigator(nav) }
    val snackbar = remember { SnackbarHostState() }
    val uiScope = rememberCoroutineScope()
    val backStack by nav.currentBackStackEntryAsState()
    val destination = backStack?.destination
    val onTab = TABS.any { tab -> destination?.hierarchy?.any { it.hasRoute(tab.route::class) } == true }
    val navState = rememberNavigationSuiteScaffoldState(NavigationSuiteScaffoldValue.Hidden)
    // Fixed for the life of the screen: finishing onboarding navigates on, it doesn't swap the graph's start
    val start: Any = remember { if (onboarded) HomeRoute else OnboardingRoute }

    LaunchedEffect(onTab) { if (onTab) navState.show() else navState.hide() }

    // A tapped notification opens its offer or takeaway (once the offers are showing)
    val target by pendingTarget.collectAsStateWithLifecycle()
    LaunchedEffect(target, destination) {
        val t = target ?: return@LaunchedEffect
        if (destination == null || destination.hasRoute(OnboardingRoute::class)) return@LaunchedEffect
        when {
            t.offerId != null -> navigator.offer(t.offerId, alertId = t.alertId)
            t.takeawaySlug != null -> navigator.takeaway(t.takeawaySlug)
        }
        onTargetHandled()
    }

    LaunchedEffect(Unit) {
        container.account.events.collect { event ->
            if (event is AccountEvent.SessionExpired) snackbar.showSnackbar("You've been signed out. Sign in again to see your saved offers.")
        }
    }

    CompositionLocalProvider(LocalAppContainer provides container, LocalSnackbar provides snackbar, LocalUiScope provides uiScope) {
        Box(Modifier.fillMaxSize()) {
            NavigationSuiteScaffold(
                navigationItems = {
                    TABS.forEach { tab ->
                        val selected = destination?.hierarchy?.any { it.hasRoute(tab.route::class) } == true
                        NavigationSuiteItem(
                            selected = selected,
                            onClick = { navigator.tab(tab.route) },
                            icon = { Icon(if (selected) tab.selectedIcon else tab.icon, contentDescription = null) },
                            label = { Text(tab.label, fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium) },
                            colors = ShortNavigationBarItemDefaults.colors(
                                selectedIconColor = MaterialTheme.colorScheme.primary,
                                selectedTextColorTopIconPosition = MaterialTheme.colorScheme.primary,
                                selectedTextColorStartIconPosition = MaterialTheme.colorScheme.primary,
                                selectedIndicatorColor = Color.Transparent,
                                unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            ),
                        )
                    }
                },
                state = navState,
                navigationSuiteColors = NavigationSuiteDefaults.colors(
                    shortNavigationBarContainerColor = MaterialTheme.colorScheme.surfaceContainerLowest,
                    shortNavigationBarContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    wideNavigationRailColors = WideNavigationRailDefaults.colors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                ),
                containerColor = MaterialTheme.colorScheme.surface,
            ) {
                SharedTransitionLayout {
                    CompositionLocalProvider(LocalSharedTransitionScope provides this) {
                        AppNavHost(nav, navigator, start)
                    }
                }
            }
            SnackbarHost(
                snackbar,
                Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = if (onTab) 88.dp else 104.dp),
            )
        }
    }
}

@Composable
private fun AppNavHost(nav: NavHostController, navigator: AppNavigator, start: Any) {
    NavHost(navController = nav, startDestination = start) {
        composable<OnboardingRoute> {
            Animated { OnboardingScreen(onFinished = navigator::finishOnboarding) }
        }
        composable<HomeRoute> {
            Animated { HomeScreen(navigator) }
        }
        composable<FollowingRoute> {
            Animated { FollowingScreen(navigator) }
        }
        composable<SavedRoute> {
            Animated { SavedScreen(navigator) }
        }
        composable<AccountRoute> {
            Animated { AccountScreen(navigator) }
        }
        composable<OfferRoute> { entry ->
            val route = entry.toRoute<OfferRoute>()
            Animated { OfferScreen(route.id, route.origin, navigator, route.alertId) }
        }
        composable<TakeawayRoute> { entry ->
            val route = entry.toRoute<TakeawayRoute>()
            Animated { TakeawayScreen(route.slug, navigator) }
        }
        composable<SignInRoute> { entry ->
            Animated { SignInScreen(entry.toRoute<SignInRoute>().reason, onDone = navigator::back, onBack = navigator::back) }
        }
        composable<ChooseLocationRoute> {
            Animated { ChooseLocationScreen(onDone = navigator::back, onBack = navigator::back) }
        }
        composable<PreferencesRoute> {
            Animated { PreferencesScreen(onBack = navigator::back) }
        }
        composable<NotificationSettingsRoute> {
            Animated { NotificationSettingsScreen(navigator) }
        }
    }
}

/** Hands each destination's animation scope to the shared elements inside it. */
@Composable
private fun androidx.compose.animation.AnimatedContentScope.Animated(content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalNavAnimatedScope provides this, content = content)
}
