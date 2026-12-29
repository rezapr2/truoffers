package uk.co.truoffers.app.ui.screens.takeaway

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Directions
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.HealthAndSafety
import androidx.compose.material.icons.rounded.LocalOffer
import androidx.compose.material.icons.rounded.NearMe
import androidx.compose.material.icons.rounded.People
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import uk.co.truoffers.app.R
import uk.co.truoffers.app.core.HOURS_DAYS
import uk.co.truoffers.app.core.HolidayHours
import uk.co.truoffers.app.core.aboutTakeaway
import uk.co.truoffers.app.core.distanceLabel
import uk.co.truoffers.app.core.fullAddress
import uk.co.truoffers.app.core.holidayHoursFrom
import uk.co.truoffers.app.core.holidayLabel
import uk.co.truoffers.app.core.openStatus
import uk.co.truoffers.app.core.ratingLabel
import uk.co.truoffers.app.core.ukDate
import uk.co.truoffers.app.core.ukDayMonth
import uk.co.truoffers.app.core.ukWeekdayKey
import uk.co.truoffers.app.data.Takeaway
import uk.co.truoffers.app.ui.AppNavigator
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.LocalSnackbar
import uk.co.truoffers.app.ui.LocalUiScope
import uk.co.truoffers.app.ui.appViewModel
import uk.co.truoffers.app.ui.components.ChipTone
import uk.co.truoffers.app.ui.components.CircleIconButton
import uk.co.truoffers.app.ui.components.CuisineArt
import uk.co.truoffers.app.ui.components.External
import uk.co.truoffers.app.ui.components.MessageState
import uk.co.truoffers.app.ui.components.OfferTile
import uk.co.truoffers.app.ui.components.OfferTileSkeleton
import uk.co.truoffers.app.ui.components.RemoteImage
import uk.co.truoffers.app.ui.components.SectionHeader
import uk.co.truoffers.app.ui.components.StatBox
import uk.co.truoffers.app.ui.components.StatusChip
import uk.co.truoffers.app.ui.components.TakeawayLogo
import uk.co.truoffers.app.ui.components.TintIcon
import uk.co.truoffers.app.ui.components.VerifiedTick
import uk.co.truoffers.app.ui.components.bleed
import uk.co.truoffers.app.ui.components.rememberNow
import uk.co.truoffers.app.ui.components.shimmer
import uk.co.truoffers.app.ui.rememberFollowTakeaway
import uk.co.truoffers.app.ui.rememberSaveOffer
import uk.co.truoffers.app.ui.theme.LocalReduceMotion
import uk.co.truoffers.app.ui.theme.LocalTruColors
import java.time.Instant

private val SidePadding = 16.dp
private val CoverHeight = 230.dp
private val SheetCorner = 28.dp

@Composable
fun TakeawayScreen(slug: String, navigator: AppNavigator) {
    val vm = appViewModel(key = "takeaway-$slug") { TakeawayViewModel(slug, it.offers, it.analytics, it.preferences) }
    val state by vm.state.collectAsStateWithLifecycle()
    val container = LocalAppContainer.current
    val saved by container.account.savedOfferIds.collectAsStateWithLifecycle()
    val followed by container.account.followedIds.collectAsStateWithLifecycle()
    val saveOffer = rememberSaveOffer(navigator::signIn)
    val follow = rememberFollowTakeaway(navigator::signIn)
    val context = LocalContext.current
    val snackbar = LocalSnackbar.current
    val uiScope = LocalUiScope.current
    val now = rememberNow()
    val page = state.page

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        when {
            page == null && state.loading -> Column {
                Box(Modifier.fillMaxWidth().height(CoverHeight).shimmer(RoundedCornerShape(0.dp)))
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(Modifier.fillMaxWidth(0.6f).height(30.dp).shimmer())
                    Box(Modifier.fillMaxWidth(0.4f).height(20.dp).shimmer())
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { repeat(3) { Box(Modifier.weight(1f).height(64.dp).shimmer(RoundedCornerShape(16.dp))) } }
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { repeat(2) { OfferTileSkeleton(Modifier.weight(1f)) } }
                }
            }
            page == null -> MessageState(
                title = if (state.error?.isNotFound == true) "This takeaway isn't listed" else "We couldn't load this takeaway",
                body = state.error?.message ?: "Please try again.",
                art = R.drawable.cuisine_box,
                action = if (state.error?.isNotFound == true) "Back" else "Try again",
                onAction = if (state.error?.isNotFound == true) navigator::back else vm::load,
                modifier = Modifier.align(Alignment.Center),
            )
            else -> {
                val takeaway = page.takeaway
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 158.dp),
                    contentPadding = PaddingValues(start = SidePadding, end = SidePadding, bottom = 32.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    item(key = "cover", span = { GridItemSpan(maxLineSpan) }) { Cover(takeaway, Modifier.bleed(SidePadding)) }
                    item(key = "header", span = { GridItemSpan(maxLineSpan) }) {
                        Header(
                            takeaway = takeaway,
                            liveOffers = page.offers.size,
                            following = takeaway.id in followed,
                            onFollow = { follow(takeaway) },
                            onCall = {
                                vm.called(takeaway)
                                takeaway.phone?.let { if (!External.dial(context, it)) uiScope.launch { snackbar.showSnackbar("Call ${takeaway.name} on $it") } }
                            },
                            onDirections = {
                                vm.directions(takeaway)
                                val destination = takeaway.position?.let { "${it.first},${it.second}" } ?: "${takeaway.name}, ${fullAddress(takeaway.listedAddress)}"
                                if (!External.directions(context, destination)) uiScope.launch { snackbar.showSnackbar("We couldn't open maps.") }
                            },
                            onOrder = {
                                vm.orderLink(takeaway)?.let { url -> if (!External.openWeb(context, url)) uiScope.launch { snackbar.showSnackbar("We couldn't open the order page.") } }
                            },
                        )
                    }
                    item(key = "info", span = { GridItemSpan(maxLineSpan) }) { Info(takeaway) }
                    item(key = "offers-title", span = { GridItemSpan(maxLineSpan) }) {
                        SectionHeader(if (page.offers.isEmpty()) "No live offers right now" else "Live offers", Modifier.padding(top = 8.dp))
                    }
                    if (page.offers.isEmpty()) {
                        item(key = "no-offers", span = { GridItemSpan(maxLineSpan) }) {
                            Text(
                                "Follow ${takeaway.name} and we'll tell you when they post one.",
                                style = MaterialTheme.typography.bodyLarge,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    items(page.offers, key = { it.id }) { offer ->
                        OfferTile(
                            offer = offer,
                            origin = "takeaway",
                            saved = offer.id in saved,
                            now = now,
                            onOpen = { navigator.offer(offer.id, "takeaway") },
                            onToggleSave = { saveOffer(offer) },
                        )
                    }
                    if (page.checkingCount > 0) {
                        item(key = "checking", span = { GridItemSpan(maxLineSpan) }) {
                            Text(
                                "We're checking ${page.checkingCount} more ${if (page.checkingCount == 1) "offer is" else "offers are"} still running.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
        Row(Modifier.statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp)) {
            CircleIconButton(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, "Back", navigator::back, onPhoto = true)
        }
    }
}

/** The cover photo (or the cuisine on light green), the sheet's rounded top, and the logo across the join. */
@Composable
private fun Cover(takeaway: Takeaway, modifier: Modifier = Modifier) {
    val tru = LocalTruColors.current
    Box(modifier.fillMaxWidth().height(CoverHeight + 40.dp)) {
        Box(Modifier.fillMaxWidth().height(CoverHeight).background(tru.tint)) {
            RemoteImage(takeaway.coverUrl ?: takeaway.photos.firstOrNull(), Modifier.fillMaxSize(), width = 1280) {
                Box(Modifier.fillMaxSize().padding(bottom = SheetCorner), contentAlignment = Alignment.Center) {
                    CuisineArt(takeaway.mainCuisine, Modifier.size(130.dp))
                }
            }
            Box(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(SheetCorner)
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(topStart = SheetCorner, topEnd = SheetCorner)),
            )
        }
        Box(
            Modifier.align(Alignment.BottomStart).offset(x = 20.dp)
                .border(4.dp, MaterialTheme.colorScheme.surface, CircleShape).padding(4.dp),
        ) {
            TakeawayLogo(takeaway.name, takeaway.logoUrl, 80.dp)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Header(
    takeaway: Takeaway,
    liveOffers: Int,
    following: Boolean,
    onFollow: () -> Unit,
    onCall: () -> Unit,
    onDirections: () -> Unit,
    onOrder: () -> Unit,
) {
    val tru = LocalTruColors.current
    val green = MaterialTheme.colorScheme.primary
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(takeaway.name, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f, fill = false).semantics { heading() })
                if (takeaway.verified) VerifiedTick(size = 20.dp)
            }
            val sub = listOfNotNull(takeaway.cuisines.takeIf { it.isNotEmpty() }?.joinToString(", ") { it.name }, takeaway.town)
            if (sub.isNotEmpty()) Text(sub.joinToString("  ·  "), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (takeaway.verified || takeaway.isFoodbellPartner) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                    if (takeaway.verified) StatusChip("TruOffers verified", ChipTone.POSITIVE)
                    if (takeaway.isFoodbellPartner) StatusChip("Foodbell partner", ChipTone.SUN)
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (takeaway.ratingShown) {
                StatBox(Icons.Rounded.Star, tru.star, ratingLabel(takeaway.rating!!), "${takeaway.reviewCount} reviews", Modifier.weight(1f))
            } else {
                StatBox(Icons.Rounded.People, green, "${takeaway.followerCount}", if (takeaway.followerCount == 1) "Follower" else "Followers", Modifier.weight(1f))
            }
            StatBox(Icons.Rounded.LocalOffer, green, "$liveOffers", if (liveOffers == 1) "Live offer" else "Live offers", Modifier.weight(1f))
            val distance = distanceLabel(takeaway.distanceMiles)
            if (distance != null) {
                StatBox(Icons.Rounded.NearMe, green, distance, "Away", Modifier.weight(1f))
            } else {
                StatBox(Icons.Rounded.Place, green, takeaway.postcodeArea ?: takeaway.town ?: "UK", "Area", Modifier.weight(1f))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            FollowButton(following, onFollow, Modifier.weight(1f))
            if (takeaway.phone != null) CircleIconButton(Icons.Rounded.Phone, "Call", onCall, size = 52.dp, tint = green)
            CircleIconButton(Icons.Rounded.Directions, "Directions", onDirections, size = 52.dp, tint = green)
            if (takeaway.orderUrl != null) CircleIconButton(Icons.AutoMirrored.Rounded.OpenInNew, "Order online", onOrder, size = 52.dp, tint = green)
        }
    }
}

/** "Follow" turns into "Following ✓" with a little pop. */
@Composable
private fun FollowButton(following: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val reduceMotion = LocalReduceMotion.current
    AnimatedContent(
        targetState = following,
        transitionSpec = { if (reduceMotion) fadeIn() togetherWith fadeOut() else (fadeIn() + scaleIn(initialScale = 0.85f)) togetherWith fadeOut() },
        label = "follow",
        modifier = modifier,
    ) { isFollowing ->
        if (isFollowing) {
            OutlinedButton(
                onClick = onClick,
                modifier = Modifier.fillMaxWidth().height(52.dp),
                border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary),
                colors = ButtonDefaults.outlinedButtonColors(containerColor = LocalTruColors.current.tint, contentColor = MaterialTheme.colorScheme.primary),
            ) {
                Icon(Icons.Rounded.Check, null, Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Following", style = MaterialTheme.typography.titleSmall)
            }
        } else {
            Button(onClick = onClick, modifier = Modifier.fillMaxWidth().height(52.dp)) {
                Icon(Icons.Rounded.Add, null, Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Follow", style = MaterialTheme.typography.titleSmall)
            }
        }
    }
}

@Composable
private fun Info(takeaway: Takeaway) {
    val now = rememberNow()
    val status = openStatus(takeaway.openingTimes, now)
    val holidays = holidayHoursFrom(takeaway.openingTimes, now)
    var showHours by rememberSaveable { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 4.dp)) {
        Text(
            takeaway.description ?: aboutTakeaway(takeaway.name, takeaway.cuisines.map { it.name }, takeaway.listedAddress, takeaway.delivery, takeaway.collection),
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surfaceContainerLowest,
            border = BorderStroke(1.dp, LocalTruColors.current.line),
        ) {
            Column(Modifier.animateContentSize().padding(vertical = 4.dp)) {
                if (takeaway.openingHours.isNotEmpty() || holidays.isNotEmpty()) {
                    InfoRow(
                        icon = Icons.Rounded.Schedule,
                        text = status?.label ?: "Opening hours",
                        tint = if (status?.open == true) LocalTruColors.current.verified else null,
                        trailing = { Icon(if (showHours) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, contentDescription = if (showHours) "Hide hours" else "Show hours") },
                        onClick = { showHours = !showHours },
                    )
                    if (showHours) Hours(takeaway, holidays, now)
                }
                val address = fullAddress(takeaway.listedAddress)
                if (address.isNotEmpty()) InfoRow(Icons.Rounded.Place, address)
                takeaway.hygieneRating?.let { rating ->
                    val label = when {
                        rating.all { it.isDigit() } -> "Food hygiene rating: $rating out of 5"
                        else -> "Food hygiene: $rating"
                    }
                    val date = takeaway.hygieneRatingDate?.let { " · inspected ${ukDayMonth(it, now)}" }.orEmpty()
                    InfoRow(Icons.Rounded.HealthAndSafety, label + date)
                }
            }
        }
    }
}

@Composable
private fun InfoRow(icon: ImageVector, text: String, tint: Color? = null, trailing: (@Composable () -> Unit)? = null, onClick: (() -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TintIcon(icon, tint = tint ?: MaterialTheme.colorScheme.primary)
        Text(
            text,
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = if (tint != null) FontWeight.SemiBold else FontWeight.Normal,
            color = tint ?: MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f),
        )
        trailing?.invoke()
    }
}

/** The usual week, with today's holiday hours in place of its own when there are any, then the holiday hours to come. */
@Composable
private fun Hours(takeaway: Takeaway, holidays: List<HolidayHours>, now: Instant) {
    val today = ukWeekdayKey(now)
    val holidayToday = holidays.firstOrNull { it.date == ukDate(now) }
    Column(
        Modifier.padding(start = 68.dp, end = 16.dp, bottom = 12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (takeaway.openingHours.isNotEmpty()) {
            HOURS_DAYS.forEach { day ->
                val isToday = day == today
                HoursRow(day.replaceFirstChar { it.uppercase() }, holidayToday?.hours?.takeIf { isToday } ?: takeaway.openingHours[day], isToday)
            }
        }
        if (holidays.isNotEmpty()) {
            Text("Holiday hours", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 6.dp).semantics { heading() })
            holidays.forEach { HoursRow(holidayLabel(it.date, takeaway.openingTimes.postcode), it.hours, isToday = false) }
        }
    }
}

@Composable
private fun HoursRow(day: String, hours: String?, isToday: Boolean) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            day,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
            color = if (isToday) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f),
        )
        Text(
            hours ?: "Not listed",
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
            textAlign = TextAlign.End,
            color = when {
                isToday -> MaterialTheme.colorScheme.primary
                hours == null -> MaterialTheme.colorScheme.onSurfaceVariant
                else -> MaterialTheme.colorScheme.onSurface
            },
        )
    }
}
