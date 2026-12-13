package uk.co.truoffers.app.ui.theme

import android.provider.Settings
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import uk.co.truoffers.app.R

// A clean food-app look: white surfaces, a fresh leaf green, soft green tints, near-black text and black pill buttons.
// The green is the darkest shade that still reads as fresh, so white text on it and green text on white meet WCAG AA.
object Brand {
    val Green = Color(0xFF3A8628)
    val GreenBright = Color(0xFF6DB33F)
    val Tint = Color(0xFFEEF6E7)
    val TintStrong = Color(0xFFE2EFD5)
    val Ink = Color(0xFF121212)
    val Muted = Color(0xFF6B7068)
    val Line = Color(0xFFECEDE8)
    val Star = Color(0xFFF2B01E)
    val Heart = Color(0xFFE5483B)
}

/** Colours beyond Material's roles. */
@Immutable
data class TruColors(
    /** The deal ("20% off") as a price pill */
    val dealBadge: Color,
    val onDealBadge: Color,
    val verified: Color,
    val star: Color,
    val heart: Color,
    val urgent: Color,
    val urgentContainer: Color,
    val onUrgentContainer: Color,
    val positiveContainer: Color,
    val onPositiveContainer: Color,
    val sunContainer: Color,
    val onSunContainer: Color,
    /** Soft green panels (banner, image backgrounds) and the stronger tint for selected tiles */
    val tint: Color,
    val tintStrong: Color,
    val line: Color,
    /** The black pill button ("Order now" on the banner) */
    val cta: Color,
    val onCta: Color,
    val artBackgrounds: List<Color>,
)

private val LightTru = TruColors(
    dealBadge = Brand.TintStrong,
    onDealBadge = Color(0xFF2C6A1D),
    verified = Brand.Green,
    star = Brand.Star,
    heart = Brand.Heart,
    urgent = Color(0xFFC2412F),
    urgentContainer = Color(0xFFFDECE8),
    onUrgentContainer = Color(0xFF8A2A1C),
    positiveContainer = Brand.Tint,
    onPositiveContainer = Color(0xFF2C6A1D),
    sunContainer = Color(0xFFFFF4D6),
    onSunContainer = Color(0xFF6B4E00),
    tint = Brand.Tint,
    tintStrong = Brand.TintStrong,
    line = Brand.Line,
    cta = Brand.Ink,
    onCta = Color.White,
    artBackgrounds = listOf(Brand.Tint, Color(0xFFFFF4E5), Color(0xFFF1F6EA), Color(0xFFFFF0EC)),
)

private val DarkTru = TruColors(
    dealBadge = Color(0xFF243320),
    onDealBadge = Color(0xFFB5E39A),
    verified = Color(0xFF7CC35A),
    star = Color(0xFFF5C04A),
    heart = Color(0xFFFF7A6E),
    urgent = Color(0xFFFF8A7A),
    urgentContainer = Color(0xFF3B1E19),
    onUrgentContainer = Color(0xFFFFD3CB),
    positiveContainer = Color(0xFF1B2617),
    onPositiveContainer = Color(0xFFB5E39A),
    sunContainer = Color(0xFF3A3016),
    onSunContainer = Color(0xFFFBE7B0),
    tint = Color(0xFF1B2617),
    tintStrong = Color(0xFF243320),
    line = Color(0xFF2A3026),
    cta = Color(0xFFEEF1EA),
    onCta = Color(0xFF121212),
    artBackgrounds = listOf(Color(0xFF1B2617), Color(0xFF2B2418), Color(0xFF1F2A1B), Color(0xFF2E1F1C)),
)

val LocalTruColors = staticCompositionLocalOf { LightTru }

/** True when the phone's "Remove animations" setting is on: decorative motion (shimmer, pops, morphs) is skipped. */
val LocalReduceMotion = staticCompositionLocalOf { false }

private val LightScheme: ColorScheme = lightColorScheme(
    primary = Brand.Green,
    onPrimary = Color.White,
    primaryContainer = Brand.TintStrong,
    onPrimaryContainer = Color(0xFF1F4F14),
    inversePrimary = Color(0xFF7CC35A),
    secondary = Color(0xFF55604F),
    onSecondary = Color.White,
    secondaryContainer = Brand.Tint,
    onSecondaryContainer = Color(0xFF1F4F14),
    tertiary = Brand.Heart,
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFFDECE8),
    onTertiaryContainer = Color(0xFF8A2A1C),
    background = Color.White,
    onBackground = Brand.Ink,
    surface = Color.White,
    onSurface = Brand.Ink,
    surfaceVariant = Color(0xFFF4F5F1),
    onSurfaceVariant = Brand.Muted,
    surfaceTint = Color.Transparent,
    surfaceBright = Color.White,
    surfaceDim = Color(0xFFE6E8E2),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFFAFBF8),
    surfaceContainer = Color(0xFFF6F7F3),
    surfaceContainerHigh = Color(0xFFF0F2EC),
    surfaceContainerHighest = Color(0xFFE9ECE4),
    inverseSurface = Color(0xFF242823),
    inverseOnSurface = Color(0xFFF2F4EE),
    outline = Color(0xFFC9CDC4),
    outlineVariant = Brand.Line,
    error = Color(0xFFC2412F),
    onError = Color.White,
    errorContainer = Color(0xFFFDECE8),
    onErrorContainer = Color(0xFF8A2A1C),
    scrim = Color.Black,
)

private val DarkScheme: ColorScheme = darkColorScheme(
    primary = Color(0xFF7CC35A),
    onPrimary = Color(0xFF10240A),
    primaryContainer = Color(0xFF243320),
    onPrimaryContainer = Color(0xFFB5E39A),
    inversePrimary = Brand.Green,
    secondary = Color(0xFFB9C2B2),
    onSecondary = Color(0xFF1E231B),
    secondaryContainer = Color(0xFF1B2617),
    onSecondaryContainer = Color(0xFFB5E39A),
    tertiary = Color(0xFFFF7A6E),
    onTertiary = Color(0xFF3B0D08),
    tertiaryContainer = Color(0xFF3B1E19),
    onTertiaryContainer = Color(0xFFFFD3CB),
    background = Color(0xFF0F120E),
    onBackground = Color(0xFFEEF1EA),
    surface = Color(0xFF0F120E),
    onSurface = Color(0xFFEEF1EA),
    surfaceVariant = Color(0xFF1D2219),
    onSurfaceVariant = Color(0xFFA9B0A3),
    surfaceTint = Color.Transparent,
    surfaceBright = Color(0xFF2A3026),
    surfaceDim = Color(0xFF0F120E),
    surfaceContainerLowest = Color(0xFF161A14),
    surfaceContainerLow = Color(0xFF141812),
    surfaceContainer = Color(0xFF1A1F17),
    surfaceContainerHigh = Color(0xFF21271D),
    surfaceContainerHighest = Color(0xFF2A3026),
    inverseSurface = Color(0xFFEEF1EA),
    inverseOnSurface = Color(0xFF1E231B),
    outline = Color(0xFF5B6356),
    outlineVariant = Color(0xFF2A3026),
    error = Color(0xFFFF8A7A),
    onError = Color(0xFF3B0D08),
    errorContainer = Color(0xFF3B1E19),
    onErrorContainer = Color(0xFFFFD3CB),
    scrim = Color.Black,
)

@OptIn(ExperimentalTextApi::class)
private fun inter(weight: Int) = Font(
    R.font.inter_variable,
    weight = FontWeight(weight),
    variationSettings = FontVariation.Settings(FontVariation.weight(weight)),
)

/** Inter (variable), the clean sans of the design. */
val Inter = FontFamily(inter(400), inter(500), inter(600), inter(700), inter(800))

private fun style(size: Int, line: Int, weight: FontWeight, tracking: Double = 0.0) =
    TextStyle(fontFamily = Inter, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight, letterSpacing = tracking.sp)

val TruTypography = Typography(
    displayLarge = style(48, 56, FontWeight.Bold, -1.0),
    displayMedium = style(40, 48, FontWeight.Bold, -0.8),
    displaySmall = style(34, 40, FontWeight.Bold, -0.6),
    headlineLarge = style(30, 37, FontWeight.Bold, -0.6),
    headlineMedium = style(26, 32, FontWeight.Bold, -0.4),
    headlineSmall = style(22, 28, FontWeight.Bold, -0.3),
    titleLarge = style(19, 25, FontWeight.Bold, -0.2),
    titleMedium = style(16, 22, FontWeight.SemiBold, -0.1),
    titleSmall = style(14, 20, FontWeight.SemiBold),
    bodyLarge = style(16, 23, FontWeight.Normal),
    bodyMedium = style(14, 20, FontWeight.Normal),
    bodySmall = style(12, 16, FontWeight.Normal),
    labelLarge = style(14, 20, FontWeight.SemiBold),
    labelMedium = style(12, 16, FontWeight.Medium),
    labelSmall = style(11, 14, FontWeight.Medium, 0.2),
)

val TruShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun TruOffersTheme(darkTheme: Boolean, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val reduceMotion = remember(context) {
        runCatching { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false)
    }
    CompositionLocalProvider(LocalTruColors provides if (darkTheme) DarkTru else LightTru, LocalReduceMotion provides reduceMotion) {
        MaterialExpressiveTheme(
            colorScheme = if (darkTheme) DarkScheme else LightScheme,
            motionScheme = MotionScheme.expressive(),
            shapes = TruShapes,
            typography = TruTypography,
            content = content,
        )
    }
}
