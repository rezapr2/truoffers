package uk.co.truoffers.business.ui.screens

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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.ClaimedBy
import uk.co.truoffers.business.core.DealType
import uk.co.truoffers.business.core.OfferGroup
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.core.count
import uk.co.truoffers.business.core.counted
import uk.co.truoffers.business.core.runWords
import uk.co.truoffers.business.core.statusLabel
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.data.remote.OfferDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.OfferRoute
import uk.co.truoffers.business.ui.OffersRoute
import uk.co.truoffers.business.ui.PlanRoute
import uk.co.truoffers.business.ui.PostRoute
import uk.co.truoffers.business.ui.PromoteRoute
import uk.co.truoffers.business.ui.ReportsRoute
import uk.co.truoffers.business.ui.components.ActionTile
import uk.co.truoffers.business.ui.components.AddPanel
import uk.co.truoffers.business.ui.components.AskSheet
import uk.co.truoffers.business.ui.components.BackButton
import uk.co.truoffers.business.ui.components.Badge
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Chevron
import uk.co.truoffers.business.ui.components.Coupon
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Figure
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.NothingHere
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.Segments
import uk.co.truoffers.business.ui.components.StatusBar
import uk.co.truoffers.business.ui.components.SwitchRow
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.bottomSpace
import uk.co.truoffers.business.ui.components.scrollsUnderClock
import uk.co.truoffers.business.ui.components.topSpace
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

class OffersModel(app: AppContainer, id: String) : LoadModel<List<OfferDto>>({
    bestEffort { app.shops.refresh() }
    app.api.offers(id).offers
})

@Composable
fun OffersScreen(nav: Nav) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    val id = manage.business.id
    val model = screenModel("offers $id") { OffersModel(it, id) }
    model.listen()
    val load = model.current()
    var group by rememberSaveable { mutableStateOf(OfferGroup.ACTIVE) }
    StatusBar(light = false)

    Column(Modifier.fillMaxSize().background(Tone.White)) {
        Column(Modifier.weight(1f).scrollsUnderClock().padding(start = 24.dp, end = 24.dp, top = topSpace(64.dp), bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
            BigText("Offers", style = Type.H36, modifier = Modifier.semantics { heading() })
            Segments(OfferGroup.entries.map { it to it.label }, group, { group = it }, height = 46.dp)
            Loaded(load, model::retry) { offers ->
                val shown = offers.filter { OfferGroup.of(it.status) == group }
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    for (offer in shown) if (group == OfferGroup.DRAFTS) DraftCard(offer, nav) else OfferCard(offer, nav)
                    when (group) {
                        OfferGroup.ACTIVE -> when {
                            !isFull(manage) -> AddPanel(nextOffer(shown.size), { nav.go(PostRoute()) })
                            manage.isOwner -> AddPanel("Go unlimited to post more", { nav.go(PlanRoute) })
                        }
                        OfferGroup.DRAFTS -> if (shown.isEmpty()) NothingHere("No drafts", "Press Save while you write an offer and it waits for you here.")
                        OfferGroup.ENDED -> if (shown.isEmpty()) NothingHere("Nothing here yet", "Expired, rejected and removed offers land here. If one is rejected, you’ll see why.")
                    }
                }
            }
        }
        PlanUse(manage, nav)
    }
}

/** Every live offer the plan has is in use. */
private fun isFull(manage: ManageDto) = manage.plan.limits.maxLiveOffers.let { it > 0 && manage.usage.liveOffers >= it }

private fun nextOffer(live: Int) = when (live) {
    0 -> "Post your first offer"
    1 -> "Post your second offer"
    2 -> "Post your third offer"
    else -> "Post another offer"
}

/** How many of the plan's live offers are used. Plans without a limit have nothing to show. */
@Composable
private fun PlanUse(manage: ManageDto, nav: Nav) {
    val max = manage.plan.limits.maxLiveOffers
    if (max <= 0) return
    val used = manage.usage.liveOffers
    Column(Modifier.padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("$used of $max ${if (manage.plan.key == "free") "free offers" else "offers"} used", style = Type.Mid15, modifier = Modifier.weight(1f))
            if (manage.isOwner) TextLink("Go unlimited", { nav.go(PlanRoute) })
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (i in 0 until max) Box(Modifier.weight(1f).height(10.dp).background(if (i < used) Tone.Green else Tone.Line, RoundedCornerShape(5.dp)))
        }
    }
}

@Composable
private fun OfferCard(offer: OfferDto, nav: Nav) {
    val live = offer.status == "active" || offer.status == "revision_pending"
    Coupon(
        if (live) Tone.Yellow else Tone.Paper,
        onClick = { nav.go(OfferRoute(offer.id)) },
        top = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatusTag(offer.status)
                Text(dealWords(offer), style = Type.Mid13, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            BigText(offer.title, style = Type.H30, modifier = Modifier.padding(top = 12.dp), maxLines = 3, overflow = TextOverflow.Ellipsis)
            Text("${claimWords(offer)}, ${runWords(offer).replaceFirstChar { it.lowercase() }}", style = Type.Mid14, modifier = Modifier.padding(top = 2.dp))
        },
        bottom = {
            Text(counted(offer.impressions, "view"), style = Type.Bold15)
            Spacer(Modifier.weight(1f))
            Text(counted(offer.orderClicks, "click"), style = Type.Bold15)
        },
    )
}

@Composable
private fun DraftCard(offer: OfferDto, nav: Nav) {
    Coupon(
        Tone.Paper,
        onClick = { nav.go(PostRoute(offer.id)) },
        top = {
            Text(offer.title.ifBlank { "Untitled offer" }, style = Type.Bold22, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Text(if (offer.submitWhenVerified) "Goes out once you’re verified" else "Not finished yet", style = Type.Text14)
        },
        bottom = { Text("Pick up where you left off", style = Type.Bold15, color = Tone.Green, modifier = Modifier.weight(1f)); Chevron(Tone.Green) },
    )
}

@Composable
private fun StatusTag(status: String, dark: Boolean = false) = when {
    dark -> Badge(statusLabel(status), Tone.Ink, Tone.White)
    status == "active" || status == "revision_pending" -> Badge(statusLabel(status), Tone.Green, Tone.White)
    status == "rejected" || status == "hidden_by_reports" -> Badge(statusLabel(status), Tone.Danger, Tone.White)
    else -> Badge(statusLabel(status), Tone.Ink, Tone.White)
}

/** "20% off", "Freebie": what the coupon says. */
private fun dealWords(offer: OfferDto) = offer.displayLabel.ifBlank { DealType.of(offer.discountType).label }

private fun claimWords(offer: OfferDto) = when (ClaimedBy.of(offer.redemptionType)) {
    ClaimedBy.ORDER_ONLINE -> "Order link"
    ClaimedBy.PHONE -> "By phone"
    ClaimedBy.IN_STORE -> "In store"
    ClaimedBy.CODE -> "Code ${offer.code.orEmpty()}".trim()
}

private fun claimSentence(offer: OfferDto) = when (ClaimedBy.of(offer.redemptionType)) {
    ClaimedBy.ORDER_ONLINE -> "Customers tap through to your ordering page."
    ClaimedBy.PHONE -> "Customers call the shop."
    ClaimedBy.IN_STORE -> "Customers show it in the shop."
    ClaimedBy.CODE -> "Customers use the code ${offer.code.orEmpty()}.".replace("  ", " ")
}

class OfferModel(private val app: AppContainer, private val id: String) : LoadModel<OfferDto>({ app.api.offer(id) }) {
    fun showing(on: Boolean) = act("show") {
        apiCall { if (on) app.api.resumeOffer(id) else app.api.pauseOffer(id) }
        reload()
    }

    fun duplicate(nav: Nav) = act("duplicate") {
        val copy = apiCall { app.api.duplicateOffer(id) }
        say("Copied to your drafts")
        nav.go(PostRoute(copy.id))
    }

    fun delete(nav: Nav) = act("delete") {
        apiCall { app.api.deleteOffer(id) }
        say("Deleted")
        nav.finish(OffersRoute)
    }
}

private val CAN_EDIT = setOf("active", "scheduled", "pending", "revision_pending", "paused", "rejected", "draft")

@Composable
fun OfferScreen(nav: Nav, id: String) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    val model = screenModel("offer $id") { OfferModel(it, id) }
    val busy = model.listen()
    val load = model.current()
    var deleting by rememberSaveable { mutableStateOf(false) }
    val offer = load.value
    StatusBar(light = false)

    Column(Modifier.fillMaxSize().background(Tone.White).scrollsUnderClock(Tone.Yellow)) {
        Column(Modifier.fillMaxWidth().background(Tone.Yellow).padding(start = 24.dp, end = 24.dp, top = topSpace(), bottom = 28.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                BackButton(nav::back, Tone.Ink, Tone.White)
                if (offer != null) StatusTag(offer.status, dark = true)
            }
            if (offer != null) {
                // The design's size suits a short title; a long one is set smaller so the figures stay in sight
                BigText(offer.title, style = if (offer.title.length <= 26) Type.H48 else Type.H36, modifier = Modifier.padding(top = 22.dp).semantics { heading() })
                Text("${dealWords(offer)}. ${claimSentence(offer)}", style = Type.Mid15, modifier = Modifier.padding(top = 18.dp))
            }
        }
        Column(Modifier.padding(start = 24.dp, end = 24.dp, top = 22.dp, bottom = bottomSpace()), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            Loaded(load, model::retry) { shown ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Figure(count(shown.impressions), if (shown.impressions == 1) "View" else "Views", Modifier.weight(1f))
                    Figure(count(shown.orderClicks), if (shown.orderClicks == 1) "Click" else "Clicks", Modifier.weight(1f))
                }
                Divider()
                OfferState(shown, nav)
                if (shown.status in setOf("active", "scheduled", "paused")) {
                    SwitchRow(
                        if (shown.status == "scheduled") "Goes live on its day" else "Showing to customers",
                        on = shown.status != "paused",
                        onChange = { model.showing(it) },
                        detail = if (shown.status == "paused") "Turn on to show it again" else "Turn off to pause it",
                        enabled = busy == null,
                        divider = false,
                        labelStyle = Type.Bold17,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (shown.status in CAN_EDIT && !shown.fromFoodbell) ActionTile(LineIcons.Pencil, "Edit", { nav.go(PostRoute(shown.id)) }, Modifier.weight(1f))
                    ActionTile(LineIcons.Copy, "Duplicate", { model.duplicate(nav) }, Modifier.weight(1f), enabled = busy == null)
                    if (shown.status == "active") ActionTile(LineIcons.OpenOut, "View live", { nav.web("/offer/${shown.id}") }, Modifier.weight(1f))
                }
                Spacer(Modifier.height(28.dp))
                if (shown.status == "active" && manage.isOwner && manage.business.verified) BigButton("Promote this offer", { nav.go(PromoteRoute(shown.id)) }, icon = LineIcons.Megaphone)
                if (!shown.fromFoodbell) BigButton("Delete offer", { deleting = true }, look = ButtonLook.DANGER, height = 48.dp, busy = busy == "delete")
            }
        }
    }
    if (deleting) AskSheet("Delete this offer?", "Customers won’t see it any more. This can’t be undone.", "Delete", { model.delete(nav) }, { deleting = false }, no = "Keep it", danger = true)
}

/** Why it isn't live, when it isn't. */
@Composable
private fun OfferState(offer: OfferDto, nav: Nav) {
    when {
        offer.fromFoodbell -> Panel { Text("From your Foodbell site", style = Type.Bold16); Text("Change it or switch it off in Foodbell. You can pause it here.", style = Type.Text14) }
        offer.status == "pending" -> Notice("We’re checking it", body = "We’ll let you know the moment it’s live.", background = Tone.Mint)
        offer.status == "revision_pending" -> Notice("We’re checking your changes", body = "Customers still see the offer as it was.", background = Tone.Mint)
        offer.status == "rejected" -> Notice("It wasn’t approved", body = offer.moderationNote?.takeIf { it.isNotBlank() } ?: "Something needs changing first.", onClick = { nav.go(PostRoute(offer.id)) })
        offer.status == "draft" && offer.submitWhenVerified -> Notice("It goes out once you’re verified", background = Tone.Mint)
        offer.status == "draft" -> Notice("It isn’t finished", body = "Pick up where you left off", onClick = { nav.go(PostRoute(offer.id)) })
        offer.status == "hidden_by_reports" -> Notice("Hidden for now", body = "Customers reported it and our team is looking.", onClick = { nav.go(ReportsRoute) })
        offer.status == "expired" -> Panel { Text(runWords(offer), style = Type.Bold16); Text("Duplicate it to run it again.", style = Type.Text14) }
        offer.status == "possibly_removed" || offer.status == "expiry_review" -> Panel { Text("On hold", style = Type.Bold16); Text("Our team is checking whether it still runs.", style = Type.Text14) }
    }
}
