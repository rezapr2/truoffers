package uk.co.truoffers.app.ui.navigation

import kotlinx.serialization.Serializable

@Serializable data object OnboardingRoute

// The four tabs
@Serializable data object HomeRoute
@Serializable data object FollowingRoute
@Serializable data object SavedRoute
@Serializable data object AccountRoute

/**
 * [origin] says which card opened it, so the photo and badge fly from that card ("link" when there was none). [alertId]
 * is the paid alert it was opened from, if any.
 */
@Serializable data class OfferRoute(val id: String, val origin: String = "link", val alertId: String? = null)
@Serializable data class TakeawayRoute(val slug: String)

/** [reason]: why sign-in was asked for ("save", "follow"), for the screen's opening line. */
@Serializable data class SignInRoute(val reason: String? = null)
@Serializable data object ChooseLocationRoute
@Serializable data object PreferencesRoute
@Serializable data object NotificationSettingsRoute
