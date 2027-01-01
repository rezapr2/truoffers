package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.core.count
import uk.co.truoffers.business.core.orNull
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.BranchDto
import uk.co.truoffers.business.data.remote.ClaimBody
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.data.remote.text
import uk.co.truoffers.business.ui.BranchesRoute
import uk.co.truoffers.business.ui.ExtrasRoute
import uk.co.truoffers.business.ui.FindShopRoute
import uk.co.truoffers.business.ui.FoodbellRoute
import uk.co.truoffers.business.ui.HoursRoute
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.PlanRoute
import uk.co.truoffers.business.ui.ProfileRoute
import uk.co.truoffers.business.ui.PromoteRoute
import uk.co.truoffers.business.ui.ReportsRoute
import uk.co.truoffers.business.ui.SecurityRoute
import uk.co.truoffers.business.ui.SupportRoute
import uk.co.truoffers.business.ui.TeamRoute
import uk.co.truoffers.business.ui.TodayRoute
import uk.co.truoffers.business.ui.VerifyRoute
import uk.co.truoffers.business.ui.components.AddPanel
import uk.co.truoffers.business.ui.components.AskSheet
import uk.co.truoffers.business.ui.components.Chevron
import uk.co.truoffers.business.ui.components.Figure
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.ShopLogo
import uk.co.truoffers.business.ui.components.StatusBar
import uk.co.truoffers.business.ui.components.Waiting
import uk.co.truoffers.business.ui.components.scrollsUnderClock
import uk.co.truoffers.business.ui.components.topSpace
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

/** The figures beside the menu's lines. Any that don't load are left out. */
data class ShopFigures(val branches: Int?, val team: Int?, val foodbell: Boolean?, val reports: Int?)

class ShopModel(private val app: AppContainer, private val id: String) : LoadModel<ShopFigures>({
    coroutineScope {
        val branches = async { orNull { app.api.myBusinesses().size } }
        val team = async { orNull { app.api.team(id).members.size } }
        val foodbell = async { orNull { app.api.foodbell(id).connected } }
        val reports = async { orNull { app.api.reports(id).size } }
        bestEffort { app.shops.refresh() }
        ShopFigures(branches.await(), team.await(), foodbell.await(), reports.await())
    }
}) {
    /** On to the check of whose takeaway it is: the one that is open, or a new one. */
    fun verify(manage: ManageDto, nav: Nav) {
        val open = manage.openClaim
        if (open != null) return nav.go(VerifyRoute(open.id))
        act("verify", { problem -> openStarted(problem, nav) }) {
            val body = ClaimBody(id)
            val claim = apiCall { if (manage.reverificationDue) app.api.reverify(body) else app.api.startClaim(body) }
            nav.go(VerifyRoute(claim.id))
        }
    }

    private fun openStarted(problem: ApiException, nav: Nav): Boolean {
        val started = problem.details?.text("claimId") ?: return false
        nav.go(VerifyRoute(started))
        return true
    }

    fun signOut() = act("signOut") { app.session.signOut() }
}

@Composable
fun ShopScreen(nav: Nav) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    val shop = manage.business
    val model = screenModel("shop ${shop.id}") { ShopModel(it, shop.id) }
    model.listen()
    val figures = model.current().value
    var leaving by rememberSaveable { mutableStateOf(false) }
    StatusBar(light = false)

    Column(Modifier.fillMaxSize().background(Tone.White).scrollsUnderClock().padding(start = 24.dp, end = 24.dp, top = topSpace(64.dp), bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Tone.Green).clickable(role = Role.Button, onClickLabel = "Change your page") { nav.go(ProfileRoute) }.padding(20.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ShopLogo(shop.logoUrl, shop.initial)
            Column(Modifier.weight(1f)) {
                Text(shop.name, style = Type.Bold20, color = Tone.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text("${if (shop.verified) "Verified" else "Not verified yet"}, ${manage.plan.name} plan", style = Type.Mid14, color = Tone.OnGreenQuiet)
            }
            Chevron(Tone.White, 20.dp)
        }
        Column {
            SettingRow("Opening hours", icon = LineIcons.Clock, onClick = { nav.go(HoursRoute) })
            SettingRow("Branches", value = figures?.branches?.toString(), icon = LineIcons.Pin, onClick = { nav.go(BranchesRoute) })
            SettingRow("Team", value = figures?.team?.toString(), icon = LineIcons.People, onClick = { nav.go(TeamRoute) })
            SettingRow("Foodbell", value = figures?.foodbell?.let { if (it) "Connected" else "Not connected" }, icon = LineIcons.Sync, onClick = { nav.go(FoodbellRoute) })
            SettingRow("Verification", value = verificationWords(manage), icon = LineIcons.Verified, divider = false, onClick = if (shop.verified && manage.openClaim == null && !manage.reverificationDue) null else ({ model.verify(manage, nav) }))
        }
        if (manage.isOwner) Column {
            SettingRow("Plan and billing", value = manage.plan.name, icon = LineIcons.Card, onClick = { nav.go(PlanRoute) })
            SettingRow("Promote", icon = LineIcons.Megaphone, onClick = { nav.go(PromoteRoute()) })
            SettingRow("Extras", icon = LineIcons.Sparkle, divider = false, onClick = { nav.go(ExtrasRoute) })
        }
        Column {
            SettingRow("Customer reports", value = figures?.reports?.let { if (it == 0) "None" else "$it" }, icon = LineIcons.Flag, onClick = { nav.go(ReportsRoute) })
            SettingRow("Sign-in security", icon = LineIcons.Shield, onClick = { nav.go(SecurityRoute) })
            SettingRow("Support", icon = LineIcons.Help, onClick = { nav.go(SupportRoute) })
            if (shop.status == "active") SettingRow("See my public page", icon = LineIcons.OpenOut, onClick = { nav.web("/takeaway/${shop.slug}") })
            SettingRow("Log out", icon = LineIcons.LogOut, color = Tone.Danger, divider = false, onClick = { leaving = true })
        }
    }
    if (leaving) AskSheet("Log out?", null, "Log out", model::signOut, { leaving = false }, no = "Stay", danger = true)
}

internal fun verificationWords(manage: ManageDto): String = when (manage.openClaim?.status) {
    "pending" -> "Being checked"
    "info_requested" -> "We need more"
    "disputed" -> "In dispute"
    "draft" -> "Finish it"
    else -> if (manage.reverificationDue) "Time to check again" else if (manage.business.verified) "Done" else "Start"
}

// ---- Branches ----

class BranchesModel(private val app: AppContainer) : LoadModel<List<BranchDto>>({ app.api.branches().locations }) {
    fun open(id: String, nav: Nav) = act("open") {
        app.shops.select(id)
        nav.restart(TodayRoute)
    }
}

@Composable
fun BranchesScreen(nav: Nav) {
    val shown = LocalApp.current.shops.current.collectAsStateWithLifecycle().value?.business?.id ?: return
    val model = screenModel { BranchesModel(it) }
    val busy = model.listen()
    val load = model.current()
    Page("Your branches", nav::back, gap = 24.dp) {
        if (busy == "open") {
            Waiting()
            return@Page
        }
        Loaded(load, model::retry) { branches ->
            for (branch in branches) BranchCard(branch, on = branch.business.id == shown) { if (branch.business.id == shown) nav.tab(TodayRoute) else model.open(branch.business.id, nav) }
            AddPanel("Add a branch", { nav.go(FindShopRoute()) }, height = 120.dp)
        }
    }
}

@Composable
private fun BranchCard(branch: BranchDto, on: Boolean, onClick: () -> Unit) {
    val shop = branch.business
    val color = if (on) Tone.White else Tone.Ink
    val quiet = if (on) Tone.OnGreenQuiet else Tone.Quiet
    Panel(background = if (on) Tone.Green else Tone.Mint, shape = RoundedCornerShape(24.dp), onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f)) {
                Text(shop.name, style = Type.Bold22, color = color)
                Text(listOfNotNull(shop.town, shop.postcode).joinToString(" "), style = Type.Mid15, color = quiet)
            }
            if (on) Glyph(LineIcons.Check, Tone.Yellow, size = 26.dp, weight = 3f, label = "On screen now")
        }
        Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Figure(count(shop.activeOfferCount), if (shop.activeOfferCount == 1) "Live offer" else "Live offers", Modifier.weight(1f), color, quiet)
            Figure(count(branch.stats.impressions), if (branch.stats.impressions == 1) "View" else "Views", Modifier.weight(1f), color, quiet)
            Figure(count(branch.stats.orderClicks), if (branch.stats.orderClicks == 1) "Click" else "Clicks", Modifier.weight(1f), color, quiet)
        }
    }
}
