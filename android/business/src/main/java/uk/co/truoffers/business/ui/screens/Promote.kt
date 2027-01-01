package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.nearDate
import uk.co.truoffers.business.core.parseDay
import uk.co.truoffers.business.core.plainNumber
import uk.co.truoffers.business.core.pounds
import uk.co.truoffers.business.core.price
import uk.co.truoffers.business.core.shortDate
import uk.co.truoffers.business.core.ukToday
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.AvailabilityDto
import uk.co.truoffers.business.data.remote.BookingDto
import uk.co.truoffers.business.data.remote.BusinessDto
import uk.co.truoffers.business.data.remote.OfferDto
import uk.co.truoffers.business.data.remote.PromotionProductDto
import uk.co.truoffers.business.data.remote.PromotionsDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.data.remote.text
import uk.co.truoffers.business.ui.BookRoute
import uk.co.truoffers.business.ui.Load
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.PostRoute
import uk.co.truoffers.business.ui.ShopRoute
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.Choice
import uk.co.truoffers.business.ui.components.ChoiceSheet
import uk.co.truoffers.business.ui.components.DaySheet
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.SwitchRow
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.TextSheet
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type
import java.time.LocalDate

/** What can be promoted, and where. */
data class Promotions(val info: PromotionsDto, val offers: List<OfferDto>)

open class PromotionsModel(protected val app: AppContainer, protected val id: String) : LoadModel<Promotions>({
    coroutineScope {
        val info = async { app.api.promotions(id) }
        val offers = async { app.api.offers(id).offers.filter { it.status == "active" || it.status == "scheduled" } }
        Promotions(info.await(), offers.await())
    }
}) {
    fun cancel(booking: String) = act("cancel") {
        apiCall { app.api.cancelPromotion(booking) }
        reload()
    }
}

@Composable
fun PromoteScreen(nav: Nav, offerId: String?) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    val shop = manage.business
    val model = screenModel("promote ${shop.id}") { PromotionsModel(it, shop.id) }
    model.listen()
    val load = model.current()
    Page("Get seen first.", nav::back, subtitle = "See where your offer shows up.", gap = 16.dp) {
        if (!manage.isOwner) {
            Notice("Only owners can book promotions", body = "Ask an owner of ${shop.name}.", background = Tone.Paper)
            return@Page
        }
        Loaded(load, model::retry) { data ->
            val offer = data.offers.firstOrNull { it.id == offerId } ?: data.offers.maxByOrNull { it.impressions }
            if (!shop.verified) Notice("First, prove it’s your shop", body = "Promotions are for verified takeaways", onClick = { nav.tab(ShopRoute) })
            else if (offer == null) Notice("Post an offer first", body = "You can promote it once it’s live", onClick = { nav.go(PostRoute()) })
            if (data.info.credits.left > 0) Notice("You have a free week", body = "Top of search, free with your plan this month", background = Tone.Mint)
            for (product in data.info.products.filter { it.active }.sortedBy { it.sortOrder }) {
                PlacementCard(product, shop, offer, enabled = shop.verified && offer != null) { nav.go(BookRoute(product.key, offer?.id)) }
            }
            Text("Customers see a “Promoted” label on your offer.", style = Type.Text13, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp))
            val mine = data.info.items.filter { it.status != "cancelled" && it.status != "rejected" }.take(10)
            if (mine.isNotEmpty()) {
                Text("Your promotions", style = Type.Bold18, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
                Column {
                    mine.forEachIndexed { i, booking -> BookingRow(booking, data, last = i == mine.lastIndex, onCancel = { model.cancel(booking.id) }) }
                }
            }
        }
    }
}

@Composable
private fun BookingRow(booking: BookingDto, data: Promotions, last: Boolean, onCancel: () -> Unit) {
    val name = data.info.products.firstOrNull { it.key == booking.productKey }?.name ?: "Promotion"
    val title = (booking.offerId as? JsonObject)?.text("title") ?: data.offers.firstOrNull { it.id == (booking.offerId as? JsonPrimitive)?.content }?.title
    val state = when (booking.status) {
        "active" -> "On until ${shortDate(booking.endsAt)}"
        "scheduled" -> "Starts ${shortDate(booking.startsAt)}"
        "pending_payment" -> "Not paid yet"
        "pending_approval" -> "Being checked"
        else -> "Ended ${shortDate(booking.endsAt)}"
    }
    SettingRow(name, detail = title, value = state, divider = !last && booking.status != "pending_payment")
    if (booking.status == "pending_payment") {
        TextLink("Cancel it", onCancel, color = Tone.Danger, style = Type.Mid14)
        if (!last) Divider()
    }
}

private class Look(val background: Color, val color: Color, val quiet: Color)

private val GREEN = Look(Tone.Green, Tone.White, Tone.OnGreenQuiet)
private val MINT = Look(Tone.Mint, Tone.Ink, Tone.Quiet)
private val YELLOW = Look(Tone.Yellow, Tone.Ink, Tone.Ink)
private val PAPER = Look(Tone.Paper, Tone.Ink, Tone.Quiet)

/** What the placement is, what it costs, and a little phone showing where the offer goes. */
@Composable
private fun PlacementCard(product: PromotionProductDto, shop: BusinessDto, offer: OfferDto?, enabled: Boolean, onClick: () -> Unit) {
    val cuisine = shop.cuisines.firstOrNull()?.name
    val (look, title, words) = when (product.key) {
        "top_of_search" -> Triple(GREEN, "Top of search", "First ${product.slots} results when people search your postcode")
        "category_feature" -> Triple(MINT, "Top of ${cuisine ?: "your cuisine"}", "First ${product.slots} when people pick your cuisine in ${shop.town ?: "your town"}")
        "flash_deal" -> Triple(YELLOW, "Flash deal", "First in the flash deals row, for people near you")
        else -> Triple(PAPER, product.name, product.description.orEmpty())
    }
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).clip(RoundedCornerShape(24.dp)).background(look.background).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(start = 20.dp, end = 18.dp, top = 20.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f).fillMaxHeight().padding(bottom = 20.dp)) {
            Text(title, style = Type.Bold22.copy(letterSpacing = (-0.44).sp), color = look.color)
            Text(words, style = Type.Mid14, color = look.quiet, modifier = Modifier.padding(top = 6.dp))
            Spacer(Modifier.weight(1f).padding(top = 14.dp))
            val first = product.prices.firstOrNull()
            if (first != null) {
                Text(pounds(first.price), style = Type.Bold24, color = look.color)
                val others = product.prices.drop(1).joinToString("") { ",\nor ${pounds(it.price)} a ${it.unit}" }
                Text("a ${first.unit}${if (first.unit == "deal") ", ${first.hours} hours" else ""}$others", style = Type.Mid13, color = look.quiet, modifier = Modifier.padding(top = 2.dp))
            }
        }
        LittlePhone(product.key, shop, offer, cuisine, Modifier.align(Alignment.Bottom))
    }
}

private fun tiny(size: Int, base: TextStyle = Type.Bold12) = base.copy(fontSize = size.sp)

/** A picture, not something to read out: the words next to it say the same. */
@Composable
private fun LittlePhone(placement: String, shop: BusinessDto, offer: OfferDto?, cuisine: String?, modifier: Modifier) {
    val edge = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp)
    // Taller than the space it gets, so that it runs off the bottom of the card
    Column(modifier.width(146.dp).height(196.dp).clip(edge).wrapContentHeight(Alignment.Top, unbounded = true).height(230.dp).background(Tone.White).border(5.dp, Tone.Ink, edge).padding(start = 14.dp, end = 14.dp, top = 17.dp).clipToBounds().clearAndSetSemantics { }, verticalArrangement = Arrangement.spacedBy(7.dp)) {
        when (placement) {
            "category_feature" -> Row(Modifier.wrapContentWidth(Alignment.Start, unbounded = true), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                LittleChip("All", false)
                LittleChip(cuisine ?: "Yours", true)
                LittleChip("Pizza", false)
            }
            "flash_deal" -> Text("Flash deals", style = tiny(12))
            "homepage_spot" -> Text("Featured offers", style = tiny(12))
            else -> Row(Modifier.fillMaxWidth().height(26.dp).background(Tone.Mint, RoundedCornerShape(8.dp)).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Glyph(LineIcons.Search, Tone.Green, size = 12.dp, weight = 2.6f)
                Text(shop.postcodeArea.orEmpty(), style = tiny(11), color = Tone.Green)
            }
        }
        if (placement == "flash_deal") {
            Row(Modifier.wrapContentWidth(Alignment.Start, unbounded = true), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                LittleOffer(shop, offer, "Ends in 47h", Modifier.width(112.dp))
                Box(Modifier.width(60.dp).height(86.dp).background(Tone.Line, RoundedCornerShape(10.dp)))
            }
        } else {
            LittleOffer(shop, offer, "Promoted", Modifier.fillMaxWidth())
        }
        repeat(3) { Box(Modifier.fillMaxWidth().height(38.dp).background(Tone.Line, RoundedCornerShape(9.dp))) }
    }
}

@Composable
private fun LittleChip(text: String, on: Boolean) {
    Box(Modifier.height(22.dp).background(if (on) Tone.Green else Tone.Paper, RoundedCornerShape(7.dp)).padding(horizontal = 9.dp), contentAlignment = Alignment.Center) {
        Text(text, style = tiny(10), color = if (on) Tone.White else Tone.Quiet, maxLines = 1, softWrap = false)
    }
}

@Composable
private fun LittleOffer(shop: BusinessDto, offer: OfferDto?, last: String, modifier: Modifier) {
    Column(modifier.background(Tone.Yellow, RoundedCornerShape(10.dp)).padding(horizontal = 9.dp, vertical = 8.dp)) {
        Text("Your offer", style = tiny(9), color = Tone.White, modifier = Modifier.background(Tone.Ink, RoundedCornerShape(5.dp)).padding(horizontal = 6.dp, vertical = 1.dp))
        Text(offer?.title ?: "20% off your order", style = tiny(12), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
        Text(shop.name, style = tiny(10, Type.Mid12), maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(last, style = tiny(10, Type.Mid12), maxLines = 1)
    }
}

// ---- Booking one ----

/** What they have picked so far. */
data class Booking(val offerId: String, val unit: String, val startsOn: LocalDate, val area: String?, val categoryId: String?, val city: String?)

class BookModel(app: AppContainer, id: String, private val product: String) : PromotionsModel(app, id) {
    private val _slot = MutableStateFlow(Load<AvailabilityDto>())

    /** Whether the slot is free on those days, and the price */
    val slot: StateFlow<Load<AvailabilityDto>> = _slot.asStateFlow()
    private var checking: Job? = null

    fun check(booking: Booking) {
        checking?.cancel()
        checking = viewModelScope.launch {
            _slot.value = try {
                Load(apiCall { app.api.availability(product, booking.startsOn.toString(), booking.unit, 1, booking.area, booking.categoryId, booking.city) })
            } catch (e: ApiException) {
                Load(error = e.message)
            }
        }
    }

    fun book(booking: Booking, useCredit: Boolean, nav: Nav) = act("book") {
        val answer = apiCall {
            app.api.bookPromotion(
                id,
                buildJsonObject {
                    put("offerId", booking.offerId)
                    put("productKey", product)
                    put("startsAt", booking.startsOn.toString())
                    put("unit", booking.unit)
                    put("quantity", 1)
                    put("useCredit", useCredit)
                    booking.area?.let { put("area", it) }
                    booking.categoryId?.let { put("categoryId", it) }
                    booking.city?.let { put("city", it) }
                },
            )
        }
        // Back to the list, which has the booking and says whether it is paid once they return from Stripe
        nav.back()
        if (answer.url != null) nav.web(answer.url) else say("Booked")
    }
}

@Composable
fun BookScreen(nav: Nav, route: BookRoute) {
    val shop = LocalApp.current.shops.current.collectAsStateWithLifecycle().value?.business ?: return
    val model = screenModel("book ${shop.id} ${route.product}") { BookModel(it, shop.id, route.product) }
    val busy = model.listen()
    val load = model.current()
    val slot by model.slot.collectAsStateWithLifecycle()
    val data = load.value
    val product = data?.info?.products?.firstOrNull { it.key == route.product }
    var offerId by rememberSaveable { mutableStateOf(route.offerId) }
    var unit by rememberSaveable { mutableStateOf<String?>(null) }
    var day by rememberSaveable { mutableStateOf(ukToday().toString()) }
    var area by rememberSaveable { mutableStateOf(shop.postcodeArea.orEmpty()) }
    var cuisine by rememberSaveable { mutableStateOf(shop.cuisines.firstOrNull()?.id) }
    var useCredit by rememberSaveable { mutableStateOf(true) }
    var sheet by rememberSaveable { mutableStateOf<String?>(null) }

    val offer = data?.offers?.firstOrNull { it.id == offerId } ?: data?.offers?.firstOrNull()
    // The longer one first in the owner's eye, as in the design
    val chosen = unit ?: product?.prices?.lastOrNull()?.unit
    val startsOn = parseDay(day)?.coerceAtLeast(ukToday()) ?: ukToday()
    val booking = if (product == null || offer == null || chosen == null) null else Booking(
        offer.id, chosen, startsOn,
        area = area.takeIf { product.scope == "area" },
        categoryId = cuisine.takeIf { product.scope == "category_city" },
        city = (data.info.business.town ?: shop.town).takeIf { product.scope == "category_city" },
    )
    LaunchedEffect(booking) { booking?.let(model::check) }
    val credit = product?.key == "top_of_search" && chosen == "week" && data.info.credits.left > 0
    val free = slot.value

    Page(
        when (route.product) {
            "top_of_search" -> "Top of search in $area"
            "category_feature" -> "Top of ${shop.cuisines.firstOrNull { it.id == cuisine }?.name ?: "your cuisine"}"
            else -> product?.name ?: "Promote"
        },
        nav::back,
        bottom = if (booking == null) null else ({
            if (free != null && !(credit && useCredit)) PriceLines(if (chosen == "day") "One day" else if (chosen == "week") "One week" else product?.name.orEmpty(), free)
            BigButton(
                when {
                    free == null -> "Checking the dates…"
                    !free.available -> "Full on those days"
                    credit && useCredit -> "Book my free week"
                    else -> "Pay ${price(free.price.total)}"
                },
                { model.book(booking, credit && useCredit, nav) },
                enabled = free?.available == true,
                busy = busy == "book",
            )
            if (!(credit && useCredit)) Text("You pay on a secure Stripe page, then close it to come back.", style = Type.Text13, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        }),
    ) {
        Loaded(load, model::retry) { all ->
            if (product == null) {
                Notice("That’s not for sale right now", background = Tone.Paper)
                return@Loaded
            }
            if (offer == null) {
                Notice("Post an offer first", body = "You can promote it once it’s live", onClick = { nav.go(PostRoute()) })
                return@Loaded
            }
            if (product.prices.size > 1) Lengths(product, chosen) { unit = it }
            Column {
                SettingRow("Offer", value = offer.title, onClick = { sheet = "offer" })
                if (product.scope == "area") SettingRow("Postcode area", value = area, onClick = { sheet = "area" })
                if (product.scope == "category_city" && shop.cuisines.size > 1) SettingRow("Cuisine", value = shop.cuisines.firstOrNull { it.id == cuisine }?.name, onClick = { sheet = "cuisine" })
                SettingRow("Starts", value = nearDate(startsOn), onClick = { sheet = "day" })
                SettingRow("Ends", value = free?.endsAt?.let { shortDate(it) } ?: "–")
                SettingRow("Slots free", value = free?.let { "${(it.slots - it.used).coerceAtLeast(0)} of ${it.slots}" } ?: "–", divider = false)
            }
            if (slot.error != null) Text(slot.error.orEmpty(), style = Type.Mid15, color = Tone.Danger)
            val next = free?.nextFreeDate?.takeIf { !free.available }
            if (next != null) TextLink("Try ${parseDay(next)?.let { nearDate(it) }}", { day = next })
            if (credit) SwitchRow("Use my free week", useCredit, { useCredit = it }, detail = "One a month, with your plan", divider = false)
            if (route.product == "flash_deal") Text("A flash deal needs an offer that’s about to end, so customers see a true countdown.", style = Type.Text14)
            when (sheet) {
                "offer" -> ChoiceSheet("Which offer?", all.offers.map { Choice(it.id, it.title) }, offer.id, { offerId = it }, { sheet = null })
                "cuisine" -> ChoiceSheet("Which cuisine?", shop.cuisines.map { Choice(it.id, it.name) }, cuisine, { cuisine = it }, { sheet = null })
                "day" -> DaySheet(startsOn, { day = it.toString() }, { sheet = null })
                "area" -> TextSheet("Postcode area", area, { area = it.uppercase().filter(Char::isLetterOrDigit) }, { sheet = null }, subtitle = "The first part of a postcode.", placeholder = "B24", max = 4, capitals = KeyboardCapitalization.Characters, check = { if (DISTRICT.matches(it.uppercase().trim())) null else "Like B24 or M1" })
            }
        }
    }
}

private val DISTRICT = Regex("^[A-Z]{1,2}\\d[A-Z\\d]?$")

@Composable
private fun Lengths(product: PromotionProductDto, chosen: String?, onPick: (String) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        for (option in product.prices) {
            val on = option.unit == chosen
            Column(Modifier.weight(1f).clip(RoundedCornerShape(22.dp)).background(if (on) Tone.Green else Tone.Paper).selectable(selected = on, role = Role.RadioButton) { onPick(option.unit) }.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("One ${option.unit}", style = Type.Bold15, color = if (on) Tone.White else Tone.Ink)
                Text(pounds(option.price), style = Type.Bold24, color = if (on) Tone.White else Tone.Ink)
            }
        }
    }
}

@Composable
private fun ColumnScope.PriceLines(what: String, slot: AvailabilityDto) {
    val p = slot.price
    Column(Modifier.padding(bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        PriceLine(what, price(p.amount))
        PriceLine("VAT ${plainNumber(p.vatRatePercent)}%", price(p.vat))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Total", style = Type.Bold20)
            BigText(price(p.total), style = Type.H28)
        }
    }
}

@Composable
internal fun PriceLine(label: String, amount: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = Type.Text15)
        Text(amount, style = Type.Mid15)
    }
}
