package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import uk.co.truoffers.business.core.BADGE_MAX
import uk.co.truoffers.business.core.ClaimedBy
import uk.co.truoffers.business.core.DAYS
import uk.co.truoffers.business.core.DealType
import uk.co.truoffers.business.core.FREEBIES
import uk.co.truoffers.business.core.MealItem
import uk.co.truoffers.business.core.OfferDraft
import uk.co.truoffers.business.core.WHOLE_ORDER
import uk.co.truoffers.business.core.nearDate
import uk.co.truoffers.business.core.parseDay
import uk.co.truoffers.business.core.plainNumber
import uk.co.truoffers.business.core.pounds
import uk.co.truoffers.business.core.siteName
import uk.co.truoffers.business.core.ukToday
import uk.co.truoffers.business.data.remote.ApiClient
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.ui.components.AmountSheet
import uk.co.truoffers.business.ui.components.Badge
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.Chip
import uk.co.truoffers.business.ui.components.Choice
import uk.co.truoffers.business.ui.components.ChoiceSheet
import uk.co.truoffers.business.ui.components.DaySheet
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcon
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.Segments
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.StepButton
import uk.co.truoffers.business.ui.components.SwitchRow
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.TextSheet
import uk.co.truoffers.business.ui.components.TimeSheet
import uk.co.truoffers.business.ui.rememberPhotoPicker
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type
import java.time.LocalTime

/** The steps of posting an offer. PostScreen has the page around them: back, how far along, and the button. */
@Composable
internal fun TypeStep(draft: OfferDraft, model: PostModel) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        for (pair in DealType.entries.chunked(2)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                for (type in pair) {
                    val on = type == draft.type
                    val color = if (on) Tone.White else Tone.Ink
                    Column(
                        Modifier
                            .weight(1f)
                            .heightIn(min = 173.dp)
                            .clip(RoundedCornerShape(28.dp))
                            .background(if (on) Tone.Green else Tone.Paper)
                            .selectable(selected = on, role = Role.RadioButton) {
                                // Words written for the last kind of deal wouldn't fit this one
                                if (!on) model.change { it.copy(type = type, title = null, badge = null) }
                            }
                            .padding(20.dp),
                        verticalArrangement = Arrangement.SpaceBetween,
                    ) {
                        BigText(type.sign, style = Type.Giant.copy(fontSize = 52.sp), color = color)
                        Text(type.label, style = Type.Bold17, color = color, modifier = Modifier.padding(top = 40.dp))
                    }
                }
            }
        }
    }
}

// ---- The deal itself ----

private enum class DealSheet { AMOUNT, OFF_WHAT, MIN_ORDER, MAX_OFF, BUY, GET, WHICH_FREE, PRICE, HOW_MANY, MEAL_PRICE, USUAL_PRICE, FEEDS }

@Composable
internal fun DealStep(draft: OfferDraft, model: PostModel) {
    var sheet by rememberSaveable { mutableStateOf<DealSheet?>(null) }
    val minOrder: @Composable (String, Boolean) -> Unit = { label, last ->
        SettingRow(label, value = if (draft.minOrder > 0) pounds(draft.minOrder) else if (draft.type == DealType.FREEBIE) "Anything" else "None", divider = !last, onClick = { sheet = DealSheet.MIN_ORDER })
    }
    when (draft.type) {
        DealType.PERCENT -> {
            AmountPanel("${plainNumber(draft.percent)}%", { sheet = DealSheet.AMOUNT }, canTakeOff = draft.percent > 5, onLess = { model.change { it.copy(percent = (it.percent - 5).coerceAtLeast(5.0)) } }, onMore = { model.change { it.copy(percent = (it.percent + 5).coerceAtMost(100.0)) } })
            Column {
                SettingRow("Off what", value = draft.item.ifBlank { WHOLE_ORDER }, onClick = { sheet = DealSheet.OFF_WHAT })
                minOrder("Minimum order", false)
                SettingRow("Most it can take off", value = draft.maxDiscount?.let(::pounds) ?: "No limit", divider = false, onClick = { sheet = DealSheet.MAX_OFF })
            }
            Text("Our team checks anything above 70%.", style = Type.Text14)
        }
        DealType.POUNDS -> {
            AmountPanel(pounds(draft.pounds), { sheet = DealSheet.AMOUNT }, canTakeOff = draft.pounds > 1, onLess = { model.change { it.copy(pounds = (it.pounds - 1).coerceAtLeast(1.0)) } }, onMore = { model.change { it.copy(pounds = (it.pounds + 1).coerceAtMost(500.0)) } })
            Column {
                SettingRow("Off what", value = draft.item.ifBlank { WHOLE_ORDER }, onClick = { sheet = DealSheet.OFF_WHAT })
                minOrder("Minimum order", true)
            }
        }
        DealType.TWO_FOR_ONE -> {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                CountCard("Buy", draft.buy, "They pay", Tone.Green, Tone.White, Modifier.weight(1f)) { sheet = DealSheet.BUY }
                CountCard("Get", draft.get, if (draft.get == 1) "It’s free" else "They’re free", Tone.Yellow, Tone.Ink, Modifier.weight(1f)) { sheet = DealSheet.GET }
            }
            Field(draft.item, { typed -> model.change { it.copy(item = typed.take(60)) } }, label = "Which items", placeholder = "Any curry", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done))
            Column {
                SettingRow("Which one is free", value = if (draft.cheaperOneFree) "The cheaper one" else "The same again", onClick = { sheet = DealSheet.WHICH_FREE })
                SettingRow("Price for one", value = draft.price?.let(::pounds) ?: "Add", onClick = { sheet = DealSheet.PRICE })
                minOrder("Minimum order", true)
            }
        }
        DealType.FREEBIE -> {
            Column(Modifier.fillMaxWidth().background(Tone.Yellow, RoundedCornerShape(28.dp)).padding(horizontal = 22.dp, vertical = 24.dp)) {
                Text("FREE", style = Type.Bold17)
                BareField(draft.item, { typed -> model.change { it.copy(item = typed.take(60)) } }, "What’s free", "Naan bread", Type.H40)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (pick in FREEBIES) Chip(pick, on = draft.item.equals(pick, ignoreCase = true), onClick = { model.change { it.copy(item = pick) } })
            }
            Column {
                minOrder("When they spend", false)
                SettingRow("How many each", value = if (draft.perOrder > 0) "${draft.perOrder} per order" else "No limit", divider = false, onClick = { sheet = DealSheet.HOW_MANY })
            }
        }
        DealType.MEAL -> MealItems(draft, model) {
            sheet = it
        }
        DealType.OTHER -> {
            Column(Modifier.fillMaxWidth().heightIn(min = 200.dp).background(Tone.Mint, RoundedCornerShape(28.dp)).padding(22.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("In your own words", style = Type.Bold15, color = Tone.Green)
                BareField(draft.ownWords, { typed -> model.change { it.copy(ownWords = typed.take(120)) } }, "The deal in your own words", "Free delivery all weekend", Type.H36, lines = 3)
            }
            Field(
                draft.badge.orEmpty(),
                { typed -> model.change { it.copy(badge = typed.take(BADGE_MAX).ifEmpty { null }) } },
                label = "Big words on the coupon",
                placeholder = draft.autoBadge,
                hint = "Up to $BADGE_MAX characters",
                keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
            )
            Column {
                SettingRow("Price", value = draft.price?.let(::pounds) ?: "None", onClick = { sheet = DealSheet.PRICE })
                minOrder("Minimum order", true)
            }
        }
    }
    DealSheets(sheet, draft, model) { sheet = null }
}

@Composable
private fun DealSheets(sheet: DealSheet?, draft: OfferDraft, model: PostModel, close: () -> Unit) {
    val spends = listOf(10, 15, 20, 25, 30)
    when (sheet) {
        null -> Unit
        DealSheet.AMOUNT -> if (draft.type == DealType.PERCENT) {
            AmountSheet("How much off?", draft.percent, { v -> if (v != null) model.change { it.copy(percent = v) } }, close, picks = listOf(10, 15, 20, 25, 50), max = 100.0, unit = "%")
        } else {
            AmountSheet("How much off?", draft.pounds, { v -> if (v != null) model.change { it.copy(pounds = v) } }, close, picks = listOf(2, 3, 5, 10), max = 500.0)
        }
        DealSheet.OFF_WHAT -> TextSheet("Off what?", draft.item, { v -> model.change { it.copy(item = v) } }, close, subtitle = "Leave it empty for the whole order.", placeholder = WHOLE_ORDER, max = 60, clearLabel = WHOLE_ORDER)
        DealSheet.MIN_ORDER -> AmountSheet(if (draft.type == DealType.FREEBIE) "When they spend" else "Minimum order", draft.minOrder, { v -> model.change { it.copy(minOrder = v ?: 0.0) } }, close, picks = spends, noneLabel = "No minimum", max = 1000.0)
        DealSheet.MAX_OFF -> AmountSheet("Most it can take off", draft.maxDiscount, { v -> model.change { it.copy(maxDiscount = v) } }, close, subtitle = "So a big order doesn’t cost you too much.", picks = spends, noneLabel = "No limit", max = 1000.0)
        DealSheet.BUY -> ChoiceSheet("How many do they buy?", (1..4).map { Choice(it, "$it") }, draft.buy, { v -> model.change { it.copy(buy = v) } }, close)
        DealSheet.GET -> ChoiceSheet("How many are free?", (1..3).map { Choice(it, "$it") }, draft.get, { v -> model.change { it.copy(get = v) } }, close)
        DealSheet.WHICH_FREE -> ChoiceSheet("Which one is free?", listOf(Choice(true, "The cheaper one"), Choice(false, "The same again", "Both must be the same")), draft.cheaperOneFree, { v -> model.change { it.copy(cheaperOneFree = v) } }, close)
        DealSheet.PRICE -> AmountSheet(if (draft.type == DealType.TWO_FOR_ONE) "Price for one" else "What does it cost?", draft.price, { v -> model.change { it.copy(price = v) } }, close, noneLabel = "No price", max = 1000.0)
        DealSheet.HOW_MANY -> ChoiceSheet("How many each?", listOf(1, 2, 3, 4).map { Choice(it, "$it per order") } + Choice(0, "No limit"), draft.perOrder, { v -> model.change { it.copy(perOrder = v) } }, close)
        DealSheet.MEAL_PRICE -> AmountSheet("All for", draft.price, { v -> model.change { it.copy(price = v) } }, close, max = 1000.0)
        DealSheet.USUAL_PRICE -> AmountSheet("Usual price", draft.usualPrice, { v -> model.change { it.copy(usualPrice = v) } }, close, subtitle = "What it costs bought one by one. Only add it if it’s really the price you charge.", noneLabel = "Leave it out", max = 1000.0)
        DealSheet.FEEDS -> ChoiceSheet("How many does it feed?", (1..8).map { Choice<Int?>(it, if (it == 1) "1 person" else "$it people") } + Choice<Int?>(null, "Leave it out"), draft.feeds, { v -> model.change { it.copy(feeds = v) } }, close)
    }
}

@Composable
private fun AmountPanel(text: String, onTap: () -> Unit, canTakeOff: Boolean, onLess: () -> Unit, onMore: () -> Unit) {
    Column(Modifier.fillMaxWidth().background(Tone.Mint, RoundedCornerShape(28.dp)).padding(start = 20.dp, end = 20.dp, top = 34.dp, bottom = 26.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(24.dp)) {
        Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).clickable(role = Role.Button, onClickLabel = "Type it", onClick = onTap), contentAlignment = Alignment.Center) {
            BigNumber(text, 124, color = Tone.Green, align = TextAlign.Center)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            StepButton(LineIcons.Minus, "Less", onLess, enabled = canTakeOff)
            StepButton(LineIcons.Plus, "More", onMore)
        }
    }
}

@Composable
private fun CountCard(label: String, count: Int, hint: String, background: Color, color: Color, modifier: Modifier, onClick: () -> Unit) {
    Column(modifier.heightIn(min = 190.dp).clip(RoundedCornerShape(28.dp)).background(background).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 22.dp, vertical = 20.dp), verticalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = Type.Bold17, color = color)
        BigText("$count", style = Type.Giant.copy(fontSize = 92.sp), color = color, modifier = Modifier.offset(x = (-4).dp))
        Text(hint, style = Type.Mid15, color = color)
    }
}

@Composable
private fun MealItems(draft: OfferDraft, model: PostModel, open: (DealSheet) -> Unit) {
    // Which item is being written: -1 for none, past the end for a new one
    var editing by rememberSaveable { mutableIntStateOf(-1) }
    Column {
        draft.meal.forEachIndexed { i, item ->
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.Button, onClickLabel = "Change") { editing = i }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(Modifier.size(36.dp).background(Tone.Mint, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) { Text("${item.quantity}", style = Type.Bold16, color = Tone.Green) }
                Text(item.name, style = Type.Mid16, modifier = Modifier.weight(1f))
                Box(Modifier.offset(x = 12.dp).size(44.dp).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button) { model.change { it.copy(meal = it.meal.filterIndexed { n, _ -> n != i }) } }, contentAlignment = Alignment.Center) { Glyph(LineIcons.Close, Tone.Quiet, size = 20.dp, label = "Take out ${item.name}") }
            }
            Divider()
        }
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.Button) { editing = draft.meal.size }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.size(36.dp), contentAlignment = Alignment.Center) { Glyph(LineIcons.Plus, Tone.Green, size = 24.dp, weight = 2.4f) }
            Text("Add an item", style = Type.Bold16, color = Tone.Green)
        }
    }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(28.dp)).background(Tone.Green).clickable(role = Role.Button) { open(DealSheet.MEAL_PRICE) }.padding(22.dp)) {
        Text("All for", style = Type.Bold17, color = Tone.White)
        BigNumber(draft.price?.let(::pounds) ?: "£–", 68, Modifier.padding(top = 4.dp))
    }
    Column {
        SettingRow("Usual price", value = draft.usualPrice?.let(::pounds) ?: "Add", onClick = { open(DealSheet.USUAL_PRICE) })
        SettingRow("Feeds", value = draft.feeds?.let { if (it == 1) "1 person" else "$it people" } ?: "Add", divider = false, onClick = { open(DealSheet.FEEDS) })
    }
    if (editing >= 0) MealItemSheet(draft.meal.getOrNull(editing), onSave = { saved ->
        model.change { d -> d.copy(meal = if (editing < d.meal.size) d.meal.mapIndexed { n, old -> if (n == editing) saved else old } else d.meal + saved) }
    }, onClose = { editing = -1 })
}

@Composable
private fun MealItemSheet(item: MealItem?, onSave: (MealItem) -> Unit, onClose: () -> Unit) {
    var name by rememberSaveable { mutableStateOf(item?.name.orEmpty()) }
    var quantity by rememberSaveable { mutableIntStateOf(item?.quantity ?: 1) }
    Sheet(if (item == null) "Add an item" else "Change it", onClose) {
        Field(name, { name = it.take(60) }, placeholder = "Curries", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done))
        Row(Modifier.fillMaxWidth().background(Tone.Mint, RoundedCornerShape(22.dp)).padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            StepButton(LineIcons.Minus, "One less", { quantity-- }, size = 56.dp, enabled = quantity > 1)
            BigText("$quantity", style = Type.H40, color = Tone.Green, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
            StepButton(LineIcons.Plus, "One more", { quantity++ }, size = 56.dp, enabled = quantity < 20)
        }
        BigButton(if (item == null) "Add" else "Save", { onSave(MealItem(quantity, name.trim())); onClose() }, enabled = name.isNotBlank())
    }
}

/** Typing straight onto a coloured card, with no box around it. */
@Composable
private fun BareField(value: String, onChange: (String) -> Unit, label: String, placeholder: String, style: TextStyle, lines: Int = 2) {
    BasicTextField(
        value = value,
        onValueChange = { onChange(it.replace("\n", "")) },
        textStyle = style,
        cursorBrush = SolidColor(style.color),
        minLines = if (lines > 2) lines else 1,
        maxLines = 6,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
        decorationBox = { inner ->
            Box {
                if (value.isEmpty()) Text(placeholder, style = style, color = Tone.Ink.copy(alpha = 0.45f))
                inner()
            }
        },
    )
}

// ---- Its words ----

@Composable
internal fun DetailsStep(draft: OfferDraft, busy: String?, model: PostModel) {
    val context = LocalContext.current
    var writingTerms by rememberSaveable { mutableStateOf(false) }
    var writingBadge by rememberSaveable { mutableStateOf(false) }
    val pickPhoto = rememberPhotoPicker { model.addPhoto(context, it) }
    Field(
        draft.shownTitle,
        // Typing the app's own words again hands the title back to it
        { typed -> model.change { d -> d.copy(title = typed.take(120).takeIf { it != d.autoTitle }) } },
        label = "Title",
        placeholder = "20% off orders over £15",
        keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
    )
    Field(
        draft.shownDescription,
        { typed -> model.change { d -> d.copy(description = typed.take(600).takeIf { it != d.autoDescription }) } },
        label = "Sell it in a sentence",
        placeholder = "Optional",
        lines = 2,
        keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
    )
    PhotoPanel(draft.imageUrl, busy == "photo", pickPhoto) { model.change { it.copy(imageUrl = null) } }
    Segments(
        listOf((true to true) to "Both", (true to false) to "Collection", (false to true) to "Delivery"),
        draft.collection to draft.delivery,
        { (collection, delivery) -> model.change { it.copy(collection = collection, delivery = delivery) } },
    )
    Column {
        SwitchRow("New customers only", draft.newCustomersOnly, { on -> model.change { it.copy(newCustomersOnly = on) } })
        SettingRow("Terms", value = draft.shownTerms.ifBlank { "Add" }, onClick = { writingTerms = true })
        SettingRow("Badge text", value = draft.shownBadge, divider = false, onClick = { writingBadge = true })
    }
    if (writingTerms) TextSheet("Terms", draft.shownTerms, { v -> model.change { d -> d.copy(terms = v.takeIf { it != d.autoTerms }) } }, { writingTerms = false }, subtitle = "Anything customers should know first.", placeholder = "Not with other offers", max = 600, lines = 4)
    if (writingBadge) TextSheet("Badge text", draft.badge.orEmpty(), { v -> model.change { it.copy(badge = v.ifBlank { null }) } }, { writingBadge = false }, subtitle = "The big words on the coupon.", placeholder = draft.autoBadge, max = BADGE_MAX, clearLabel = "Use “${draft.autoBadge}”")
}

@Composable
internal fun PhotoPanel(url: String?, busy: Boolean, onPick: () -> Unit, label: String = "Add a photo", onRemove: () -> Unit) {
    if (url != null && !busy) {
        Column {
            AsyncImage(ApiClient.imageUrl(url, 960), "Your photo", Modifier.fillMaxWidth().aspectRatio(16f / 9).clip(RoundedCornerShape(18.dp)).background(Tone.Mint), contentScale = ContentScale.Crop)
            Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                TextLink("Change photo", onPick)
                TextLink("Remove", onRemove, color = Tone.Danger)
            }
        }
        return
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 72.dp).clip(RoundedCornerShape(18.dp)).background(Tone.Mint).clickable(enabled = !busy, role = Role.Button, onClick = onPick),
        horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Glyph(LineIcons.Camera, Tone.Green, size = 26.dp)
        Text(if (busy) "Adding it…" else label, style = Type.Bold16, color = Tone.Green)
    }
}

// ---- How customers claim it ----

@Composable
internal fun ClaimStep(draft: OfferDraft, manage: ManageDto, model: PostModel) {
    val shop = manage.business
    // An offer that has a code already keeps it on any plan
    val codes = manage.plan.flags.couponCodes || (draft.offerId != null && draft.claimedBy == ClaimedBy.CODE)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ClaimOption(ClaimedBy.ORDER_ONLINE, LineIcons.Link, draft, model, hint = siteName(draft.orderLink.ifBlank { shop.orderUrl })?.let { "Opens $it" })
        ClaimOption(ClaimedBy.PHONE, LineIcons.Phone, draft, model)
        ClaimOption(ClaimedBy.IN_STORE, LineIcons.Shop, draft, model)
        ClaimOption(ClaimedBy.CODE, LineIcons.Ticket, draft, model, locked = !codes)
    }
    when (draft.claimedBy) {
        ClaimedBy.ORDER_ONLINE -> if (shop.orderUrl.isNullOrBlank() || draft.orderLink.isNotBlank()) {
            Field(
                draft.orderLink,
                { typed -> model.change { it.copy(orderLink = typed.trim().take(500)) } },
                label = if (shop.orderUrl.isNullOrBlank()) "Link to your ordering page" else "Ordering page for this offer",
                placeholder = "yourtakeaway.co.uk/order",
                keyboard = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done),
            )
        } else {
            var typing by rememberSaveable { mutableStateOf(false) }
            TextLink("Use another page for this offer", { typing = true })
            if (typing) TextSheet("Ordering page for this offer", "", { v -> model.change { it.copy(orderLink = v) } }, { typing = false }, placeholder = "yourtakeaway.co.uk/deal", max = 500, keyboard = KeyboardType.Uri, capitals = KeyboardCapitalization.None, check = { if (!it.contains('.')) "Type the page’s address" else null })
        }
        ClaimedBy.CODE -> Text("Use a code that already works on your website or over the phone.", style = Type.Text14)
        else -> Unit
    }
}

@Composable
private fun ClaimOption(option: ClaimedBy, icon: LineIcon, draft: OfferDraft, model: PostModel, hint: String? = null, locked: Boolean = false) {
    val on = draft.claimedBy == option
    val color = if (on) Tone.White else Tone.Ink
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(if (on) Tone.Green else Tone.Paper)
            .selectable(selected = on, role = Role.RadioButton) {
                if (locked) model.askForPlan("Coupon codes come with the Standard plan and up.") else model.change { it.copy(claimedBy = option) }
            }
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Glyph(icon, if (on) Tone.White else Tone.Green, size = 28.dp)
            Column(Modifier.weight(1f)) {
                Text(option.label, style = Type.Bold17, color = color)
                Text(hint ?: option.hint, style = Type.Text14, color = if (on) Tone.OnGreenQuiet else Tone.Quiet)
            }
            if (locked) Badge("Standard") else if (on) Glyph(LineIcons.Check, Tone.White, size = 24.dp, weight = 3f)
        }
        if (on && option == ClaimedBy.CODE) {
            val style = Type.H32.copy(textAlign = TextAlign.Center, letterSpacing = 0.04.em)
            BasicTextField(
                value = draft.code,
                onValueChange = { typed -> model.change { it.copy(code = typed.uppercase().filterNot(Char::isWhitespace).take(20)) } },
                singleLine = true,
                textStyle = style,
                cursorBrush = SolidColor(Tone.Ink),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Coupon code" },
                decorationBox = { inner ->
                    Box(Modifier.fillMaxWidth().heightIn(min = 76.dp).background(Tone.Yellow, RoundedCornerShape(16.dp)).dashedEdge(), contentAlignment = Alignment.Center) {
                        if (draft.code.isEmpty()) Text("YOUR CODE", style = style, color = Tone.Ink.copy(alpha = 0.45f))
                        inner()
                    }
                },
            )
        }
    }
}

private fun Modifier.dashedEdge() = drawBehind {
    val line = 2.dp.toPx()
    drawRoundRect(Tone.Ink, Offset(line / 2, line / 2), Size(size.width - line, size.height - line), CornerRadius(15.dp.toPx()), Stroke(line, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx()))))
}

// ---- When ----

private val LETTERS = listOf("M", "T", "W", "T", "F", "S", "S")
private val LONG_DAYS = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

private enum class WhenSheet { FROM, UNTIL, LAST_DAY, FIRST_DAY, CAP }

@Composable
internal fun WhenStep(draft: OfferDraft, manage: ManageDto, model: PostModel) {
    var sheet by rememberSaveable { mutableStateOf<WhenSheet?>(null) }
    val close = { sheet = null }
    val today = ukToday()
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        DAYS.forEachIndexed { i, day ->
            val on = day in draft.days
            Box(
                Modifier.weight(1f).heightIn(min = 46.dp).clip(RoundedCornerShape(23.dp)).background(if (on) Tone.Green else Tone.Paper)
                    .toggleable(value = on, role = Role.Checkbox) { add -> model.change { it.copy(days = if (add) it.days + day else it.days - day) } }
                    .semantics { contentDescription = LONG_DAYS[i] },
                contentAlignment = Alignment.Center,
            ) { Text(LETTERS[i], style = Type.Bold16, color = if (on) Tone.White else Tone.Ink) }
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        TimeCard("From", draft.from, Modifier.weight(1f)) { sheet = WhenSheet.FROM }
        TimeCard("Until", draft.until, Modifier.weight(1f)) { sheet = WhenSheet.UNTIL }
    }
    Column {
        SwitchRow("Keep it running", draft.keepRunning, { on ->
            model.change { it.copy(keepRunning = on) }
            if (!on && draft.endsOn == null) sheet = WhenSheet.LAST_DAY
        }, detail = if (draft.keepRunning) "No end date" else "Or pick the last day below")
        if (!draft.keepRunning) SettingRow("Last day", value = parseDay(draft.endsOn)?.let { nearDate(it, today) } ?: "Pick one", onClick = { sheet = WhenSheet.LAST_DAY })
        if (manage.plan.flags.scheduledOffers || draft.startsOn != null) {
            SettingRow("Start later", value = parseDay(draft.startsOn)?.let { nearDate(it, today) } ?: "Straight away", onClick = { sheet = WhenSheet.FIRST_DAY })
        } else {
            SettingRow("Start later", tag = "Standard", onClick = { model.askForPlan("Starting an offer on a later day comes with the Standard plan and up.") })
        }
        SettingRow("Limit how many", value = if (draft.cap > 0) "${draft.cap}" else "No cap", divider = false, onClick = { sheet = WhenSheet.CAP })
    }
    if (draft.startsOn != null) TextLink("Start straight away instead", { model.change { it.copy(startsOn = null) } })
    when (sheet) {
        null -> Unit
        WhenSheet.FROM -> TimeSheet("From", draft.from, { v -> model.change { it.copy(from = v, until = it.until ?: "22:00") } }, close, clearLabel = "All day", onClear = { model.change { it.copy(from = null, until = null) } })
        WhenSheet.UNTIL -> TimeSheet("Until", draft.until, { v -> model.change { it.copy(until = v, from = it.from ?: "17:00") } }, close, clearLabel = "All day", onClear = { model.change { it.copy(from = null, until = null) } }, startAt = LocalTime.of(22, 0))
        WhenSheet.LAST_DAY -> DaySheet(parseDay(draft.endsOn), { day -> model.change { it.copy(endsOn = "$day", endsAt = null, keepRunning = false) } }, close, from = parseDay(draft.startsOn) ?: today)
        WhenSheet.FIRST_DAY -> DaySheet(parseDay(draft.startsOn), { day -> model.change { it.copy(startsOn = if (day == today) null else "$day") } }, close, from = today)
        WhenSheet.CAP -> AmountSheet("How many can claim it?", draft.cap.toDouble(), { v -> model.change { it.copy(cap = v?.toInt() ?: 0) } }, close, subtitle = "It stops once this many have.", picks = listOf(25, 50, 100, 200), noneLabel = "No cap", max = 100_000.0, unit = "claims")
    }
}

@Composable
private fun TimeCard(label: String, time: String?, modifier: Modifier, onClick: () -> Unit) {
    Panel(modifier, gap = 0.dp, padding = PaddingValues(horizontal = 20.dp, vertical = 16.dp), onClick = onClick) {
        Text(label, style = Type.Mid14, color = Tone.Quiet)
        Text(time ?: if (label == "From") "Open" else "Close", style = Type.H32.copy(lineHeight = 1.3.em))
    }
}
