package uk.co.truoffers.business.ui.components

import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.max
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.LifecycleStartEffect
import coil3.compose.AsyncImage
import uk.co.truoffers.business.data.remote.ApiClient
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type
import kotlin.math.roundToInt

// ---- The screen's edges ----

/** The design leaves 56 above the first thing on a screen; more where a phone's own bar needs it. */
@Composable
fun topSpace(design: Dp = 56.dp): Dp = max(design, WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 12.dp)

@Composable
fun bottomSpace(design: Dp = 34.dp): Dp = max(design, WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + 16.dp)

/**
 * Scrolls a whole screen. Once it has moved by more than [after], [cover] sits behind the clock so that nothing runs into it.
 */
@Composable
fun Modifier.scrollsUnderClock(cover: Color = Tone.White, after: Dp = 0.dp): Modifier {
    val scroll = rememberScrollState()
    val clock = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    return drawWithContent {
        drawContent()
        if (scroll.value > after.toPx()) drawRect(cover, size = Size(size.width, clock.toPx()))
    }.verticalScroll(scroll)
}

/** White clock and battery over the green screens, dark over the rest. */
@Composable
fun StatusBar(light: Boolean) {
    val activity = LocalActivity.current as? ComponentActivity
    LifecycleStartEffect(light, activity) {
        activity?.window?.let { WindowInsetsControllerCompat(it, it.decorView).isAppearanceLightStatusBars = !light }
        onStopOrDispose { }
    }
}

/**
 * A page: back, a heading, whatever scrolls, and what stays at the bottom. [middle] goes between back and [action].
 */
@Composable
fun Page(
    title: String?,
    onBack: (() -> Unit)?,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    gap: Dp = 22.dp,
    action: (@Composable () -> Unit)? = null,
    middle: (@Composable RowScope.() -> Unit)? = null,
    bottom: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    StatusBar(light = false)
    Column(modifier.fillMaxSize().background(Tone.White).imePadding()) {
        Column(
            Modifier
                .weight(1f)
                .scrollsUnderClock()
                .padding(start = 24.dp, end = 24.dp, top = topSpace(), bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(gap),
        ) {
            if (onBack != null || action != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (onBack != null) BackButton(onBack)
                    if (middle != null) middle() else Spacer(Modifier.weight(1f))
                    action?.invoke()
                }
            }
            if (title != null) Heading(title, subtitle)
            content()
            if (bottom == null) Spacer(Modifier.height(bottomSpace() - 20.dp))
        }
        if (bottom != null) PageBottom(content = bottom)
    }
}

@Composable
fun PageBottom(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = bottomSpace()), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
}

@Composable
fun Heading(title: String, subtitle: String? = null, style: TextStyle = Type.H32) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        BigText(title, style = style, modifier = Modifier.semantics { heading() })
        if (subtitle != null) Text(subtitle, style = Type.Text15)
    }
}

/** How tall a line of Poppins is by itself, for each unit of its size. */
private const val OWN_HEIGHT = 1.4f

/**
 * Headings and big figures, which are set tighter than that. Android still gives the first and last line the font's own
 * height; here that is taken off, so they sit where the design has them.
 */
@Composable
fun BigText(text: String, style: TextStyle, modifier: Modifier = Modifier, color: Color = Color.Unspecified, textAlign: TextAlign? = null, maxLines: Int = Int.MAX_VALUE, overflow: TextOverflow = TextOverflow.Clip) {
    val spare = with(LocalDensity.current) { (style.fontSize.toPx() * (OWN_HEIGHT - style.lineHeight.value) / 2).roundToInt() }
    Text(text, modifier.snug { spare }, color, textAlign = textAlign, maxLines = maxLines, overflow = overflow, style = style)
}

/** Takes [spare] pixels off the top and off the bottom, worked out from the height. */
fun Modifier.snug(spare: (height: Int) -> Int): Modifier = layout { measurable, constraints ->
    val text = measurable.measure(constraints.copy(minHeight = 0))
    val cut = spare(text.height).coerceIn(0, text.height / 2)
    layout(text.width, text.height - 2 * cut) { text.place(0, -cut) }
}

@Composable
fun BackButton(onClick: () -> Unit, background: Color = Tone.Paper, color: Color = Tone.Ink) = SquareButton(LineIcons.Back, "Back", onClick, background, color)

@Composable
fun SquareButton(icon: LineIcon, label: String, onClick: () -> Unit, background: Color = Tone.Paper, color: Color = Tone.Ink, badge: Boolean = false) {
    Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(background).clickable(role = Role.Button, onClick = onClick), contentAlignment = Alignment.Center) {
        Glyph(icon, color, label = label)
        if (badge) Box(Modifier.align(Alignment.TopEnd).offset(x = (-10).dp, y = 9.dp).size(10.dp).background(Tone.Yellow, CircleShape))
    }
}

// ---- Buttons ----

enum class ButtonLook(val background: Color, val color: Color) {
    GREEN(Tone.Green, Tone.White),
    YELLOW(Tone.Yellow, Tone.Ink),
    PAPER(Tone.Paper, Tone.Ink),
    WHITE(Tone.White, Tone.Ink),
    DANGER(Tone.Paper, Tone.Danger),
    CLEAR(Color.Transparent, Tone.Ink),
}

@Composable
fun BigButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    look: ButtonLook = ButtonLook.GREEN,
    icon: LineIcon? = null,
    enabled: Boolean = true,
    busy: Boolean = false,
    height: Dp = 56.dp,
) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = height)
            .clip(RoundedCornerShape(16.dp))
            .background(if (enabled || look == ButtonLook.CLEAR) look.background else Tone.Line)
            .clickable(enabled = enabled && !busy, role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val color = if (enabled) look.color else Tone.Quiet
        if (busy) {
            CircularProgressIndicator(Modifier.size(22.dp).semantics { contentDescription = "Working" }, color = color, strokeWidth = 2.5.dp)
        } else {
            if (icon != null) Glyph(icon, color)
            Text(text, style = Type.Bold16, color = color, textAlign = TextAlign.Center)
        }
    }
}

/** Words that do something. */
@Composable
fun TextLink(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = Tone.Green, style: TextStyle = Type.Bold15, enabled: Boolean = true) {
    Text(
        text,
        style = style,
        color = if (enabled) color else Tone.Quiet,
        modifier = modifier.clip(RoundedCornerShape(8.dp)).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(vertical = 12.dp),
    )
}

/** One of a few choices, side by side. */
@Composable
fun <T> Segments(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier, height: Dp = 48.dp, weight: (T) -> Float = { 1f }) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for ((value, label) in options) {
            val on = value == selected
            Box(
                Modifier
                    .weight(weight(value))
                    .heightIn(min = height)
                    .clip(RoundedCornerShape(14.dp))
                    .background(if (on) Tone.Ink else Tone.Paper)
                    .selectable(selected = on, role = Role.Tab) { onSelect(value) }
                    .padding(horizontal = 6.dp, vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) { Text(label, style = Type.Bold15, color = if (on) Tone.White else Tone.Ink, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
    }
}

@Composable
fun Chip(text: String, on: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(14.dp)).background(if (on) Tone.Ink else Tone.Paper).selectable(selected = on, role = Role.Checkbox, onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, style = Type.Bold15, color = if (on) Tone.White else Tone.Ink) }
}

/** A round button with a plus or minus, for amounts. */
@Composable
fun StepButton(icon: LineIcon, label: String, onClick: () -> Unit, size: Dp = 64.dp, enabled: Boolean = true) {
    Box(Modifier.size(size).clip(CircleShape).background(Tone.White).clickable(enabled = enabled, role = Role.Button, onClick = onClick), contentAlignment = Alignment.Center) {
        Glyph(icon, if (enabled) Tone.Green else Tone.SwitchOff, size = size * 0.4375f, weight = 2.6f, label = label)
    }
}

// ---- On and off ----

/** Only the picture: the row it is in is what gets tapped. */
@Composable
private fun SwitchPicture(on: Boolean) {
    val x by animateDpAsState(if (on) 26.dp else 4.dp, label = "switch")
    Box(Modifier.size(width = 52.dp, height = 30.dp).background(if (on) Tone.Green else Tone.SwitchOff, CircleShape)) {
        Box(Modifier.offset { IntOffset(x.roundToPx(), 4.dp.roundToPx()) }.size(22.dp).background(Tone.White, CircleShape))
    }
}

@Composable
fun SwitchRow(label: String, on: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier, detail: String? = null, enabled: Boolean = true, divider: Boolean = true, labelStyle: TextStyle = Type.Mid16) {
    Column(modifier) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).toggleable(value = on, enabled = enabled, role = Role.Switch, onValueChange = onChange).padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(label, style = labelStyle)
                if (detail != null) Text(detail, style = Type.Text13)
            }
            SwitchPicture(on)
        }
        if (divider) Divider()
    }
}

/** A switch on its own, for a row whose other half does something else. */
@Composable
fun Switch(on: Boolean, label: String, onChange: (Boolean) -> Unit, enabled: Boolean = true) {
    Box(
        Modifier.size(width = 52.dp, height = 48.dp).toggleable(value = on, enabled = enabled, role = Role.Switch, interactionSource = remember { MutableInteractionSource() }, indication = null, onValueChange = onChange).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { SwitchPicture(on) }
}

// ---- Rows ----

@Composable
fun Divider() = Box(Modifier.fillMaxWidth().height(1.dp).background(Tone.Line))

/** A line of a menu or a form: what it is, what it is set to, and an arrow when it leads somewhere. */
@Composable
fun SettingRow(
    label: String,
    modifier: Modifier = Modifier,
    value: String? = null,
    detail: String? = null,
    icon: LineIcon? = null,
    color: Color = Tone.Ink,
    divider: Boolean = true,
    tag: String? = null,
    enabled: Boolean = true,
    onClick: (() -> Unit)? = null,
) {
    Column(modifier) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .then(if (onClick != null) Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onClick) else Modifier)
                .padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icon != null) Glyph(icon, if (color == Tone.Ink) Tone.Green else color)
            Column(Modifier.weight(1f)) {
                Text(label, style = Type.Mid16, color = color)
                if (detail != null) Text(detail, style = Type.Text13)
            }
            if (value != null) Text(value, style = Type.Text14, textAlign = TextAlign.End, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 190.dp))
            if (tag != null) Badge(tag)
            if (onClick != null && tag == null) Chevron()
        }
        if (divider) Divider()
    }
}

// ---- Small things ----

@Composable
fun Badge(text: String, background: Color = Tone.Yellow, color: Color = Tone.Ink) {
    Text(text, style = Type.Bold12, color = color, maxLines = 1, modifier = Modifier.background(background, RoundedCornerShape(8.dp)).padding(horizontal = 9.dp, vertical = 4.dp))
}

@Composable
fun Figure(value: String, label: String, modifier: Modifier = Modifier, color: Color = Tone.Ink, labelColor: Color = Tone.Quiet) {
    Column(modifier.semantics(mergeDescendants = true) { }) {
        BigText(value, style = Type.H28, color = color, maxLines = 1)
        Text(label, style = Type.Mid13, color = labelColor)
    }
}

/** A coloured panel, tappable or not. */
@Composable
fun Panel(
    modifier: Modifier = Modifier,
    background: Color = Tone.Paper,
    shape: Shape = RoundedCornerShape(22.dp),
    padding: PaddingValues = PaddingValues(horizontal = 22.dp, vertical = 20.dp),
    onClick: (() -> Unit)? = null,
    gap: Dp = 4.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier.fillMaxWidth().clip(shape).background(background).then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier).padding(padding),
        verticalArrangement = Arrangement.spacedBy(gap),
        content = content,
    )
}

/** Something to know, or to do: yellow when it needs the owner. */
@Composable
fun Notice(title: String, modifier: Modifier = Modifier, body: String? = null, background: Color = Tone.Yellow, icon: LineIcon? = null, onClick: (() -> Unit)? = null) {
    val quiet = if (background == Tone.Yellow) Tone.Ink else Tone.Quiet
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(background).then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier).padding(horizontal = 20.dp, vertical = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) Glyph(icon, if (background == Tone.Yellow) Tone.Ink else Tone.Green, size = 24.dp)
        Column(Modifier.weight(1f)) {
            Text(title, style = Type.Bold16)
            if (body != null) Text(body, style = Type.Text14, color = quiet)
        }
        if (onClick != null) Chevron(Tone.Ink, 20.dp)
    }
}

/** The TruOffers mark: two dots and a slash, on a 100 x 100 grid. */
@Composable
fun PercentMark(size: Dp, dots: Color, slash: Color, modifier: Modifier = Modifier) {
    Canvas(modifier.size(size)) {
        val u = this.size.width / 100f
        drawCircle(dots, 17 * u, Offset(24 * u, 24 * u))
        drawCircle(dots, 17 * u, Offset(76 * u, 76 * u))
        drawLine(slash, Offset(78 * u, 12 * u), Offset(22 * u, 88 * u), strokeWidth = 13 * u, cap = StrokeCap.Round)
    }
}

/** The takeaway's logo, or the first letter of its name. */
@Composable
fun ShopLogo(logo: String?, initial: String, size: Dp = 60.dp, corner: Dp = 18.dp) {
    Box(Modifier.size(size).clip(RoundedCornerShape(corner)).background(Tone.Yellow), contentAlignment = Alignment.Center) {
        Text(initial, style = Type.H28)
        ApiClient.imageUrl(logo, 320)?.let { AsyncImage(model = it, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize().background(Tone.White)) }
    }
}

/** A coupon: a tear-off line with a notch bitten out of each side. */
@Composable
fun Coupon(background: Color, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, behind: Color = Tone.White, top: @Composable ColumnScope.() -> Unit, bottom: @Composable RowScope.() -> Unit) {
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(background).then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)) {
        Column(Modifier.fillMaxWidth().padding(start = 22.dp, end = 22.dp, top = 20.dp, bottom = 18.dp), content = top)
        Canvas(Modifier.fillMaxWidth().height(2.dp)) {
            val y = size.height / 2
            drawLine(behind, Offset(0f, y), Offset(size.width, y), strokeWidth = 2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx())))
            drawCircle(behind, 11.dp.toPx(), Offset(0f, y))
            drawCircle(behind, 11.dp.toPx(), Offset(size.width, y))
        }
        Row(
            Modifier.fillMaxWidth().padding(start = 22.dp, end = 22.dp, top = 14.dp, bottom = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.Start),
            verticalAlignment = Alignment.CenterVertically,
            content = bottom,
        )
    }
}

/** An icon over a word, in a soft square. */
@Composable
fun ActionTile(icon: LineIcon, label: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    Column(
        modifier.heightIn(min = 84.dp).clip(RoundedCornerShape(18.dp)).background(Tone.Paper).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
    ) {
        Glyph(icon, if (enabled) Tone.Green else Tone.SwitchOff, size = 24.dp)
        Text(label, style = Type.Mid14, color = if (enabled) Tone.Ink else Tone.Quiet, textAlign = TextAlign.Center)
    }
}

/** One of four, two by two: an icon with its name under it. */
@Composable
fun TopicTile(icon: LineIcon, label: String, onClick: () -> Unit, modifier: Modifier = Modifier, on: Boolean = false, done: Boolean = false, enabled: Boolean = true) {
    val background = if (on) Tone.Green else if (done) Tone.Mint else Tone.Paper
    Column(
        modifier.heightIn(min = 104.dp).clip(RoundedCornerShape(18.dp)).background(background).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Glyph(icon, if (on) Tone.White else Tone.Green, size = 24.dp)
            if (done) Glyph(LineIcons.Check, Tone.Green, size = 20.dp, weight = 3f, label = "Done")
        }
        Text(label, style = Type.Mid15, color = if (on) Tone.White else Tone.Ink)
    }
}

/** A paper panel with a plus: add the next one. */
@Composable
fun AddPanel(text: String, onClick: () -> Unit, height: Dp = 132.dp) {
    Column(
        Modifier.fillMaxWidth().heightIn(min = height).clip(RoundedCornerShape(22.dp)).background(Tone.Paper).clickable(role = Role.Button, onClick = onClick).padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically),
    ) {
        Glyph(LineIcons.Plus, Tone.Green, size = 28.dp)
        Text(text, style = Type.Bold16, textAlign = TextAlign.Center)
    }
}

// ---- Typing ----

@Composable
fun Field(
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String = "",
    hint: String? = null,
    error: String? = null,
    background: Color = Tone.Paper,
    labelColor: Color = Tone.Quiet,
    lines: Int = 1,
    enabled: Boolean = true,
    keyboard: KeyboardOptions = KeyboardOptions.Default,
    actions: KeyboardActions = KeyboardActions.Default,
    transform: VisualTransformation = VisualTransformation.None,
    style: TextStyle = Type.Mid16,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    var focused by remember { mutableStateOf(false) }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (label != null) Text(label, style = Type.Mid14, color = labelColor)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            enabled = enabled,
            singleLine = lines == 1,
            minLines = lines,
            keyboardOptions = keyboard,
            keyboardActions = actions,
            visualTransformation = transform,
            cursorBrush = SolidColor(Tone.Green),
            textStyle = style,
            modifier = Modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused }.semantics { if (label != null) contentDescription = label },
            decorationBox = { inner ->
                Row(
                    Modifier
                        .heightIn(min = 56.dp)
                        .background(background, RoundedCornerShape(16.dp))
                        .border(2.dp, if (error != null) Tone.Danger else if (focused) (if (background == Tone.White) Tone.Yellow else Tone.Green) else Color.Transparent, RoundedCornerShape(16.dp))
                        .padding(horizontal = 18.dp, vertical = 14.dp),
                    verticalAlignment = if (lines == 1) Alignment.CenterVertically else Alignment.Top,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    leading?.invoke()
                    Box(Modifier.weight(1f)) {
                        if (value.isEmpty()) Text(placeholder, style = style, color = style.color.takeOrElse { Tone.Ink }.copy(alpha = 0.6f), maxLines = if (lines == 1) 1 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)
                        inner()
                    }
                    trailing?.invoke()
                }
            },
        )
        if (error != null) Text(error, style = Type.Text13, color = if (background == Tone.White && labelColor != Tone.Quiet) Tone.Yellow else Tone.Danger) else if (hint != null) Text(hint, style = Type.Text13)
    }
}

// ---- Waiting, and when it doesn't work ----

@Composable
fun Waiting(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().heightIn(min = 240.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(Modifier.size(34.dp).semantics { contentDescription = "Loading" }, color = Tone.Green, trackColor = Tone.Line, strokeWidth = 4.dp)
    }
}

@Composable
fun Failed(message: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    Panel(modifier, gap = 14.dp) {
        Text(message, style = Type.Mid16)
        BigButton("Try again", onRetry, look = ButtonLook.WHITE, height = 48.dp)
    }
}

/** The mark and a few words where there is nothing to list. */
@Composable
fun NothingHere(title: String, body: String, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(vertical = 48.dp, horizontal = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        PercentMark(72.dp, Tone.Line, Tone.Line)
        Spacer(Modifier.height(18.dp))
        Text(title, style = Type.Bold18, textAlign = TextAlign.Center)
        Spacer(Modifier.height(10.dp))
        Text(body, style = Type.Text15, textAlign = TextAlign.Center)
    }
}

/** Shows [content] once there is something to show, and the wait or the problem until then. */
@Composable
fun <T : Any> ColumnScope.Loaded(load: uk.co.truoffers.business.ui.Load<T>, onRetry: () -> Unit, content: @Composable ColumnScope.(T) -> Unit) {
    val value = load.value
    when {
        value != null -> content(value)
        load.error != null -> Failed(load.error, onRetry)
        else -> Waiting()
    }
}

/** Six boxes for a code. One field underneath takes the typing, so pasting and the keyboard's own suggestions work. */
@Composable
fun CodeField(code: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, length: Int = 6, enabled: Boolean = true) {
    BasicTextField(
        value = code,
        onValueChange = { typed -> onChange(typed.filter { it.isDigit() }.take(length)) },
        enabled = enabled,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.NumberPassword),
        modifier = modifier.fillMaxWidth().semantics { contentDescription = "$length-digit code" },
        decorationBox = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (i in 0 until length) {
                    Box(
                        Modifier.weight(1f).height(68.dp).background(Tone.Paper, RoundedCornerShape(16.dp)).border(2.dp, if (i == code.length) Tone.Green else Color.Transparent, RoundedCornerShape(16.dp)),
                        contentAlignment = Alignment.Center,
                    ) { Text(code.getOrNull(i)?.toString().orEmpty(), style = Type.H28) }
                }
            }
        },
    )
}
