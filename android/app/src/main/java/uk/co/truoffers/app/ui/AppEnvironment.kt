package uk.co.truoffers.app.ui

import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import uk.co.truoffers.app.AppContainer
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.Takeaway
import uk.co.truoffers.app.data.remote.ApiException

val LocalAppContainer = staticCompositionLocalOf<AppContainer> { error("AppContainer not provided") }
val LocalSnackbar = staticCompositionLocalOf<SnackbarHostState> { error("SnackbarHostState not provided") }

/** A scope that outlives screens, for snackbars with Undo that should finish even after navigating away. */
val LocalUiScope = staticCompositionLocalOf<CoroutineScope> { error("UI scope not provided") }

/** A ViewModel built from the app's container; [key] separates instances (one per offer id, say). */
@Composable
inline fun <reified VM : ViewModel> appViewModel(key: String? = null, crossinline create: (AppContainer) -> VM): VM {
    val container = LocalAppContainer.current
    return viewModel(key = key, factory = viewModelFactory { initializer { create(container) } })
}

/**
 * Save or unsave an offer from anywhere: signed-out people are sent to sign in; otherwise it happens at once, with a
 * snackbar to undo it.
 */
@Composable
fun rememberSaveOffer(onNeedSignIn: (reason: String) -> Unit): (Offer) -> Unit {
    val container = LocalAppContainer.current
    val snackbar = LocalSnackbar.current
    val scope = LocalUiScope.current
    val haptics = LocalHapticFeedback.current
    return remember(container, snackbar, scope) {
        { offer ->
            if (!container.account.signedIn) {
                onNeedSignIn("save")
            } else {
                scope.launch {
                    try {
                        val saved = container.account.toggleSave(offer.id)
                        if (saved) container.analytics.track("save_offer", offer.id, offer.takeawayId)
                        snackbar.currentSnackbarData?.dismiss()
                        val result = snackbar.showSnackbar(if (saved) "Saved to your offers" else "Removed from saved", actionLabel = "Undo", duration = SnackbarDuration.Short)
                        if (result == SnackbarResult.ActionPerformed) container.account.toggleSave(offer.id)
                    } catch (e: ApiException) {
                        haptics.performHapticFeedback(HapticFeedbackType.Reject)
                        snackbar.showSnackbar(e.message)
                    }
                }
            }
        }
    }
}

/** Follow or unfollow a takeaway, the same way. */
@Composable
fun rememberFollowTakeaway(onNeedSignIn: (reason: String) -> Unit): (Takeaway) -> Unit {
    val container = LocalAppContainer.current
    val snackbar = LocalSnackbar.current
    val scope = LocalUiScope.current
    val haptics = LocalHapticFeedback.current
    return remember(container, snackbar, scope) {
        { takeaway ->
            if (!container.account.signedIn) {
                onNeedSignIn("follow")
            } else {
                scope.launch {
                    try {
                        val following = container.account.toggleFollow(takeaway.id)
                        snackbar.currentSnackbarData?.dismiss()
                        val message = if (following) "Following ${takeaway.name}. We'll tell you about new offers." else "Stopped following ${takeaway.name}"
                        val result = snackbar.showSnackbar(message, actionLabel = "Undo", duration = SnackbarDuration.Short)
                        if (result == SnackbarResult.ActionPerformed) container.account.toggleFollow(takeaway.id)
                    } catch (e: ApiException) {
                        haptics.performHapticFeedback(HapticFeedbackType.Reject)
                        snackbar.showSnackbar(e.message)
                    }
                }
            }
        }
    }
}
