package uk.co.truoffers.app.ui.components

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FavoriteBorder
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import uk.co.truoffers.app.core.distanceLabel
import uk.co.truoffers.app.core.endsToday
import uk.co.truoffers.app.core.isNew
import uk.co.truoffers.app.core.ratingLabel
import uk.co.truoffers.app.data.Offer
import uk.co.truoffers.app.ui.theme.LocalReduceMotion
import uk.co.truoffers.app.ui.theme.LocalTruColors
import java.time.Instant

/** The current time, ticking each minute, so "Open now" and "Ends today" stay right while a screen is open. */
@Composable
fun rememberNow(): Instant {
    val now by produceState(Instant.now()) {
        while (true) {
            delay(60_000)
            value = Instant.now()
        }
    }
    return now
}

/** Keys shared by a card and the offer page, so the photo and deal fly between them. */
object SharedKeys {
    fun image(origin: String, offerId: String) = "offer-image-$origin-$offerId"
    fun label(origin: String, offerId: String) = "offer-label-$origin-$offerId"
}

/** The heart in a white circle: a pop and a tap of feedback when saved. */
@Composable
fun SaveHeart(saved: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier, size: Dp = 44.dp, onPhoto: Boolean = true) {
    val haptics = LocalHapticFeedback.current
    val reduceMotion = LocalReduceMotion.current
    var popped by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(
        targetValue = if (popped && !reduceMotion) 1.3f else 1f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium),
        finishedListener = { popped = false },
        label = "heart",
    )
    LaunchedEffect(saved) { if (saved) popped = true }
    Surface(
        onClick = {
            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
            onToggle()
        },
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerLowest,
        border = if (onPhoto) null else BorderStroke(1.dp, LocalTruColors.current.line),
        shadowElevation = if (onPhoto) 2.dp else 0.dp,
        modifier = modifier.size(size).semantics { stateDescription = if (saved) "Saved" else "Not saved" },
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                if (saved) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                contentDescription = if (saved) "Remove from saved" else "Save offer",
                tint = if (saved) LocalTruColors.current.heart else MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.size(size * 0.5f).graphicsLayer { scaleX = scale; scaleY = scale },
            )
        }
    }
}

/** One short flag for the corner of a card's picture: paid placement first, then urgency, then freshness. */
private enum class TileFlag(val text: String) { PROMOTED("Promoted"), ENDS_TODAY("Ends today"), NEW("New") }

private fun tileFlag(offer: Offer, now: Instant): TileFlag? = when {
    offer.promoted -> TileFlag.PROMOTED
    endsToday(offer.endsAt, now) -> TileFlag.ENDS_TODAY
    isNew(offer.createdAt, now) -> TileFlag.NEW
    else -> null
}

@Composable
private fun FlagPill(flag: TileFlag, modifier: Modifier = Modifier) {
    val tru = LocalTruColors.current
    val color = when (flag) {
        TileFlag.PROMOTED -> MaterialTheme.colorScheme.onSurfaceVariant
        TileFlag.ENDS_TODAY -> tru.urgent
        TileFlag.NEW -> MaterialTheme.colorScheme.primary
    }
    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainerLowest, modifier = modifier) {
        Text(
            flag.text,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Bold,
            color = color,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
        )
    }
}

/** "★ 4.6 · 0.3 mi", or the town, so every card has the same lines. */
@Composable
private fun MetaLine(offer: Offer, modifier: Modifier = Modifier) {
    val takeaway = offer.takeaway
    val place = distanceLabel(takeaway?.distanceMiles) ?: takeaway?.town ?: takeaway?.mainCuisine?.name
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        if (takeaway != null && takeaway.ratingShown) {
            Icon(Icons.Rounded.Star, null, tint = LocalTruColors.current.star, modifier = Modifier.size(14.dp))
            Spacer(Modifier.width(2.dp))
            Text(ratingLabel(takeaway.rating!!), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
            if (place != null) Text("  ·  ", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(
            place ?: " ",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * The offer card of the design, two to a row: the picture with the heart, the title, the takeaway, rating and
 * distance, then the deal in green with the arrow. [saved] null hides the heart (the small "More nearby" cards).
 */
@Composable
fun OfferTile(
    offer: Offer,
    origin: String,
    saved: Boolean?,
    now: Instant,
    onOpen: () -> Unit,
    onToggleSave: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val tru = LocalTruColors.current
    Card(
        onClick = onOpen,
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, tru.line),
        modifier = modifier.fillMaxWidth().semantics { role = Role.Button },
    ) {
        Column(Modifier.padding(8.dp)) {
            Box(Modifier.fillMaxWidth().aspectRatio(1.1f).clip(RoundedCornerShape(16.dp)).background(tru.tint)) {
                RemoteImage(offer.photo, Modifier.fillMaxSize().sharedOfferElement(SharedKeys.image(origin, offer.id)), width = 640) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CuisineArt(offer.takeaway?.mainCuisine, Modifier.size(78.dp))
                    }
                }
                tileFlag(offer, now)?.let { FlagPill(it, Modifier.align(Alignment.TopStart).padding(8.dp)) }
                if (saved != null) SaveHeart(saved, onToggleSave, Modifier.align(Alignment.TopEnd).padding(6.dp), size = 34.dp)
            }
            Column(Modifier.padding(start = 6.dp, end = 4.dp, top = 10.dp, bottom = 2.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(offer.title, style = MaterialTheme.typography.titleSmall, minLines = 2, maxLines = 2, overflow = TextOverflow.Ellipsis)
                offer.takeaway?.let { t ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(
                            t.name,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (t.verified) VerifiedTick(size = 13.dp)
                    }
                }
                MetaLine(offer)
                Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        offer.displayLabel,
                        style = MaterialTheme.typography.titleMedium.copy(lineHeight = 1.15.em),
                        fontWeight = FontWeight.ExtraBold,
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        autoSize = TextAutoSize.StepBased(minFontSize = 12.sp, maxFontSize = 17.sp, stepSize = 0.5.sp),
                        modifier = Modifier.weight(1f).sharedOfferElement(SharedKeys.label(origin, offer.id), scaleContent = true),
                    )
                    Spacer(Modifier.width(6.dp))
                    GreenArrow()
                }
            }
        }
    }
}

/** A grey stand-in for a tile while offers load. */
@Composable
fun OfferTileSkeleton(modifier: Modifier = Modifier) {
    Card(
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, LocalTruColors.current.line),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(8.dp)) {
            Box(Modifier.fillMaxWidth().aspectRatio(1.1f).shimmer(RoundedCornerShape(16.dp)))
            Column(Modifier.padding(start = 6.dp, end = 6.dp, top = 12.dp, bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.fillMaxWidth(0.9f).height(16.dp).shimmer())
                Box(Modifier.fillMaxWidth(0.6f).height(12.dp).shimmer())
                Box(Modifier.fillMaxWidth(0.45f).height(12.dp).shimmer())
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f).padding(end = 24.dp).height(20.dp).shimmer())
                    Box(Modifier.size(32.dp).shimmer(RoundedCornerShape(10.dp)))
                }
            }
        }
    }
}
