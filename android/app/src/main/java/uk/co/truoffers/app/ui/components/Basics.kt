package uk.co.truoffers.app.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.SubcomposeAsyncImage
import uk.co.truoffers.app.R
import uk.co.truoffers.app.core.ratingLabel
import uk.co.truoffers.app.data.Cuisine
import uk.co.truoffers.app.data.remote.ApiClient
import uk.co.truoffers.app.ui.theme.LocalReduceMotion
import uk.co.truoffers.app.ui.theme.LocalTruColors
import kotlin.math.abs

// ---- Cuisine illustrations (res/drawable/cuisine_*.xml, generated from the website's CuisineArt.tsx) ----

// First match wins: the same list, in the same order, as the website's CuisineArt.tsx.
private val CUISINE_KEYWORDS: List<Pair<Regex, Int>> = listOf(
    Regex("breakfast") to R.drawable.cuisine_breakfast,
    Regex("pizza|calzone") to R.drawable.cuisine_pizza,
    Regex("burger|american|grill|bbq") to R.drawable.cuisine_burger,
    Regex("indian|curry|bangla|nepal|pakistan|biryani|tandoori") to R.drawable.cuisine_curry,
    Regex("chinese|cantonese|sichuan|dim.?sum") to R.drawable.cuisine_box,
    Regex("duck") to R.drawable.cuisine_duck,
    Regex("fish|chip|chippy|seafood") to R.drawable.cuisine_fish,
    Regex("kebab|doner|shawarma|turkish|greek|lebanese|middle.?east|arab|gyro") to R.drawable.cuisine_kebab,
    Regex("thai|noodle|ramen|japan|sushi|vietnam|korea|malay|asian|chow.?mein") to R.drawable.cuisine_noodles,
    Regex("chicken|wing|peri") to R.drawable.cuisine_chicken,
    Regex("milkshake|shake|smoothie|juice|drink|bubble.?tea") to R.drawable.cuisine_drink,
    Regex("dessert|cake|sweet|ice.?cream|bakery|waffle|donut|doughnut") to R.drawable.cuisine_dessert,
    Regex("italian|pasta|spaghetti") to R.drawable.cuisine_pasta,
    Regex("mexican|taco") to R.drawable.cuisine_taco,
    Regex("wrap|burrito") to R.drawable.cuisine_wrap,
    Regex("sandwich|panini|\\bdeli\\b") to R.drawable.cuisine_sandwich,
    Regex("\\bbread\\b") to R.drawable.cuisine_bread,
    Regex("\\bfries\\b") to R.drawable.cuisine_fries,
    Regex("coffee|cafe|café") to R.drawable.cuisine_coffee,
    Regex("salad|vegan|vegetarian|veggie") to R.drawable.cuisine_salad,
    Regex("steak|pork|halal|meat|butcher") to R.drawable.cuisine_steak,
    Regex("\\bpies?\\b") to R.drawable.cuisine_pie,
    Regex("\\brice\\b") to R.drawable.cuisine_rice,
    Regex("soup") to R.drawable.cuisine_soup,
    Regex("grocer|supermarket|convenience") to R.drawable.cuisine_grocery,
    Regex("spanish|paella|tapas") to R.drawable.cuisine_paella,
    Regex("french|croissant") to R.drawable.cuisine_croissant,
    Regex("german|pretzel") to R.drawable.cuisine_pretzel,
    Regex("caribbean|jamaica|jerk") to R.drawable.cuisine_pepper,
    Regex("africa|nigeria|ghana|ethiopia|jollof") to R.drawable.cuisine_pot,
)

/** The illustration for a cuisine, matched on its slug and name like the website; the covered dish otherwise. */
@DrawableRes
fun cuisineArt(slug: String?, name: String?): Int {
    val text = "${slug.orEmpty()} ${name.orEmpty()}".lowercase()
    return CUISINE_KEYWORDS.firstOrNull { it.first.containsMatchIn(text) }?.second ?: R.drawable.cuisine_dish
}

@Composable
fun CuisineArt(cuisine: Cuisine?, modifier: Modifier = Modifier) {
    Image(painterResource(cuisineArt(cuisine?.slug, cuisine?.name)), contentDescription = null, modifier = modifier)
}

/** A soft panel with the cuisine illustration, for cards without a food photo. Its tint is steady per takeaway. */
@Composable
fun CuisinePanel(cuisine: Cuisine?, seed: String, modifier: Modifier = Modifier, artSize: Dp = 72.dp) {
    val colors = LocalTruColors.current.artBackgrounds
    Box(modifier.background(colors[abs(seed.hashCode()) % colors.size]), contentAlignment = Alignment.Center) {
        CuisineArt(cuisine, Modifier.size(artSize))
    }
}

// ---- Images ----

/** A photo or logo from the API, with [fallback] while loading and if it fails. */
@Composable
fun RemoteImage(
    path: String?,
    modifier: Modifier = Modifier,
    width: Int = 640,
    contentScale: ContentScale = ContentScale.Crop,
    contentDescription: String? = null,
    fallback: @Composable () -> Unit,
) {
    val url = ApiClient.imageUrl(path, width)
    if (url == null) {
        Box(modifier) { fallback() }
        return
    }
    SubcomposeAsyncImage(
        model = url,
        contentDescription = contentDescription,
        contentScale = contentScale,
        modifier = modifier,
        loading = { fallback() },
        error = { fallback() },
    )
}

/** The takeaway's round logo, or its initials on a brand tint. */
@Composable
fun TakeawayLogo(name: String, logoUrl: String?, size: Dp, modifier: Modifier = Modifier) {
    // "Cluck & Co" → "CC": only words that start with a letter or digit
    val initials = name.split(' ').filter { it.firstOrNull()?.isLetterOrDigit() == true }.take(2).joinToString("") { it.first().uppercase() }
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerLowest,
        shadowElevation = 1.dp,
        modifier = modifier.size(size),
    ) {
        RemoteImage(logoUrl, Modifier.fillMaxSize().clip(CircleShape), width = 160, contentScale = ContentScale.Crop) {
            Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primaryContainer), contentAlignment = Alignment.Center) {
                Text(initials, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onPrimaryContainer, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

// ---- Badges and chips ----

/** The deal itself, as a green pill: "20% off", "Buy 1 Get 1 Free". */
@Composable
fun DealBadge(label: String, modifier: Modifier = Modifier, large: Boolean = false) {
    val style = when {
        large && label.length > 16 -> MaterialTheme.typography.titleMedium
        large -> MaterialTheme.typography.titleLarge
        label.length > 20 -> MaterialTheme.typography.labelLarge
        else -> MaterialTheme.typography.titleSmall
    }
    Surface(
        color = MaterialTheme.colorScheme.primary,
        contentColor = MaterialTheme.colorScheme.onPrimary,
        shape = RoundedCornerShape(if (large) 20.dp else 14.dp),
        modifier = modifier,
    ) {
        Text(
            label,
            style = style,
            fontWeight = FontWeight.Bold,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = if (large) 16.dp else 12.dp, vertical = if (large) 8.dp else 5.dp).widthIn(max = 260.dp),
        )
    }
}

enum class ChipTone { POSITIVE, URGENT, SUN, NEUTRAL }

@Composable
fun StatusChip(text: String, tone: ChipTone, modifier: Modifier = Modifier, icon: ImageVector? = null) {
    val tru = LocalTruColors.current
    val (bg, fg) = when (tone) {
        ChipTone.POSITIVE -> tru.positiveContainer to tru.onPositiveContainer
        ChipTone.URGENT -> tru.urgentContainer to tru.onUrgentContainer
        ChipTone.SUN -> tru.sunContainer to tru.onSunContainer
        ChipTone.NEUTRAL -> MaterialTheme.colorScheme.surfaceContainerHigh to MaterialTheme.colorScheme.onSurfaceVariant
    }
    Row(
        modifier.clip(RoundedCornerShape(8.dp)).background(bg).padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (icon != null) Icon(icon, null, tint = fg, modifier = Modifier.size(14.dp))
        Text(text, style = MaterialTheme.typography.labelMedium, color = fg, maxLines = 1)
    }
}

@Composable
fun VerifiedTick(modifier: Modifier = Modifier, size: Dp = 16.dp) {
    Icon(Icons.Rounded.Verified, contentDescription = "Verified by TruOffers", tint = LocalTruColors.current.verified, modifier = modifier.size(size))
}

/** "★ 4.6 (128)". */
@Composable
fun RatingText(rating: Double, count: Int, modifier: Modifier = Modifier, showCount: Boolean = true) {
    Row(
        modifier.semantics(mergeDescendants = true) { contentDescription = "Rated ${ratingLabel(rating)} out of 5 from $count reviews" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.Star, null, tint = LocalTruColors.current.star, modifier = Modifier.size(16.dp))
        Spacer(Modifier.size(2.dp))
        Text(ratingLabel(rating), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurface)
        if (showCount) Text(" ($count)", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

// ---- Loading placeholders ----

/** A soft moving highlight for placeholders, still when animations are off. */
@Composable
fun Modifier.shimmer(shape: androidx.compose.ui.graphics.Shape = RoundedCornerShape(12.dp)): Modifier {
    val base = MaterialTheme.colorScheme.surfaceContainerHigh
    val highlight = MaterialTheme.colorScheme.surfaceContainerLowest
    if (LocalReduceMotion.current) return this.clip(shape).background(base)
    val transition = rememberInfiniteTransition(label = "shimmer")
    val x by transition.animateFloat(0f, 1f, infiniteRepeatable(tween(1100, easing = LinearEasing), RepeatMode.Restart), label = "shimmerX")
    return this.clip(shape).background(
        Brush.linearGradient(
            colors = listOf(base, highlight.copy(alpha = 0.9f), base),
            start = androidx.compose.ui.geometry.Offset(x * 1600f - 600f, 0f),
            end = androidx.compose.ui.geometry.Offset(x * 1600f, 300f),
        ),
    )
}

// ---- Whole-screen messages ----

/** A friendly empty or error state: picture, a line or two, and one action. */
@Composable
fun MessageState(
    title: String,
    body: String,
    modifier: Modifier = Modifier,
    @DrawableRes art: Int = R.drawable.cuisine_dish,
    action: String? = null,
    onAction: () -> Unit = {},
    secondaryAction: String? = null,
    onSecondaryAction: () -> Unit = {},
) {
    Column(
        modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(128.dp).clip(CircleShape).background(LocalTruColors.current.tint), contentAlignment = Alignment.Center) {
            Image(painterResource(art), null, modifier = Modifier.size(84.dp))
        }
        Spacer(Modifier.height(4.dp))
        Text(title, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Text(body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        if (action != null) {
            Spacer(Modifier.height(4.dp))
            Button(onClick = onAction, modifier = Modifier.height(52.dp)) { Text(action, style = MaterialTheme.typography.titleSmall) }
        }
        if (secondaryAction != null) {
            OutlinedButton(onClick = onSecondaryAction, modifier = Modifier.height(52.dp)) { Text(secondaryAction, style = MaterialTheme.typography.titleSmall) }
        }
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
        action?.invoke()
    }
}

// ---- Shared element transitions (card → offer page) ----

@OptIn(ExperimentalSharedTransitionApi::class)
val LocalSharedTransitionScope = compositionLocalOf<SharedTransitionScope?> { null }
val LocalNavAnimatedScope = compositionLocalOf<AnimatedVisibilityScope?> { null }

/**
 * Lets the element fly between screens with the same [key]; does nothing when animations are off. [scaleContent] is
 * for text that changes size on the way (the deal badge): it's scaled as a picture instead of re-flowing, so the words
 * never clip mid-flight.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun Modifier.sharedOfferElement(key: String, scaleContent: Boolean = false): Modifier {
    val shared = LocalSharedTransitionScope.current ?: return this
    val animated = LocalNavAnimatedScope.current ?: return this
    if (LocalReduceMotion.current) return this
    return with(shared) {
        val state = rememberSharedContentState(key)
        if (scaleContent) {
            this@sharedOfferElement.sharedBounds(sharedContentState = state, animatedVisibilityScope = animated)
        } else {
            this@sharedOfferElement.sharedElement(sharedContentState = state, animatedVisibilityScope = animated)
        }
    }
}
