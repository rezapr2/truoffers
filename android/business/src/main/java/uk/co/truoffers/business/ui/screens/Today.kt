package uk.co.truoffers.business.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.text.BasicText
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.OfferGroup
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.core.comingHolidays
import uk.co.truoffers.business.core.count
import uk.co.truoffers.business.core.counted
import uk.co.truoffers.business.core.holidayNotice
import uk.co.truoffers.business.core.orNull
import uk.co.truoffers.business.core.runWords
import uk.co.truoffers.business.core.statusLabel
import uk.co.truoffers.business.core.ukToday
import uk.co.truoffers.business.data.remote.FigureDto
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.data.remote.OfferDto
import uk.co.truoffers.business.data.remote.WeekDto
import uk.co.truoffers.business.ui.BranchesRoute
import uk.co.truoffers.business.ui.HolidaysRoute
import uk.co.truoffers.business.ui.InboxRoute
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.OfferRoute
import uk.co.truoffers.business.ui.OffersRoute
import uk.co.truoffers.business.ui.PostRoute
import uk.co.truoffers.business.ui.ProfileRoute
import uk.co.truoffers.business.ui.VerifyRoute
import uk.co.truoffers.business.ui.components.AddPanel
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.Chevron
import uk.co.truoffers.business.ui.components.Coupon
import uk.co.truoffers.business.ui.components.Failed
import uk.co.truoffers.business.ui.components.Figure
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.SquareButton
import uk.co.truoffers.business.ui.components.StatusBar
import uk.co.truoffers.business.ui.components.Waiting
import uk.co.truoffers.business.ui.components.scrollsUnderClock
import uk.co.truoffers.business.ui.components.topSpace
import uk.co.truoffers.business.ui.components.snug
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

/** This week's figures and the offers, for the first screen. */
data class Today(val week: WeekDto, val offers: List<OfferDto>, val unread: Int)

class TodayModel(app: AppContainer, id: String) : LoadModel<Today>({
    coroutineScope {
        val week = async { app.api.week(id) }
        val offers = async { app.api.offers(id).offers }
        val unread = async { orNull { app.api.unreadNotes().count } ?: 0 }
        val shop = async { bestEffort { app.shops.refresh() } }
        shop.await()
        Today(week.await(), offers.await(), unread.await())
    }
})

@Composable
fun TodayScreen(nav: Nav) {
    val app = LocalApp.current
    val manage = app.shops.current.collectAsStateWithLifecycle().value ?: return
    val shop = manage.business
    val model = screenModel("today ${shop.id}") { TodayModel(it, shop.id) }
    model.listen()
    val load = model.current()
    val today = load.value
    StatusBar(light = true)
    AskAboutNotifications()

    Column(Modifier.fillMaxSize().background(Tone.White).scrollsUnderClock(Tone.Green)) {
        Column(Modifier.fillMaxWidth().background(Tone.Green).padding(start = 24.dp, end = 24.dp, top = topSpace(), bottom = 28.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(
                    Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClickLabel = "Your branches") { nav.go(BranchesRoute) }.heightIn(min = 44.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(shop.name, style = Type.Bold17, color = Tone.White, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (shop.verified) Glyph(LineIcons.Verified, Tone.Yellow, size = 20.dp, label = "Verified")
                    Glyph(LineIcons.Down, Tone.White, size = 20.dp)
                }
                val unread = today?.unread ?: 0
                SquareButton(LineIcons.Bell, if (unread > 0) "Inbox, $unread new" else "Inbox", { nav.go(InboxRoute) }, Tone.Forest, Tone.White, badge = unread > 0)
            }
            val week = today?.week
            BigNumber(week?.let { count(it.views.value) } ?: "–", 136, Modifier.offset(x = (-6).dp).padding(top = 18.dp))
            Text("views this week", style = Type.Mid20, color = Tone.White)
            Text(week?.let { changeWords(it.views) } ?: " ", style = Type.Bold15, color = Tone.Yellow)
            Row(Modifier.fillMaxWidth().padding(top = 22.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Figure(week?.let { count(it.redeemTaps.value) } ?: "–", "Redeem taps", Modifier.weight(1f), Tone.White, Tone.OnGreenQuiet)
                Figure(week?.let { count(it.orderClicks.value) } ?: "–", "Order clicks", Modifier.weight(1f), Tone.White, Tone.OnGreenQuiet)
                Figure(week?.let { count(it.calls.value) } ?: "–", "Calls", Modifier.weight(0.9f), Tone.White, Tone.OnGreenQuiet)
            }
        }
        Column(Modifier.padding(start = 24.dp, end = 24.dp, top = 22.dp, bottom = 22.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            ShopNotices(manage, nav)
            when {
                today != null -> TodayOffers(today.offers, nav)
                load.error != null -> Failed(load.error, model::retry)
                else -> Waiting()
            }
        }
    }
}

/** What needs the owner: one thing at a time, the most pressing first. */
@Composable
private fun ShopNotices(manage: ManageDto, nav: Nav) {
    val shop = manage.business
    val claim = manage.openClaim
    val holiday = comingHolidays(shop.postcode, ukToday(), within = 7).firstOrNull { h -> shop.holidayHours.none { it.date == h.date.toString() } }
    when {
        claim != null && claim.status == "info_requested" -> Notice("We need a bit more from you", body = "To check the takeaway is yours", onClick = { nav.go(VerifyRoute(claim.id)) })
        claim != null && claim.status == "disputed" -> Notice("Someone else runs this listing", body = "Add your proof so we can decide", onClick = { nav.go(VerifyRoute(claim.id)) })
        claim != null && claim.status == "draft" -> Notice("Finish proving it’s yours", body = "Your offers go live after that", onClick = { nav.go(VerifyRoute(claim.id)) })
        claim != null -> Notice("We’re checking it’s yours", body = "Usually within a working day", background = Tone.Mint, icon = LineIcons.Clock, onClick = { nav.go(VerifyRoute(claim.id)) })
        manage.orderLinkCheck == "broken" -> Notice("Your order link isn’t working", body = "Customers can’t order from your offers", onClick = { nav.go(ProfileRoute) })
        holiday != null && shop.openingHours.isNotEmpty() -> Notice(holidayNotice(holiday, ukToday()), body = "Set your holiday hours", onClick = { nav.go(HolidaysRoute) })
    }
}

@Composable
private fun TodayOffers(offers: List<OfferDto>, nav: Nav) {
    val active = offers.filter { OfferGroup.of(it.status) == OfferGroup.ACTIVE }
    val drafts = offers.filter { it.status == "draft" }
    // The live one most people have seen, or else the one that will be next
    val first = active.filter { it.status == "active" }.maxByOrNull { it.impressions } ?: active.firstOrNull()
    if (first == null) {
        AddPanel(if (drafts.isEmpty()) "Post your first offer" else "Post an offer", { nav.go(PostRoute()) })
    } else {
        Coupon(
            Tone.Yellow,
            onClick = { nav.go(OfferRoute(first.id)) },
            top = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(if (first.status == "active") "LIVE NOW" else statusLabel(first.status).uppercase(), style = Type.Bold12.copy(letterSpacing = 0.06.em), modifier = Modifier.weight(1f))
                    Chevron(Tone.Ink, 20.dp)
                }
                BigText(first.title, style = Type.H30, modifier = Modifier.padding(top = 8.dp))
                Text(runWords(first), style = Type.Mid14, modifier = Modifier.padding(top = 2.dp))
            },
            bottom = {
                Text(counted(first.impressions, "view"), style = Type.Bold15)
                Spacer(Modifier.weight(1f))
                Text(counted(first.orderClicks, "click"), style = Type.Bold15)
            },
        )
    }
    Column {
        if (active.size > 1) SettingRow("${active.size - 1} more ${if (active.size == 2) "offer" else "offers"}", icon = LineIcons.Tag, divider = drafts.isNotEmpty(), onClick = { nav.tab(OffersRoute) })
        if (drafts.isNotEmpty()) SettingRow("Finish your draft", icon = LineIcons.Pencil, divider = false, onClick = { nav.go(PostRoute(drafts.first().id)) })
    }
}

/** "29 more than last week". */
internal fun changeWords(figure: FigureDto): String {
    val change = figure.value - figure.previous
    return when {
        figure.value == 0 && figure.previous == 0 -> "It starts with a live offer"
        change > 0 -> "${count(change)} more than last week"
        change < 0 -> "${count(-change)} fewer than last week"
        else -> "Same as last week"
    }
}

/** A number as big as the design has it, smaller when it has more digits than fit. */
@Composable
internal fun BigNumber(text: String, size: Int, modifier: Modifier = Modifier, color: Color = Tone.White, align: TextAlign = TextAlign.Start) {
    BasicText(text, modifier.fillMaxWidth().snug { it / 7 }, style = Type.Giant.copy(fontSize = size.sp, color = color, textAlign = align), maxLines = 1, autoSize = TextAutoSize.StepBased(minFontSize = 40.sp, maxFontSize = size.sp, stepSize = 2.sp))
}

/** Asked once, on the first screen after signing in. Without Firebase there is nothing to ask for. */
@Composable
private fun AskAboutNotifications() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val app = LocalApp.current
    val context = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(Unit) {
        if (!app.push.available || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return@LaunchedEffect
        if (app.preferences.askedAboutNotifications()) return@LaunchedEffect
        app.preferences.setAskedAboutNotifications()
        ask.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
}
