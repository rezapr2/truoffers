package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.UK
import uk.co.truoffers.business.core.count
import uk.co.truoffers.business.core.counted
import uk.co.truoffers.business.core.dateAndTime
import uk.co.truoffers.business.core.nearDate
import uk.co.truoffers.business.core.parseDay
import uk.co.truoffers.business.core.parseTime
import uk.co.truoffers.business.core.plainNumber
import uk.co.truoffers.business.core.pounds
import uk.co.truoffers.business.core.price
import uk.co.truoffers.business.core.shortDate
import uk.co.truoffers.business.core.ukToday
import uk.co.truoffers.business.data.remote.AddonOrderDto
import uk.co.truoffers.business.data.remote.AddonProductDto
import uk.co.truoffers.business.data.remote.AddonsDto
import uk.co.truoffers.business.data.remote.AlertRulesDto
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.FoodbellSaleDto
import uk.co.truoffers.business.data.remote.PriceDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.AlertRoute
import uk.co.truoffers.business.ui.Load
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.PostRoute
import uk.co.truoffers.business.ui.ShopRoute
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.Choice
import uk.co.truoffers.business.ui.components.ChoiceSheet
import uk.co.truoffers.business.ui.components.DaySheet
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcon
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.NothingHere
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.Segments
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.TickRow
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZonedDateTime

/** What our team sells besides the plan. Only what the API offers this takeaway is shown, at the price it gives. */
open class ExtrasModel(protected val app: AppContainer, protected val id: String) : LoadModel<AddonsDto>({ app.api.addons(id) }) {
    fun cancel(order: String) = act("cancel") {
        apiCall { app.api.cancelAddon(order) }
        reload()
    }

    fun askFoodbell(takeaway: String, name: String, phone: String, onSent: () -> Unit) = act("foodbell") {
        apiCall {
            app.api.orderAddon(id, buildJsonObject {
                put("productKey", "ordering_website")
                put("takeawayName", takeaway.trim())
                put("contactName", name.trim())
                put("contactPhone", phone.trim())
                put("agreed", true)
                put("place", "addons")
            })
        }
        say("Thank you. The Foodbell team will call you.")
        onSent()
        reload()
    }
}

/** "£49 + VAT", or the price on its own when VAT is in it. */
private fun priceWords(price: PriceDto): String = pounds(price.amount) + if (price.vat > 0 && !price.inclusive) " + VAT" else ""

private fun per(per: String): String = when (per) {
    "alert" -> " each"
    "month" -> " a month"
    else -> ""
}

@Composable
fun ExtrasScreen(nav: Nav) {
    val app = LocalApp.current
    val manage = app.shops.current.collectAsStateWithLifecycle().value ?: return
    val shop = manage.business
    val model = screenModel("extras ${shop.id}") { ExtrasModel(it, shop.id) }
    val busy = model.listen()
    val load = model.current()
    var asking by rememberSaveable { mutableStateOf(false) }
    Page("Extras", nav::back, subtitle = "More orders, when you want them.", gap = 16.dp) {
        if (!manage.isOwner) {
            Notice("Only owners can order extras", body = "Ask an owner of ${shop.name}.", background = Tone.Paper)
            return@Page
        }
        Loaded(load, model::retry) { data ->
            if (!data.business.verified) Notice("First, prove it’s your shop", body = "You can order these once we’ve checked", onClick = { nav.tab(ShopRoute) })
            val foodbell = data.foodbell
            for (product in data.products.filter { it.kind == "alert" }) {
                ExtraCard(LineIcons.Bell, product.name, product.description, priceWords(product.price) + per(product.per), Tone.Yellow, enabled = data.business.verified) { nav.go(AlertRoute) }
            }
            if (foodbell != null) ExtraCard(LineIcons.Globe, foodbell.name.ifBlank { "Foodbell ordering site" }, foodbell.description, priceWords(foodbell.price) + " a month", Tone.Mint) { asking = true }
            for (product in data.products.filter { it.kind == "service" }) {
                val underWay = product.key == "done_for_you" && data.orders.any { it.productKey == product.key && it.status in OPEN_WORK }
                ExtraCard(if (product.key == "done_for_you") LineIcons.Rocket else LineIcons.Video, product.name, if (underWay) "We’re on it. See your order below." else product.description, priceWords(product.price) + per(product.per), Tone.Paper, enabled = data.business.verified && !underWay) { nav.web(orderPage(product)) }
            }
            if (data.products.isEmpty() && foodbell == null) NothingHere("Nothing on sale yet", "When there’s something to bring in more orders, you’ll find it here.")
            val orders = data.orders.take(20)
            if (orders.isNotEmpty()) {
                Text("Your orders", style = Type.Bold18, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
                Column {
                    orders.forEachIndexed { i, order ->
                        OrderRow(order, onOpen = if (order.kind == "service") ({ nav.web("/dashboard/addons/orders/${order.id}") }) else null, onCancel = { model.cancel(order.id) })
                        if (i < orders.lastIndex) Divider()
                    }
                }
            }
            if (asking && foodbell != null) FoodbellSheet(foodbell, shop.name, app.session.user.collectAsStateWithLifecycle().value?.name.orEmpty(), shop.phone.orEmpty(), busy == "foodbell", model) { asking = false }
        }
    }
}

private val OPEN_WORK = setOf("pending_payment", "new", "waiting_for_owner", "ready_to_check", "in_progress")

/** Our team's work is ordered on the website: the form takes photos, a menu and a logo. */
private fun orderPage(product: AddonProductDto) = if (product.key == "done_for_you") "/dashboard/addons/setup" else "/dashboard/addons/content?product=${product.key}"

@Composable
private fun ExtraCard(icon: LineIcon, title: String, body: String, price: String, background: Color, enabled: Boolean = true, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(background).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 22.dp, vertical = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Glyph(icon, if (background == Tone.Yellow) Tone.Ink else Tone.Green, size = 28.dp)
        Column(Modifier.weight(1f)) {
            Text(title, style = Type.Bold18)
            Text(body, style = Type.Text14, color = if (background == Tone.Yellow) Tone.Ink else Tone.Quiet)
            Text(price, style = Type.Bold15, modifier = Modifier.padding(top = 10.dp))
        }
    }
}

private fun orderState(order: AddonOrderDto): String = when (order.status) {
    "pending_payment" -> "Not paid"
    "pending_approval" -> "Being checked"
    "scheduled" -> "Scheduled"
    "sending" -> "Going out"
    "new" -> if (order.kind == "enquiry") "We’ll call you" else "Waiting to start"
    "waiting_for_owner" -> "Waiting for you"
    "ready_to_check" -> "Ready to check"
    "in_progress" -> when (order.ownerSent) {
        "changes" -> "Making changes"
        "approval" -> "Approved"
        else -> "In progress"
    }
    "done" -> if (order.kind == "alert") "Sent" else "Done"
    else -> if (order.refundedAt != null) "Refunded" else if (order.refundDueAt != null) "Refund on its way" else "Cancelled"
}

@Composable
private fun OrderRow(order: AddonOrderDto, onOpen: (() -> Unit)?, onCancel: () -> Unit) {
    val results = order.results
    val detail = when {
        order.status == "cancelled" && !order.cancelReason.isNullOrBlank() -> order.cancelReason
        results != null -> "${count(order.sentPush + order.sentEmail)} sent, ${count(results.opened)} opened, ${counted(results.orderClicks + results.callClicks, "tap")} to order or call"
        order.sendAt != null -> "${dateAndTime(order.sendAt)}, ${order.area?.let { "only $it" } ?: "everyone nearby"}"
        else -> order.offerId?.title ?: shortDate(order.createdAt)
    }
    SettingRow(order.name, detail = detail, value = orderState(order), divider = false, onClick = onOpen)
    if (order.status == "pending_payment" || (order.status == "new" && order.kind == "enquiry")) TextLink("Cancel it", onCancel, color = Tone.Danger, style = Type.Mid14)
}

@Composable
private fun FoodbellSheet(sale: FoodbellSaleDto, shopName: String, userName: String, shopPhone: String, busy: Boolean, model: ExtrasModel, onClose: () -> Unit) {
    var takeaway by rememberSaveable { mutableStateOf(shopName) }
    var name by rememberSaveable { mutableStateOf(userName) }
    var phone by rememberSaveable { mutableStateOf(shopPhone) }
    var agreed by rememberSaveable { mutableStateOf(false) }
    Sheet("Ask about Foodbell", onClose, subtitle = listOfNotNull("${priceWords(sale.price)} a month.", sale.setupTerms, "You pay nothing now. The Foodbell team will call to talk it through.").joinToString(" ")) {
        val words = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next)
        Field(takeaway, { takeaway = it.take(120) }, label = "Takeaway name", keyboard = words)
        Field(name, { name = it.take(80) }, label = "Your name", keyboard = words)
        Field(phone, { phone = it.take(30) }, label = "Phone", keyboard = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done))
        TickRow(sale.agreement, agreed, { agreed = it })
        BigButton("Send", { model.askFoodbell(takeaway, name, phone, onClose) }, enabled = agreed && takeaway.isNotBlank() && name.isNotBlank() && looksLikePhone(phone), busy = busy)
        Text("Foodbell and TruOffers are run by the same team.", style = Type.Text13, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
}

// ---- A quiet-day alert ----

class AlertModel(app: AppContainer, id: String) : ExtrasModel(app, id) {
    private val _reach = MutableStateFlow(Load<AlertRulesDto>())

    /** How many people it would reach then, everywhere nearby and in each area */
    val reach: StateFlow<Load<AlertRulesDto>> = _reach.asStateFlow()
    private var counting: Job? = null

    fun count(sendAt: String?) {
        counting?.cancel()
        counting = viewModelScope.launch {
            _reach.value = try {
                Load(apiCall { app.api.alertReach(id, sendAt, null) })
            } catch (e: ApiException) {
                Load(error = e.message)
            }
        }
    }

    fun order(product: String, offer: String, sendAt: String?, area: String?, nav: Nav) = act("order") {
        val answer = apiCall {
            app.api.orderAddon(id, buildJsonObject {
                put("productKey", product)
                put("offerId", offer)
                sendAt?.let { put("sendAt", it) }
                area?.let { put("area", it) }
            })
        }
        nav.back()
        if (answer.url != null) nav.web(answer.url) else say("Your alert is booked")
    }
}

private val TEATIME = LocalTime.of(17, 0)

/** Whether an alert could go out this minute; between these hours only. */
internal fun canSendNow(rules: AlertRulesDto, now: ZonedDateTime): Boolean = now.hour >= rules.fromHour && now.hour < rules.untilHour

@Composable
fun AlertScreen(nav: Nav) {
    val shop = LocalApp.current.shops.current.collectAsStateWithLifecycle().value?.business ?: return
    val model = screenModel("alert ${shop.id}") { AlertModel(it, shop.id) }
    val busy = model.listen()
    val load = model.current()
    val reach by model.reach.collectAsStateWithLifecycle()
    val data = load.value
    val product = data?.products?.firstOrNull { it.kind == "alert" }
    var offerId by rememberSaveable { mutableStateOf<String?>(null) }
    var area by rememberSaveable { mutableStateOf<String?>(null) }
    var later by rememberSaveable { mutableStateOf<Boolean?>(null) }
    var day by rememberSaveable { mutableStateOf<String?>(null) }
    var time by rememberSaveable { mutableStateOf("17:00") }
    var sheet by rememberSaveable { mutableStateOf<String?>(null) }

    val now = ZonedDateTime.now(UK)
    val rules = data?.alert
    val atATime = later ?: (rules != null && !canSendNow(rules, now))
    // Teatime today, or tomorrow once that has gone
    val sendDay: LocalDate = parseDay(day) ?: if (now.toLocalTime().isBefore(TEATIME)) now.toLocalDate() else now.toLocalDate().plusDays(1)
    val sendAt = if (!atATime) null else sendDay.atTime(parseTime(time) ?: TEATIME).atZone(UK).toInstant().toString()
    LaunchedEffect(sendAt, rules != null) { if (rules != null) model.count(sendAt) }

    val offer = data?.offers?.firstOrNull { it.id == offerId } ?: data?.offers?.firstOrNull()
    val found = reach.value
    val picked = found?.areas?.firstOrNull { it.area == area }
    val people = if (area != null) picked?.reach else found?.reach
    val enough = if (area != null) picked != null else found?.enough == true

    Page(
        "Fill a quiet day.",
        nav::back,
        subtitle = "We tell customers near you who asked for deals.",
        bottom = if (product == null || offer == null || rules == null) null else ({
            BigButton(
                when {
                    rules.test -> "Send a test"
                    atATime || rules.approval -> "Pay ${price(product.price.total)} and book"
                    else -> "Pay ${price(product.price.total)} and send"
                },
                { model.order(product.key, offer.id, sendAt, area, nav) },
                enabled = enough && reach.error == null && data.business.verified && data.business.live,
                busy = busy == "order",
            )
            if (!rules.test) Text("If it can’t go out, or fewer than ${counted(rules.minReach, "person", "people")} could get it, we refund you in full.", style = Type.Text13, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        }),
    ) {
        Loaded(load, model::retry) { all ->
            if (product == null) {
                Notice("That’s not for sale right now", background = Tone.Paper)
                return@Loaded
            }
            if (offer == null) {
                Notice("Post an offer first", body = "An alert sends one of your live offers", onClick = { nav.go(PostRoute()) })
                return@Loaded
            }
            // As it looks on a customer's phone
            Panel(background = Tone.Yellow, gap = 2.dp) {
                Text("What customers see", style = Type.Mid13)
                Text("${offer.title} at ${shop.name}", style = Type.Bold20)
                Text("Promoted, near you", style = Type.Mid14)
            }
            Segments(listOf(false to if (all.alert.approval) "Once checked" else "Straight away", true to "Pick a time"), atATime, { later = it })
            Column {
                SettingRow("Offer", value = offer.title, onClick = { sheet = "offer" })
                if (atATime) {
                    SettingRow("Day", value = nearDate(sendDay), onClick = { sheet = "day" })
                    SettingRow("Time", value = time, onClick = { sheet = "time" })
                }
                SettingRow("Who gets it", value = area?.let { "Only $it" } ?: "Everyone within ${plainNumber(all.alert.radiusMiles)} miles", divider = false, onClick = { sheet = "area" })
            }
            when {
                reach.error != null -> Text(reach.error.orEmpty(), style = Type.Mid15, color = Tone.Danger)
                found == null -> Text("Counting customers near you…", style = Type.Text15)
                enough -> Notice("About ${counted(people ?: 0, "customer")} ${area?.let { "in $it" } ?: "near you"}", body = "They said yes to deals from takeaways near them.", background = Tone.Mint, icon = LineIcons.People)
                else -> Notice(if (area != null) "Not enough customers in $area then" else "Not enough customers near you yet", body = "We only sell an alert that reaches at least ${counted(all.alert.minReach, "person", "people")}. Please check back soon.")
            }
            Text("Alerts go out between ${hour(all.alert.fromHour)} and ${hour(all.alert.untilHour)}.", style = Type.Text14)
            when (sheet) {
                "offer" -> ChoiceSheet("Which offer?", all.offers.map { Choice(it.id, it.title) }, offer.id, { offerId = it }, { sheet = null })
                "day" -> DaySheet(sendDay, { day = it.toString() }, { sheet = null }, until = ukToday().plusDays((all.alert.bookAheadDays - 1).toLong().coerceAtLeast(0)))
                "time" -> ChoiceSheet("What time?", (all.alert.fromHour until all.alert.untilHour).flatMap { h -> listOf("00", "30").map { Choice("${h.toString().padStart(2, '0')}:$it", "${h.toString().padStart(2, '0')}:$it") } }, time, { time = it }, { sheet = null })
                "area" -> ChoiceSheet(
                    "Who gets it?",
                    listOf(Choice<String?>(null, "Everyone nearby", found?.reach?.let { counted(it, "customer") })) + found?.areas.orEmpty().map { Choice<String?>(it.area, "Only ${it.area}", counted(it.reach, "customer")) },
                    area, { area = it }, { sheet = null },
                )
            }
        }
    }
}

private fun hour(h: Int) = "${if (h > 12) h - 12 else h}${if (h < 12) "am" else "pm"}"
