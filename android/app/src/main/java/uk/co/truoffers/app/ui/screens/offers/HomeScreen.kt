package uk.co.truoffers.app.ui.screens.offers

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Clear
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import uk.co.truoffers.app.R
import uk.co.truoffers.app.core.endsToday
import uk.co.truoffers.app.core.isNew
import uk.co.truoffers.app.data.Cuisine
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.SortOption
import uk.co.truoffers.app.ui.AppNavigator
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.LocalSnackbar
import uk.co.truoffers.app.ui.appViewModel
import uk.co.truoffers.app.ui.components.CategoryTile
import uk.co.truoffers.app.ui.components.CircleIconButton
import uk.co.truoffers.app.ui.components.CuisineArt
import uk.co.truoffers.app.ui.components.MessageState
import uk.co.truoffers.app.ui.components.OfferTile
import uk.co.truoffers.app.ui.components.OfferTileSkeleton
import uk.co.truoffers.app.ui.components.PageDots
import uk.co.truoffers.app.ui.components.RemoteImage
import uk.co.truoffers.app.ui.components.SaveHeart
import uk.co.truoffers.app.ui.components.SectionHeader
import uk.co.truoffers.app.ui.components.bleed
import uk.co.truoffers.app.ui.components.rememberNow
import uk.co.truoffers.app.ui.navigation.AccountRoute
import uk.co.truoffers.app.ui.rememberSaveOffer
import uk.co.truoffers.app.ui.theme.LocalTruColors
import java.time.Instant

private val SidePadding = 16.dp

@Composable
fun HomeScreen(navigator: AppNavigator) {
    val vm = appViewModel { HomeViewModel(it.offers, it.preferences, it.analytics) }
    val state by vm.state.collectAsStateWithLifecycle()
    val container = LocalAppContainer.current
    val account by container.account.account.collectAsStateWithLifecycle()
    val saved by container.account.savedOfferIds.collectAsStateWithLifecycle()
    val saveOffer = rememberSaveOffer(navigator::signIn)
    val now = rememberNow()
    var showFilters by rememberSaveable { mutableStateOf(false) }
    var showCuisines by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    val gridState = rememberLazyGridState()
    val searching = query.isNotBlank()
    val shown = remember(state.offers, query) { state.offers.filter { HomeViewModel.matches(it, query) } }
    val featured = remember(state.offers, state.topPicks) { HomeViewModel.featured(state.offers, state.topPicks) }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        TopRow(
            name = account?.name,
            area = state.location?.label,
            onProfile = { navigator.tab(AccountRoute) },
            onArea = navigator::chooseLocation,
            onBell = navigator::notificationSettings,
        )
        when {
            !state.loaded -> Unit
            state.location == null -> MessageState(
                title = "Where should we look?",
                body = "Choose your area to see the best takeaway offers near you.",
                art = R.drawable.cuisine_pizza,
                action = "Choose your area",
                onAction = navigator::chooseLocation,
            )
            else -> PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = vm::refresh, modifier = Modifier.fillMaxSize()) {
                LazyVerticalGrid(
                    state = gridState,
                    columns = GridCells.Adaptive(minSize = 158.dp),
                    contentPadding = PaddingValues(start = SidePadding, end = SidePadding, top = 4.dp, bottom = 24.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    item(key = "greeting", span = { GridItemSpan(maxLineSpan) }) { Greeting() }
                    item(key = "search", span = { GridItemSpan(maxLineSpan) }) {
                        SearchRow(query, onQuery = { query = it }, filterCount = state.prefs.activeFilterCount, onFilters = { showFilters = true })
                    }
                    if (!searching && !state.loading && featured.isNotEmpty()) {
                        item(key = "banner", span = { GridItemSpan(maxLineSpan) }) {
                            SpecialOffers(featured, saved, now, onOpen = { navigator.offer(it.id, "banner") }, onToggleSave = saveOffer)
                        }
                    }
                    if (!searching) {
                        item(key = "categories", span = { GridItemSpan(maxLineSpan) }) {
                            Categories(state, onSelect = vm::selectFilter, onSeeAll = { showCuisines = true })
                        }
                    }
                    item(key = "list-title", span = { GridItemSpan(maxLineSpan) }) {
                        ListTitle(
                            title = if (searching) "Results" else "Offers near you",
                            subtitle = when {
                                state.loading -> "Finding offers…"
                                state.error != null && state.offers.isEmpty() -> null
                                searching -> "${shown.size} ${if (shown.size == 1) "match" else "matches"}"
                                else -> "${state.offers.size} ${if (state.offers.size == 1) "offer" else "offers"} within ${state.prefs.radiusMiles} ${if (state.prefs.radiusMiles == 1) "mile" else "miles"}"
                            },
                            sort = state.prefs.sort,
                            onSort = vm::setSort,
                        )
                    }
                    when {
                        state.loading -> items(6) { OfferTileSkeleton() }
                        state.error != null && state.offers.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                            val error = state.error!!
                            MessageState(
                                title = if (error.isOffline) "Can't connect right now" else "We couldn't load offers",
                                body = error.message,
                                art = R.drawable.cuisine_box,
                                action = "Try again",
                                onAction = vm::retry,
                            )
                        }
                        state.offers.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                            val canWiden = state.prefs.radiusMiles < 15
                            MessageState(
                                title = "No offers here yet",
                                body = "We couldn't find live offers within ${state.prefs.radiusMiles} miles" +
                                    (if (state.filter != CuisineFilter.All) " for this cuisine" else "") + ". New ones appear every day.",
                                art = R.drawable.cuisine_dish,
                                action = if (canWiden) "Search up to ${(state.prefs.radiusMiles + 5).coerceAtMost(15)} miles" else "Show all cuisines",
                                onAction = { if (canWiden) vm.widen() else vm.selectFilter(CuisineFilter.All) },
                                secondaryAction = "Change area",
                                onSecondaryAction = navigator::chooseLocation,
                            )
                        }
                        shown.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                            MessageState(
                                title = "No matches",
                                body = "Nothing near you matches “${query.trim()}”. Try a dish, a cuisine or a takeaway's name.",
                                art = R.drawable.cuisine_noodles,
                                action = "Clear search",
                                onAction = { query = "" },
                            )
                        }
                        else -> items(shown, key = { it.id }) { offer ->
                            LaunchedEffect(offer.id) { vm.impression(offer) }
                            OfferTile(
                                offer = offer,
                                origin = "list",
                                saved = offer.id in saved,
                                now = now,
                                onOpen = { navigator.offer(offer.id, "list") },
                                onToggleSave = { saveOffer(offer) },
                                modifier = Modifier.animateItem(),
                            )
                        }
                    }
                }
            }
        }
    }

    // A refresh that fails while offers are showing keeps them, and says why
    val snackbar = LocalSnackbar.current
    LaunchedEffect(state.error) {
        val error = state.error
        if (error != null && state.offers.isNotEmpty()) snackbar.showSnackbar(error.message)
    }

    if (showFilters) {
        FiltersSheet(current = state.prefs, onDismiss = { showFilters = false }, onApply = { vm.applyFilters(it); showFilters = false })
    }
    if (showCuisines) {
        AllCuisinesSheet(state, onSelect = { vm.selectFilter(it); showCuisines = false }, onDismiss = { showCuisines = false })
    }
}

/** Profile on the left, the area in the middle, notifications on the right. */
@Composable
private fun TopRow(name: String?, area: String?, onProfile: () -> Unit, onArea: () -> Unit, onBell: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = SidePadding, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Avatar(name, onProfile)
        Box(Modifier.weight(1f).padding(horizontal = 8.dp), contentAlignment = Alignment.Center) {
            Surface(onClick = onArea, shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainer) {
                Row(Modifier.padding(start = 12.dp, end = 10.dp, top = 9.dp, bottom = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.LocationOn, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(
                        area ?: "Choose your area",
                        style = MaterialTheme.typography.labelLarge,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.widthIn(max = 180.dp),
                    )
                    Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "Change area", modifier = Modifier.size(20.dp))
                }
            }
        }
        CircleIconButton(Icons.Outlined.Notifications, "Notification settings", onBell)
    }
}

@Composable
private fun Avatar(name: String?, onClick: () -> Unit) {
    val initials = name?.split(' ')?.filter { it.firstOrNull()?.isLetterOrDigit() == true }?.take(2)?.joinToString("") { it.first().uppercase() }
    Surface(onClick = onClick, shape = CircleShape, color = LocalTruColors.current.tintStrong, modifier = Modifier.size(44.dp)) {
        Box(contentAlignment = Alignment.Center) {
            if (initials.isNullOrEmpty()) {
                Icon(Icons.Rounded.Person, contentDescription = "Profile", tint = MaterialTheme.colorScheme.primary)
            } else {
                Text(initials, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

@Composable
private fun Greeting() {
    val green = MaterialTheme.colorScheme.primary
    Text(
        buildAnnotatedString {
            append("Good food,\nGreat ")
            withStyle(SpanStyle(color = green)) { append("deals") }
        },
        style = MaterialTheme.typography.headlineLarge,
        modifier = Modifier.padding(top = 8.dp).semantics { heading() },
    )
}

@Composable
private fun SearchRow(query: String, onQuery: (String) -> Unit, filterCount: Int, onFilters: () -> Unit) {
    val focus = LocalFocusManager.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedTextField(
            value = query,
            onValueChange = onQuery,
            modifier = Modifier.weight(1f),
            placeholder = { Text("Search offers or takeaways", maxLines = 1, overflow = TextOverflow.Ellipsis) },
            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
            trailingIcon = if (query.isNotEmpty()) ({ IconButton(onClick = { onQuery("") }) { Icon(Icons.Rounded.Clear, contentDescription = "Clear search") } }) else null,
            singleLine = true,
            shape = RoundedCornerShape(18.dp),
            colors = OutlinedTextFieldDefaults.colors(
                unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerLowest,
                unfocusedBorderColor = MaterialTheme.colorScheme.surfaceContainer,
                focusedBorderColor = MaterialTheme.colorScheme.primary,
                unfocusedLeadingIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
            ),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }),
        )
        Surface(onClick = onFilters, shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.primary, modifier = Modifier.size(56.dp)) {
            Box(contentAlignment = Alignment.Center) {
                BadgedBox(badge = { if (filterCount > 0) Badge(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest, contentColor = MaterialTheme.colorScheme.primary) { Text("$filterCount") } }) {
                    Icon(Icons.Rounded.Tune, contentDescription = if (filterCount > 0) "Filters, $filterCount on" else "Filters", tint = MaterialTheme.colorScheme.onPrimary)
                }
            }
        }
    }
}

/** The light green banner of the design: one featured offer a page, with a black "Get deal" pill and the save heart. */
@Composable
private fun SpecialOffers(offers: List<Offer>, saved: Set<String>, now: Instant, onOpen: (Offer) -> Unit, onToggleSave: (Offer) -> Unit) {
    val pager = rememberPagerState { offers.size }
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        HorizontalPager(state = pager, pageSpacing = 12.dp, modifier = Modifier.fillMaxWidth()) { page ->
            val offer = offers[page]
            Banner(offer, offer.id in saved, now, onOpen = { onOpen(offer) }, onToggleSave = { onToggleSave(offer) })
        }
        PageDots(offers.size, pager.currentPage)
    }
}

@Composable
private fun Banner(offer: Offer, saved: Boolean, now: Instant, onOpen: () -> Unit, onToggleSave: () -> Unit) {
    val tru = LocalTruColors.current
    val kicker = when {
        offer.promoted -> "Featured"
        endsToday(offer.endsAt, now) -> "Ends today"
        isNew(offer.createdAt, now) -> "Just added"
        else -> "Special offer"
    }
    Surface(onClick = onOpen, shape = RoundedCornerShape(24.dp), color = tru.tint, contentColor = MaterialTheme.colorScheme.onSurface, modifier = Modifier.fillMaxWidth().height(168.dp)) {
        Row {
            Column(Modifier.weight(1f).fillMaxHeight().padding(start = 20.dp, top = 18.dp, bottom = 18.dp, end = 8.dp)) {
                Text(kicker.uppercase(), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, letterSpacing = 1.2.sp, color = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.height(4.dp))
                Text(
                    offer.displayLabel,
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.ExtraBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    autoSize = TextAutoSize.StepBased(minFontSize = 16.sp, maxFontSize = 26.sp, stepSize = 1.sp),
                )
                Text(
                    offer.takeaway?.name ?: offer.title,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.weight(1f))
                Surface(shape = CircleShape, color = tru.cta, contentColor = tru.onCta) {
                    Text("Get deal", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(horizontal = 18.dp, vertical = 9.dp))
                }
            }
            Box(Modifier.width(140.dp).fillMaxHeight(), contentAlignment = Alignment.Center) {
                Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainerLowest, shadowElevation = 4.dp, modifier = Modifier.size(124.dp)) {
                    RemoteImage(offer.photo, Modifier.fillMaxSize().clip(CircleShape), width = 480) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CuisineArt(offer.takeaway?.mainCuisine, Modifier.size(84.dp))
                        }
                    }
                }
                SaveHeart(saved, onToggleSave, Modifier.align(Alignment.TopEnd).padding(10.dp), size = 34.dp)
            }
        }
    }
}

/** "For you", "All", then each cuisine with live offers here, the visitor's favourites first. */
@Composable
private fun Categories(state: HomeState, onSelect: (CuisineFilter) -> Unit, onSeeAll: () -> Unit) {
    val favourites = state.prefs.cuisines
    val cuisines = remember(state.cuisines, favourites) { state.cuisines.sortedByDescending { it.slug in favourites } }
    Column {
        SectionHeader("Categories", actionLabel = if (cuisines.size > 3) "See all" else null, onAction = onSeeAll)
        LazyRow(
            contentPadding = PaddingValues(horizontal = SidePadding),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.bleed(SidePadding).padding(top = 6.dp),
        ) {
            if (favourites.isNotEmpty()) {
                item(key = "for-you") {
                    CategoryTile("For you", state.filter == CuisineFilter.ForYou, { onSelect(CuisineFilter.ForYou) }) {
                        Icon(Icons.Rounded.Favorite, null, tint = LocalTruColors.current.heart, modifier = Modifier.size(30.dp))
                    }
                }
            }
            item(key = "all") {
                CategoryTile("All", state.filter == CuisineFilter.All, { onSelect(CuisineFilter.All) }) {
                    Image(painterResource(R.drawable.cuisine_dish), null, Modifier.size(40.dp))
                }
            }
            items(cuisines, key = { it.slug }) { cuisine ->
                CuisineTile(cuisine, state.filter, onSelect)
            }
        }
    }
}

@Composable
private fun CuisineTile(cuisine: Cuisine, filter: CuisineFilter, onSelect: (CuisineFilter) -> Unit) {
    val selected = filter == CuisineFilter.One(cuisine.slug)
    CategoryTile(cuisine.name, selected, { onSelect(if (selected) CuisineFilter.All else CuisineFilter.One(cuisine.slug)) }) {
        CuisineArt(cuisine, Modifier.size(40.dp))
    }
}

@Composable
private fun ListTitle(title: String, subtitle: String?, sort: SortOption, onSort: (SortOption) -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
            if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Box {
            TextButton(onClick = { open = true }, contentPadding = PaddingValues(start = 10.dp, end = 4.dp)) {
                Text(sort.label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "Sort", tint = MaterialTheme.colorScheme.primary)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }, shape = RoundedCornerShape(16.dp)) {
                SortOption.entries.forEach { option ->
                    DropdownMenuItem(
                        text = { Text(option.label) },
                        onClick = { onSort(option); open = false },
                        trailingIcon = { if (option == sort) Icon(Icons.Rounded.Check, contentDescription = "Selected", tint = MaterialTheme.colorScheme.primary) },
                    )
                }
            }
        }
    }
}

/** "See all": every cuisine as tiles. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun AllCuisinesSheet(state: HomeState, onSelect: (CuisineFilter) -> Unit, onDismiss: () -> Unit) {
    val sheet = rememberBottomSheetState(initialValue = SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet, containerColor = MaterialTheme.colorScheme.surfaceContainerLowest) {
        Column(Modifier.verticalScroll(rememberScrollState()).navigationBarsPadding().padding(start = 20.dp, end = 20.dp, bottom = 24.dp)) {
            Text("Categories", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(16.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (state.prefs.cuisines.isNotEmpty()) {
                    CategoryTile("For you", state.filter == CuisineFilter.ForYou, { onSelect(CuisineFilter.ForYou) }) {
                        Icon(Icons.Rounded.Favorite, null, tint = LocalTruColors.current.heart, modifier = Modifier.size(30.dp))
                    }
                }
                CategoryTile("All", state.filter == CuisineFilter.All, { onSelect(CuisineFilter.All) }) {
                    Image(painterResource(R.drawable.cuisine_dish), null, Modifier.size(40.dp))
                }
                state.cuisines.sortedBy { it.name }.forEach { cuisine -> CuisineTile(cuisine, state.filter, onSelect) }
            }
        }
    }
}
