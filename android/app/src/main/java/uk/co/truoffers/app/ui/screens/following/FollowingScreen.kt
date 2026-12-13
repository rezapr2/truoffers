package uk.co.truoffers.app.ui.screens.following

import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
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
import uk.co.truoffers.app.data.repository.AccountRepository
import uk.co.truoffers.app.data.repository.FollowingFeed
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.ui.AppNavigator
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.appViewModel
import uk.co.truoffers.app.ui.components.MessageState
import uk.co.truoffers.app.ui.components.OfferTile
import uk.co.truoffers.app.ui.components.OfferTileSkeleton
import uk.co.truoffers.app.ui.components.SectionHeader
import uk.co.truoffers.app.ui.components.TabHeader
import uk.co.truoffers.app.ui.components.bleed
import uk.co.truoffers.app.ui.components.TakeawayLogo
import uk.co.truoffers.app.ui.components.rememberNow
import uk.co.truoffers.app.ui.navigation.HomeRoute
import uk.co.truoffers.app.ui.rememberSaveOffer

data class FollowingState(val feed: FollowingFeed? = null, val loading: Boolean = false, val refreshing: Boolean = false, val error: ApiException? = null)

class FollowingViewModel(private val account: AccountRepository) : ViewModel() {
    private val _state = MutableStateFlow(FollowingState())
    val state: StateFlow<FollowingState> = _state.asStateFlow()

    fun load(refreshing: Boolean = false) {
        if (!account.signedIn) return
        _state.update { it.copy(loading = it.feed == null && !refreshing, refreshing = refreshing, error = null) }
        viewModelScope.launch {
            try {
                val feed = account.following()
                _state.update { it.copy(feed = feed, loading = false, refreshing = false) }
            } catch (e: ApiException) {
                _state.update { it.copy(loading = false, refreshing = false, error = e) }
            }
        }
    }
}

/** Latest offers from the takeaways the customer follows, newest first. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FollowingScreen(navigator: AppNavigator) {
    val container = LocalAppContainer.current
    val account by container.account.account.collectAsStateWithLifecycle()
    val followed by container.account.followedIds.collectAsStateWithLifecycle()
    val saved by container.account.savedOfferIds.collectAsStateWithLifecycle()
    val vm = appViewModel { FollowingViewModel(it.account) }
    val state by vm.state.collectAsStateWithLifecycle()
    val saveOffer = rememberSaveOffer(navigator::signIn)
    val now = rememberNow()
    LaunchedEffect(account?.id, followed) { if (account != null) vm.load(refreshing = state.feed != null) }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        TabHeader(
            "Following",
            subtitle = state.feed?.takeaways?.size?.takeIf { account != null && it > 0 }?.let { "$it ${if (it == 1) "takeaway" else "takeaways"} you follow" },
        )
        Box(Modifier.fillMaxSize()) {
            if (account == null) {
                MessageState(
                    title = "Follow your favourite takeaways",
                    body = "See their newest offers here and get a notification the moment they post one.",
                    art = R.drawable.cuisine_chicken,
                    action = "Sign in",
                    onAction = { navigator.signIn("follow") },
                    secondaryAction = "Browse offers",
                    onSecondaryAction = { navigator.tab(HomeRoute) },
                )
                return@Box
            }
            val feed = state.feed
            PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = { vm.load(refreshing = true) }, modifier = Modifier.fillMaxSize()) {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 158.dp),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    when {
                        feed == null && state.error != null -> item(span = { GridItemSpan(maxLineSpan) }) {
                            MessageState("We couldn't load your feed", state.error!!.message, action = "Try again", onAction = { vm.load() })
                        }
                        feed == null -> items(4) { OfferTileSkeleton() }
                        feed.takeaways.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                            MessageState(
                                title = "You're not following anyone yet",
                                body = "Open a takeaway and tap Follow to see its new offers here.",
                                art = R.drawable.cuisine_chicken,
                                action = "Find takeaways",
                                onAction = { navigator.tab(HomeRoute) },
                            )
                        }
                        else -> {
                            item(span = { GridItemSpan(maxLineSpan) }) {
                                LazyRow(
                                    contentPadding = PaddingValues(horizontal = 16.dp),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier.bleed(16.dp),
                                ) {
                                    items(feed.takeaways, key = { it.id }) { t ->
                                        Surface(
                                            onClick = { navigator.takeaway(t.slug) },
                                            shape = RoundedCornerShape(20.dp),
                                            color = MaterialTheme.colorScheme.surfaceContainer,
                                            modifier = Modifier.width(92.dp),
                                        ) {
                                            Column(Modifier.padding(horizontal = 6.dp, vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                                TakeawayLogo(t.name, t.logoUrl, 52.dp)
                                                Text(
                                                    t.name,
                                                    style = MaterialTheme.typography.labelMedium,
                                                    maxLines = 2,
                                                    minLines = 2,
                                                    overflow = TextOverflow.Ellipsis,
                                                    textAlign = TextAlign.Center,
                                                    modifier = Modifier.padding(top = 8.dp),
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                            item(span = { GridItemSpan(maxLineSpan) }) {
                                SectionHeader(if (feed.offers.isEmpty()) "No live offers from them right now" else "Latest offers", Modifier.padding(top = 4.dp))
                            }
                            items(feed.offers, key = { it.id }) { offer ->
                                OfferTile(
                                    offer = offer,
                                    origin = "following",
                                    saved = offer.id in saved,
                                    now = now,
                                    onOpen = { navigator.offer(offer.id, "following") },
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
}
