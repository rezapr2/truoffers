package uk.co.truoffers.business.ui.theme

import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import uk.co.truoffers.business.R

/** The app's colours, as in its design: a green, a yellow, near-black and soft paper greys. One look, light. */
object Tone {
    val Green = Color(0xFF106639)
    val Forest = Color(0xFF143E2A)
    val Yellow = Color(0xFFE9C320)
    val Ink = Color(0xFF171520)
    val White = Color(0xFFFFFFFF)
    val Paper = Color(0xFFF4F4EC)
    val Line = Color(0xFFE6E7DC)
    val Mint = Color(0xFFDEEFDF)

    /** Quiet text on green */
    val OnGreenQuiet = Color(0xFFCFE6D4)

    /** Quiet text on white or paper */
    val Quiet = Color(0xFF55584D)
    val Tab = Color(0xFF66695D)
    val Chevron = Color(0xFF777A6D)
    val SwitchOff = Color(0xFF8A8C7E)
    val Danger = Color(0xFFA93420)
}

val Poppins = FontFamily(
    Font(R.font.poppins_regular, FontWeight.Normal),
    Font(R.font.poppins_medium, FontWeight.Medium),
    Font(R.font.poppins_semibold, FontWeight.SemiBold),
)

private fun style(size: Int, weight: FontWeight, line: Double = 1.4, spacing: Double = 0.0) = TextStyle(
    fontFamily = Poppins,
    fontWeight = weight,
    fontSize = size.sp,
    lineHeight = line.em,
    letterSpacing = spacing.em,
    color = Tone.Ink,
    platformStyle = PlatformTextStyle(includeFontPadding = false),
    lineHeightStyle = LineHeightStyle(alignment = LineHeightStyle.Alignment.Center, trim = LineHeightStyle.Trim.None),
)

private fun heading(size: Int) = style(size, FontWeight.SemiBold, line = 1.12, spacing = -0.02).copy(lineBreak = LineBreak.Heading)

/** Text styles, named by their size in the design. */
object Type {
    val H48 = heading(48)
    val H40 = heading(40)
    val H36 = heading(36)
    val H32 = heading(32)
    val H30 = heading(30)
    val H28 = heading(28)
    val Giant = style(124, FontWeight.SemiBold, line = 1.0, spacing = -0.05)

    val Bold24 = style(24, FontWeight.SemiBold)
    val Bold22 = style(22, FontWeight.SemiBold)
    val Bold20 = style(20, FontWeight.SemiBold)
    val Bold18 = style(18, FontWeight.SemiBold)
    val Bold17 = style(17, FontWeight.SemiBold)
    val Bold16 = style(16, FontWeight.SemiBold)
    val Bold15 = style(15, FontWeight.SemiBold)
    val Bold14 = style(14, FontWeight.SemiBold)
    val Bold12 = style(12, FontWeight.SemiBold)
    val Mid20 = style(20, FontWeight.Medium)
    val Mid18 = style(18, FontWeight.Medium)
    val Mid16 = style(16, FontWeight.Medium)
    val Mid15 = style(15, FontWeight.Medium)
    val Mid14 = style(14, FontWeight.Medium)
    val Mid13 = style(13, FontWeight.Medium)
    val Mid12 = style(12, FontWeight.Medium)
    val Text15 = style(15, FontWeight.Normal).copy(color = Tone.Quiet)
    val Text14 = style(14, FontWeight.Normal).copy(color = Tone.Quiet)
    val Text13 = style(13, FontWeight.Normal).copy(color = Tone.Quiet)
}

@Composable
fun BusinessTheme(content: @Composable () -> Unit) {
    val colors = lightColorScheme(
        primary = Tone.Green,
        onPrimary = Tone.White,
        primaryContainer = Tone.Mint,
        onPrimaryContainer = Tone.Green,
        secondary = Tone.Green,
        onSecondary = Tone.White,
        secondaryContainer = Tone.Mint,
        onSecondaryContainer = Tone.Ink,
        tertiary = Tone.Yellow,
        onTertiary = Tone.Ink,
        tertiaryContainer = Tone.Mint,
        onTertiaryContainer = Tone.Ink,
        background = Tone.White,
        onBackground = Tone.Ink,
        surface = Tone.White,
        onSurface = Tone.Ink,
        surfaceVariant = Tone.Paper,
        onSurfaceVariant = Tone.Quiet,
        surfaceTint = Tone.White,
        surfaceContainerLowest = Tone.White,
        surfaceContainerLow = Tone.White,
        surfaceContainer = Tone.White,
        surfaceContainerHigh = Tone.White,
        surfaceContainerHighest = Tone.Paper,
        outline = Tone.Chevron,
        outlineVariant = Tone.Line,
        error = Tone.Danger,
        onError = Tone.White,
        inverseSurface = Tone.Ink,
        inverseOnSurface = Tone.White,
        inversePrimary = Tone.Yellow,
    )
    // Poppins also in the pieces Material draws: the calendar, the clock, the message bar
    val base = Typography()
    fun TextStyle.poppins() = copy(fontFamily = Poppins)
    val type = Typography(
        displayLarge = base.displayLarge.poppins(),
        displayMedium = base.displayMedium.poppins(),
        displaySmall = base.displaySmall.poppins(),
        headlineLarge = base.headlineLarge.poppins(),
        headlineMedium = base.headlineMedium.poppins(),
        headlineSmall = base.headlineSmall.poppins(),
        titleLarge = base.titleLarge.poppins(),
        titleMedium = base.titleMedium.poppins(),
        titleSmall = base.titleSmall.poppins(),
        bodyLarge = base.bodyLarge.poppins(),
        bodyMedium = base.bodyMedium.poppins(),
        bodySmall = base.bodySmall.poppins(),
        labelLarge = base.labelLarge.poppins(),
        labelMedium = base.labelMedium.poppins(),
        labelSmall = base.labelSmall.poppins(),
    )
    MaterialTheme(colorScheme = colors, typography = type) {
        CompositionLocalProvider(LocalTextSelectionColors provides TextSelectionColors(handleColor = Tone.Green, backgroundColor = Tone.Green.copy(alpha = 0.25f)), content = content)
    }
}
