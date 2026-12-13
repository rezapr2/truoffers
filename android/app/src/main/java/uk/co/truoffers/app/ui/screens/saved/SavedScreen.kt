package uk.co.truoffers.app.ui.screens.saved

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uk.co.truoffers.app.R
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.repository.AccountRepository
import uk.co.truoffers.app.ui.AppNavigator
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.appViewModel
import uk.co.truoffers.app.ui.components.MessageState
import uk.co.truoffers.app.ui.components.OfferTile
import uk.co.truoffers.app.ui.components.OfferTileSkeleton
import uk.co.truoffers.app.ui.components.TabHeader
import uk.co.truoffers.app.ui.components.rememberNow
import uk.co.truoffers.app.ui.navigation.HomeRoute
import uk.co.truoffers.app.ui.rememberSaveOffer

data class SavedState(val offers: List<Offer> = emptyList(), val loading: Boolean = false, val refreshing: Boolean = false, val error: ApiException? = null, val loaded: Boolean = false)

class SavedViewModel(private val account: AccountRepository) : ViewModel() {
    private val _state = MutableStateFlow(SavedState())
    val state: StateFlow<SavedState> = _state.asStateFlow()

    /** Reloads when something new is saved; unsaving just hides the card (so Undo can bring it back at once). */
    fun sync(savedIds: Set<String>) {
        val shown = _state.value.offers.map { it.id }.toSet()
        if (!_state.value.loaded || (savedIds - shown).isNotEmpty()) load(refreshing = _state.value.loaded)
    }

    fun load(refreshing: Boolean = false) {
        if (!account.signedIn) return
        _state.update { it.copy(loading = !refreshing && !it.loaded, refreshing = refreshing, error = null) }
        viewModelScope.launch {
            try {
                val offers = account.savedOffers()
                _state.update { it.copy(offers = offers, loading = false, refreshing = false, loaded = true) }
            } catch (e: ApiException) {
                _state.update { it.copy(loading = false, refreshing = false, error = e) }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SavedScreen(navigator: AppNavigator) {
    val container = LocalAppContainer.current
    val account by container.account.account.collectAsStateWithLifecycle()
    val savedIds by container.account.savedOfferIds.collectAsStateWithLifecycle()
    val vm = appViewModel { SavedViewModel(it.account) }
    val state by vm.state.collectAsStateWithLifecycle()
    val saveOffer = rememberSaveOffer(navigator::signIn)
    val now = rememberNow()
    LaunchedEffect(account?.id, savedIds) { if (account != null) vm.sync(savedIds) }
    val visible = state.offers.filter { it.id in savedIds }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        TabHeader(
            "Saved offers",
            subtitle = if (account != null && visible.isNotEmpty()) "${visible.size} ${if (visible.size == 1) "offer" else "offers"} kept for later" else null,
        )
        Box(Modifier.fillMaxSize()) {
            if (account == null) {
                MessageState(
                    title = "Keep the deals you like",
                    body = "Tap the heart on any offer to save it here. Sign in so your saved offers are kept safe.",
                    art = R.drawable.cuisine_dessert,
                    action = "Sign in",
                    onAction = { navigator.signIn("save") },
                    secondaryAction = "Browse offers",
                    onSecondaryAction = { navigator.tab(HomeRoute) },
                )
                return@Box
            }
            PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = { vm.load(refreshing = true) }, modifier = Modifier.fillMaxSize()) {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 158.dp),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    when {
                        state.loading -> items(4) { OfferTileSkeleton() }
                        state.error != null && visible.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                            MessageState("We couldn't load your saved offers", state.error!!.message, action = "Try again", onAction = { vm.load() })
                        }
                        visible.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                            MessageState(
                                title = "Nothing saved yet",
                                body = "Tap the heart on an offer to keep it here. Offers that end drop off by themselves.",
                                art = R.drawable.cuisine_dessert,
                                action = "Browse offers",
                                onAction = { navigator.tab(HomeRoute) },
                            )
                        }
                        else -> items(visible, key = { it.id }) { offer ->
                            OfferTile(
                                offer = offer,
                                origin = "saved",
                                saved = true,
                                now = now,
                                onOpen = { navigator.offer(offer.id, "saved") },
                                onToggleSave = { saveOffer(offer) },
                                modifier = Modifier.animateItem(),
                            )
                        }
                    }
                }
            }
        }
    }
}
