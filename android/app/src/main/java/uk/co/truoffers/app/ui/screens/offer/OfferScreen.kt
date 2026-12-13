package uk.co.truoffers.app.ui.screens.offer

import android.content.ClipData
import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeliveryDining
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.NearMe
import androidx.compose.material.icons.rounded.NewReleases
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.PointOfSale
import androidx.compose.material.icons.rounded.Redeem
import androidx.compose.material.icons.rounded.RemoveCircleOutline
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.ShoppingBag
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Storefront
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import uk.co.truoffers.app.R
import uk.co.truoffers.app.core.ValidityTone
import uk.co.truoffers.app.core.dayList
import uk.co.truoffers.app.core.distanceLabel
import uk.co.truoffers.app.core.endsLabel
import uk.co.truoffers.app.core.endsToday
import uk.co.truoffers.app.core.money
import uk.co.truoffers.app.core.openStatus
import uk.co.truoffers.app.core.ratingLabel
import uk.co.truoffers.app.core.shownPrice
import uk.co.truoffers.app.core.ukDayMonth
import uk.co.truoffers.app.core.validityNow
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.data.RedemptionType
import uk.co.truoffers.app.data.remote.ApiClient
import uk.co.truoffers.app.ui.AppNavigator
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.LocalSnackbar
import uk.co.truoffers.app.ui.LocalUiScope
import uk.co.truoffers.app.ui.appViewModel
import uk.co.truoffers.app.ui.components.ChipTone
import uk.co.truoffers.app.ui.components.CircleIconButton
import uk.co.truoffers.app.ui.components.CuisineArt
import uk.co.truoffers.app.ui.components.DealBadge
import uk.co.truoffers.app.ui.components.External
import uk.co.truoffers.app.ui.components.MessageState
import uk.co.truoffers.app.ui.components.OfferTile
import uk.co.truoffers.app.ui.components.RemoteImage
import uk.co.truoffers.app.ui.components.SaveHeart
import uk.co.truoffers.app.ui.components.ScreenHeader
import uk.co.truoffers.app.ui.components.SectionHeader
import uk.co.truoffers.app.ui.components.SharedKeys
import uk.co.truoffers.app.ui.components.StatBox
import uk.co.truoffers.app.ui.components.StatusChip
import uk.co.truoffers.app.ui.components.TakeawayLogo
import uk.co.truoffers.app.ui.components.TintIcon
import uk.co.truoffers.app.ui.components.VerifiedTick
import uk.co.truoffers.app.ui.components.rememberNow
import uk.co.truoffers.app.ui.components.sharedOfferElement
import uk.co.truoffers.app.ui.components.shimmer
import uk.co.truoffers.app.ui.rememberSaveOffer
import uk.co.truoffers.app.ui.theme.Brand
import uk.co.truoffers.app.ui.theme.LocalTruColors
import java.time.Instant

private val HeroHeight = 340.dp
private val SheetCorner = 28.dp

@Composable
fun OfferScreen(id: String, origin: String, navigator: AppNavigator) {
    val vm = appViewModel(key = "offer-$id") { OfferViewModel(id, it.offers, it.analytics, it.preferences) }
    val state by vm.state.collectAsStateWithLifecycle()
    val container = LocalAppContainer.current
    val saved by container.account.savedOfferIds.collectAsStateWithLifecycle()
    val saveOffer = rememberSaveOffer(navigator::signIn)
    val context = LocalContext.current
    val snackbar = LocalSnackbar.current
    val uiScope = LocalUiScope.current
    var showInStore by rememberSaveable { mutableStateOf(false) }
    val offer = state.offer

    val openOrder: (Offer) -> Unit = { o ->
        val url = vm.orderLink(o)
        if (url == null || !External.openWeb(context, url)) uiScope.launch { snackbar.showSnackbar("We couldn't open the order page.") }
    }
    val call: (Offer) -> Unit = { o ->
        o.takeaway?.phone?.let { phone ->
            vm.called(o)
            if (!External.dial(context, phone)) uiScope.launch { snackbar.showSnackbar("Call ${o.takeaway.name} on $phone") }
        }
    }

    when {
        offer == null && state.loading -> OfferLoading(origin, id, onBack = navigator::back)
        offer == null || state.error != null -> OfferProblem(state.error?.isNotFound == true, state.error?.message, onRetry = vm::load, onBack = navigator::back)
        offer.checkingAvailability -> Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface).statusBarsPadding()) {
            MessageState(
                title = "We're checking this offer",
                body = "We're making sure ${offer.takeaway?.name ?: "the takeaway"} is still running it. Have a look at their other offers meanwhile.",
                art = R.drawable.cuisine_dish,
                action = offer.takeaway?.let { "See ${it.name}" },
                onAction = { offer.takeaway?.slug?.let(navigator::takeaway) },
                secondaryAction = "Back",
                onSecondaryAction = navigator::back,
                modifier = Modifier.align(Alignment.Center),
            )
        }
        else -> {
            val listState = rememberLazyListState()
            val scrolled by remember { derivedStateOf { listState.firstVisibleItemIndex > 0 } }
            val share: () -> Unit = {
                vm.shared(offer)
                val text = "${offer.displayLabel} at ${offer.takeaway?.name ?: "a takeaway"}: ${offer.title}\n${ApiClient.siteUrl(offer.webPath)}"
                External.share(context, offer.title, text)
            }
            Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
                LazyColumn(state = listState, contentPadding = PaddingValues(bottom = 128.dp), modifier = Modifier.fillMaxSize()) {
                    item(key = "hero") { Hero(offer, origin) }
                    item(key = "intro") { Intro(offer, origin, onTakeaway = { offer.takeaway?.slug?.let(navigator::takeaway) }) }
                    item(key = "redeem") {
                        RedeemSection(
                            offer = offer,
                            onCopied = { vm.codeCopied(offer) },
                            onOrder = { openOrder(offer) },
                            onCall = { call(offer) },
                            onShowInStore = { vm.shownInStore(offer); showInStore = true },
                        )
                    }
                    item(key = "details") { Details(offer) }
                    offer.takeaway?.let { item(key = "takeaway") { TakeawayCard(offer, onOpen = { navigator.takeaway(it.slug) }) } }
                    offer.terms?.let { terms -> item(key = "terms") { Terms(terms) } }
                    if (state.nearby.isNotEmpty()) {
                        item(key = "nearby") {
                            val now = rememberNow()
                            Column(Modifier.padding(top = 20.dp)) {
                                SectionHeader("More offers nearby", Modifier.padding(horizontal = 20.dp))
                                Spacer(Modifier.height(8.dp))
                                LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    items(state.nearby, key = { it.id }) { n ->
                                        OfferTile(
                                            offer = n,
                                            origin = "nearby-$id",
                                            saved = null,
                                            now = now,
                                            onOpen = { navigator.offer(n.id, "nearby-$id") },
                                            onToggleSave = {},
                                            modifier = Modifier.width(172.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // Over the picture: round white buttons; once scrolled past it, a plain bar with the takeaway's name
                Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    CircleIconButton(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, "Back", navigator::back, onPhoto = true)
                    Spacer(Modifier.weight(1f))
                    CircleIconButton(Icons.Rounded.Share, "Share offer", share, onPhoto = true)
                    SaveHeart(offer.id in saved, onToggle = { saveOffer(offer) })
                }
                AnimatedVisibility(visible = scrolled, enter = fadeIn(), exit = fadeOut()) {
                    Column {
                        ScreenHeader(offer.takeaway?.name ?: offer.title, onBack = navigator::back) {
                            SaveHeart(offer.id in saved, onToggle = { saveOffer(offer) }, onPhoto = false)
                        }
                        HorizontalDivider(color = LocalTruColors.current.line)
                    }
                }

                OrderBar(offer, onOrder = { openOrder(offer) }, onCall = { call(offer) }, onShowInStore = { vm.shownInStore(offer); showInStore = true }, modifier = Modifier.align(Alignment.BottomCenter))
            }
            if (showInStore) ShowInStore(offer, onClose = { showInStore = false })
        }
    }
}

/** The picture on light green, with the white sheet's rounded top over its lower edge. */
@Composable
private fun Hero(offer: Offer, origin: String) {
    val tru = LocalTruColors.current
    Box(Modifier.fillMaxWidth().height(HeroHeight).background(tru.tint)) {
        if (offer.photo != null) {
            RemoteImage(offer.photo, Modifier.fillMaxSize().sharedOfferElement(SharedKeys.image(origin, offer.id)), width = 1280) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CuisineArt(offer.takeaway?.mainCuisine, Modifier.size(170.dp)) }
            }
        } else {
            Box(Modifier.fillMaxSize().padding(top = 24.dp, bottom = SheetCorner), contentAlignment = Alignment.Center) {
                CuisineArt(offer.takeaway?.mainCuisine, Modifier.size(180.dp).sharedOfferElement(SharedKeys.image(origin, offer.id)))
            }
        }
        Box(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(SheetCorner)
                .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(topStart = SheetCorner, topEnd = SheetCorner)),
        )
    }
}

/** Title and the deal, the takeaway, when it's valid, then three facts in boxes. */
@Composable
private fun Intro(offer: Offer, origin: String, onTakeaway: () -> Unit) {
    val now = rememberNow()
    val validity = validityNow(offer.timing, now)
    val price = shownPrice(offer.displayLabel, offer.promotionalPrice, offer.discountType, offer.value)
    val badge = @Composable { modifier: Modifier ->
        DealBadge(offer.displayLabel, large = true, modifier = modifier.sharedOfferElement(SharedKeys.label(origin, offer.id), scaleContent = true))
    }
    Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (offer.displayLabel.length <= 14) {
            Row(verticalAlignment = Alignment.Top) {
                Text(offer.title, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f).padding(top = 4.dp).semantics { heading() })
                Spacer(Modifier.width(12.dp))
                badge(Modifier)
            }
        } else {
            badge(Modifier)
            Text(offer.title, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
        }
        offer.takeaway?.let { t ->
            Row(
                Modifier.clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClickLabel = "Open ${t.name}", onClick = onTakeaway).padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                TakeawayLogo(t.name, t.logoUrl, 26.dp)
                Text(t.name, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (t.verified) VerifiedTick(size = 15.dp)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            StatusChip(
                validity.label,
                when (validity.tone) { ValidityTone.NOW -> ChipTone.POSITIVE; ValidityTone.LATER -> ChipTone.SUN; ValidityTone.OFF -> ChipTone.URGENT },
                icon = Icons.Rounded.Schedule,
            )
            if (price != null) StatusChip(money(price, pence = false), ChipTone.NEUTRAL)
        }
        offer.description?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        Stats(offer, now, Modifier.padding(top = 4.dp))
    }
}

private data class Stat(val icon: ImageVector, val tint: Color, val value: String, val label: String)

/** Rating (or open now), distance (or how to get it), and when it ends. */
@Composable
private fun Stats(offer: Offer, now: Instant, modifier: Modifier = Modifier) {
    val tru = LocalTruColors.current
    val green = MaterialTheme.colorScheme.primary
    val t = offer.takeaway
    val open = t?.let { openStatus(it.openingHours, now) }
    val first = when {
        t != null && t.ratingShown -> Stat(Icons.Rounded.Star, tru.star, ratingLabel(t.rating!!), "${t.reviewCount} ${if (t.reviewCount == 1) "review" else "reviews"}")
        open != null -> Stat(Icons.Rounded.Storefront, green, if (open.open) "Open" else "Closed", "Right now")
        else -> Stat(Icons.Rounded.Verified, green, if (t?.verified == true) "Verified" else "Listed", "Takeaway")
    }
    val second = distanceLabel(t?.distanceMiles)?.let { Stat(Icons.Rounded.NearMe, green, it, "Away") }
        ?: Stat(
            Icons.Rounded.DeliveryDining,
            green,
            when {
                offer.delivery && offer.collection -> "Both"
                offer.delivery -> "Delivery"
                offer.collection -> "Collect"
                else -> "In shop"
            },
            "How to get it",
        )
    val third = offer.endsAt?.let { Stat(Icons.Rounded.Schedule, if (endsToday(it, now)) tru.urgent else green, if (endsToday(it, now)) "Today" else ukDayMonth(it, now), "Ends") }
        ?: Stat(Icons.Rounded.Schedule, green, "Ongoing", "No end date")
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        listOf(first, second, third).forEach { StatBox(it.icon, it.tint, it.value, it.label, Modifier.weight(1f)) }
    }
}

/** How to use the offer: a code to copy, a link, a call, or showing the screen in the shop. */
@Composable
private fun RedeemSection(offer: Offer, onCopied: () -> Unit, onOrder: () -> Unit, onCall: () -> Unit, onShowInStore: () -> Unit) {
    val clipboard = LocalClipboard.current
    val haptics = LocalHapticFeedback.current
    val snackbar = LocalSnackbar.current
    val scope = LocalUiScope.current
    Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 20.dp)) {
        SectionHeader("How to redeem")
        Spacer(Modifier.height(8.dp))
        when (offer.redemptionType) {
            RedemptionType.CODE -> {
                val code = offer.code
                if (code != null) {
                    CodeTicket(code) {
                        scope.launch {
                            clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Offer code", code)))
                            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                            onCopied()
                            // Android 13+ confirms copies itself; a second message would only cover the order button
                            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                                val result = snackbar.showSnackbar(
                                    "Code copied. Paste it at checkout.",
                                    actionLabel = if (offer.orderLink != null) "Order now" else null,
                                )
                                if (result == SnackbarResult.ActionPerformed) onOrder()
                            }
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("Copy the code, then enter it when you order.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    RedeemHint(Icons.Rounded.Info, "Mention this offer when you order.")
                }
            }
            RedemptionType.DIRECT_LINK -> RedeemHint(Icons.Rounded.ShoppingBag, "Order online with the button below: the offer applies on the takeaway's own ordering page.")
            RedemptionType.PHONE -> {
                RedeemHint(Icons.Rounded.Phone, "Call to order and mention TruOffers to get the offer.")
                if (offer.takeaway?.phone != null) {
                    Spacer(Modifier.height(10.dp))
                    Button(onClick = onCall, modifier = Modifier.height(48.dp)) {
                        Icon(Icons.Rounded.Phone, null, Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Call ${offer.takeaway.phone}")
                    }
                }
            }
            RedemptionType.SHOW_IN_STORE -> RedeemHint(Icons.Rounded.PointOfSale, "Show this offer at the counter when you order: tap Show in store below.")
        }
    }
}

@Composable
private fun RedeemHint(icon: ImageVector, text: String) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(LocalTruColors.current.tint).padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(40.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerLowest), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
        }
        Text(text, style = MaterialTheme.typography.bodyMedium)
    }
}

/** The code on a light green ticket with a dashed green edge and a copy button. */
@Composable
private fun CodeTicket(code: String, onCopy: () -> Unit) {
    val tru = LocalTruColors.current
    val dash = MaterialTheme.colorScheme.primary
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(tru.tint)
            .drawBehind {
                val stroke = 1.5.dp.toPx()
                drawRoundRect(
                    color = dash,
                    topLeft = Offset(stroke / 2, stroke / 2),
                    size = Size(size.width - stroke, size.height - stroke),
                    cornerRadius = CornerRadius(18.dp.toPx()),
                    style = Stroke(width = stroke, pathEffect = PathEffect.dashPathEffect(floatArrayOf(14f, 10f))),
                )
            }
            .padding(start = 18.dp, end = 12.dp, top = 14.dp, bottom = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text("YOUR CODE", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, letterSpacing = 1.sp, color = MaterialTheme.colorScheme.primary)
            Text(
                code,
                style = MaterialTheme.typography.headlineSmall.copy(fontFamily = FontFamily.Monospace, letterSpacing = 2.sp),
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Spacer(Modifier.width(8.dp))
        Button(onClick = onCopy, modifier = Modifier.heightIn(min = 48.dp)) {
            Icon(Icons.Rounded.ContentCopy, null, Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text("Copy")
        }
    }
}

@Composable
private fun Details(offer: Offer) {
    val now = rememberNow()
    val rows = buildList {
        if (offer.minOrder > 0) add(Icons.Rounded.ShoppingBag to "Minimum order ${money(offer.minOrder, pence = false)}")
        add(
            Icons.Rounded.DeliveryDining to when {
                offer.delivery && offer.collection -> "Delivery and collection"
                offer.delivery -> "Delivery only"
                offer.collection -> "Collection only"
                else -> "In the shop"
            },
        )
        val days = if (offer.eligibleWeekdays.isNotEmpty()) dayList(offer.eligibleWeekdays) else ""
        val times = if (offer.dailyStartTime != null && offer.dailyEndTime != null) "${offer.dailyStartTime}–${offer.dailyEndTime}" else ""
        add(Icons.Rounded.EventAvailable to (listOf(days.ifEmpty { "Every day" }, times).filter { it.isNotEmpty() }.joinToString(", ")))
        offer.endsAt?.let { add(Icons.Rounded.Schedule to endsLabel(it, now)) }
        if (offer.maxRedemptions > 0) add(Icons.Rounded.Redeem to "Limited to the first ${offer.maxRedemptions} customers")
        if (offer.newCustomersOnly) add(Icons.Rounded.NewReleases to "New customers only")
        offer.freeItem?.let { add(Icons.Rounded.Redeem to "Free: $it") }
        if (offer.excludedItems.isNotEmpty()) add(Icons.Rounded.RemoveCircleOutline to "Not with: ${offer.excludedItems.joinToString(", ")}")
    }
    Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 20.dp)) {
        SectionHeader("Good to know")
        Spacer(Modifier.height(4.dp))
        rows.forEach { (icon, text) ->
            Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                TintIcon(icon)
                Text(text, style = MaterialTheme.typography.bodyLarge)
            }
        }
    }
}

@Composable
private fun TakeawayCard(offer: Offer, onOpen: () -> Unit) {
    val t = offer.takeaway ?: return
    val now = rememberNow()
    val open = openStatus(t.openingHours, now)
    Surface(
        onClick = onOpen,
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLowest,
        border = BorderStroke(1.dp, LocalTruColors.current.line),
        modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 20.dp),
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            TakeawayLogo(t.name, t.logoUrl, 52.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(t.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (t.verified) VerifiedTick()
                }
                val bits = listOfNotNull(t.takeIf { it.ratingShown }?.let { "★ ${ratingLabel(it.rating!!)}" }, distanceLabel(t.distanceMiles), t.town)
                if (bits.isNotEmpty()) Text(bits.joinToString("  ·  "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                if (open != null) Text(open.label, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = if (open.open) LocalTruColors.current.verified else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = "See takeaway", tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun Terms(terms: String) {
    var open by rememberSaveable { mutableStateOf(false) }
    Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 12.dp).animateContentSize()) {
        Row(
            Modifier.fillMaxWidth().clip(MaterialTheme.shapes.medium).clickable(onClickLabel = if (open) "Hide terms" else "Show terms") { open = !open }.padding(vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Terms and conditions", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            Icon(if (open) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, contentDescription = null)
        }
        if (open) Text(terms, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Pinned to the bottom: a round call button and the big green pill. */
@Composable
private fun OrderBar(offer: Offer, onOrder: () -> Unit, onCall: () -> Unit, onShowInStore: () -> Unit, modifier: Modifier = Modifier) {
    val phone = offer.takeaway?.phone
    val hasOrder = offer.orderLink != null
    val inStore = offer.redemptionType == RedemptionType.SHOW_IN_STORE
    if (!hasOrder && phone == null && !inStore) return
    Surface(modifier.fillMaxWidth(), color = MaterialTheme.colorScheme.surfaceContainerLowest, shadowElevation = 16.dp) {
        Row(
            Modifier.navigationBarsPadding().padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (phone != null && (hasOrder || inStore)) {
                Surface(
                    onClick = onCall,
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.surfaceContainerLowest,
                    border = BorderStroke(1.dp, LocalTruColors.current.line),
                    modifier = Modifier.size(56.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) { Icon(Icons.Rounded.Phone, contentDescription = "Call ${offer.takeaway.name}", tint = MaterialTheme.colorScheme.primary) }
                }
            }
            val (label, action) = when {
                inStore -> "Show in store" to onShowInStore
                hasOrder -> "Order now" to onOrder
                else -> "Call to order" to onCall
            }
            Button(onClick = action, modifier = Modifier.weight(1f).height(56.dp)) {
                Text(label, style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.width(8.dp))
                Icon(if (!inStore && !hasOrder) Icons.Rounded.Phone else Icons.AutoMirrored.Rounded.ArrowForward, null, Modifier.size(20.dp))
            }
        }
    }
}

/** Full screen, high contrast and bright, for showing to the staff. */
@Composable
private fun ShowInStore(offer: Offer, onClose: () -> Unit) {
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        DisposableEffect(window) {
            // Full brightness for this window only; it goes back when the dialog closes
            if (window != null) window.attributes = window.attributes.apply { screenBrightness = 1f }
            onDispose { }
        }
        Surface(Modifier.fillMaxSize(), color = Color.White, contentColor = Color(0xFF111111)) {
            Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Row(Modifier.fillMaxWidth()) {
                    Spacer(Modifier.weight(1f))
                    IconButton(onClick = onClose) { Icon(Icons.Rounded.Close, contentDescription = "Close", tint = Color(0xFF111111)) }
                }
                Spacer(Modifier.weight(1f))
                Text("TruOffers", style = MaterialTheme.typography.titleMedium, color = Brand.Green)
                Spacer(Modifier.height(16.dp))
                Text(offer.displayLabel, style = MaterialTheme.typography.displayMedium, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                Spacer(Modifier.height(12.dp))
                Text(offer.title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                offer.code?.let {
                    Spacer(Modifier.height(24.dp))
                    Text(it, style = MaterialTheme.typography.displaySmall.copy(fontFamily = FontFamily.Monospace, letterSpacing = 4.sp), fontWeight = FontWeight.Bold)
                }
                Spacer(Modifier.height(24.dp))
                Text(offer.takeaway?.name.orEmpty(), style = MaterialTheme.typography.titleLarge)
                offer.endsAt?.let { Text(endsLabel(it, Instant.now()), style = MaterialTheme.typography.bodyLarge) }
                Spacer(Modifier.weight(1f))
                Text("Show this screen to the staff when you order.", style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
            }
        }
    }
}

@Composable
private fun OfferLoading(origin: String, id: String, onBack: () -> Unit) {
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        Column {
            Box(Modifier.fillMaxWidth().height(HeroHeight).shimmer(RoundedCornerShape(0.dp)).sharedOfferElement(SharedKeys.image(origin, id)))
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.fillMaxWidth(0.8f).height(28.dp).shimmer())
                Box(Modifier.fillMaxWidth(0.4f).height(20.dp).shimmer())
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    repeat(3) { Box(Modifier.weight(1f).height(64.dp).shimmer(RoundedCornerShape(16.dp))) }
                }
                Box(Modifier.fillMaxWidth().height(80.dp).shimmer(RoundedCornerShape(18.dp)))
            }
        }
        Row(Modifier.statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp)) {
            CircleIconButton(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, "Back", onBack, onPhoto = true)
        }
    }
}

@Composable
private fun OfferProblem(notFound: Boolean, message: String?, onRetry: () -> Unit, onBack: () -> Unit) {
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        ScreenHeader("", onBack = onBack)
        MessageState(
            title = if (notFound) "This offer has ended" else "We couldn't load this offer",
            body = if (notFound) "The takeaway is no longer running it. There are plenty more near you." else message ?: "Please try again.",
            art = R.drawable.cuisine_dessert,
            action = if (notFound) "See offers near you" else "Try again",
            onAction = if (notFound) onBack else onRetry,
            modifier = Modifier.align(Alignment.Center),
        )
    }
}
