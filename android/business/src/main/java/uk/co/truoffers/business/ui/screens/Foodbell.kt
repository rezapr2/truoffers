package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.core.count
import uk.co.truoffers.business.core.pounds
import uk.co.truoffers.business.data.remote.CodeBody
import uk.co.truoffers.business.data.remote.FoodbellDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.components.AskSheet
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Failed
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Figure
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.Waiting
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

private const val FOODBELL_DASHBOARD = "https://partners.foodbell.co.uk"

/** The takeaway's own ordering site at Foodbell, which can keep its page here up to date. */
class FoodbellModel(private val app: AppContainer, private val id: String) : LoadModel<FoodbellDto>({ app.api.foodbell(id) }) {
    fun connect(code: String) = act("connect") {
        val before = app.shops.current.value?.business?.verified == true
        apiCall { app.api.connectFoodbell(id, CodeBody(code.trim())) }
        refreshShop()
        // Connecting can finish the check of whose takeaway it is
        val now = app.shops.current.value?.business?.verified == true
        say(if (now && !before) "Connected, and you’re verified." else "Connected")
    }

    fun sync() = act("sync") {
        apiCall { app.api.syncFoodbell(id) }
        refreshShop()
        say("All up to date")
    }

    fun disconnect() = act("disconnect") {
        apiCall { app.api.disconnectFoodbell(id) }
        refreshShop()
        say("Disconnected")
    }

    private suspend fun refreshShop() {
        bestEffort { app.shops.refresh() }
        reload()
    }
}

@Composable
fun FoodbellScreen(nav: Nav) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    val model = screenModel("foodbell ${manage.business.id}") { FoodbellModel(it, manage.business.id) }
    val busy = model.listen()
    val load = model.current()
    val data = load.value
    if (data == null) {
        Page("Foodbell", nav::back) { if (load.error != null) Failed(load.error, model::retry) else Waiting() }
    } else if (data.connected) {
        Connected(data, manage.isOwner, busy, model, nav)
    } else {
        NotConnected(data, manage.isOwner, manage.business.verified, busy, model, nav)
    }
}

@Composable
private fun Connected(data: FoodbellDto, owner: Boolean, busy: String?, model: FoodbellModel, nav: Nav) {
    var asking by rememberSaveable { mutableStateOf(false) }
    Page(
        "Foodbell is on.",
        nav::back,
        gap = 24.dp,
        subtitle = data.connection?.domain?.let { "Connected to $it" },
        bottom = if (!owner) null else ({
            BigButton("Sync now", model::sync, icon = LineIcons.Sync, busy = busy == "sync", enabled = busy == null)
            BigButton("Disconnect", { asking = true }, look = ButtonLook.DANGER, height = 48.dp, busy = busy == "disconnect", enabled = busy == null)
        }),
    ) {
        Panel(background = Tone.Green, shape = RoundedCornerShape(24.dp), gap = 18.dp) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Figure(count(data.last30Days.orders), "Orders, 30 days", Modifier.weight(1f), Tone.White, Tone.OnGreenQuiet)
                Figure(pounds(data.last30Days.revenue), "Order value", Modifier.weight(1f), Tone.White, Tone.OnGreenQuiet)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Figure(count(data.offers.count { it.status == "active" || it.status == "scheduled" }), "Deals synced", Modifier.weight(1f), Tone.White, Tone.OnGreenQuiet)
                Figure("On", "Connection", Modifier.weight(1f), Tone.White, Tone.OnGreenQuiet)
            }
        }
        if (!data.connection?.lastSyncError.isNullOrBlank()) Notice("The last sync didn’t finish", body = if (owner) "We’ll try again shortly, or you can sync now." else "We’ll try again shortly.")
        Text("Change your menu, deals or hours in Foodbell and they show here within a minute.", style = Type.Text15)
    }
    if (asking) AskSheet("Disconnect Foodbell?", "Your synced deals end on TruOffers. Your page, menu and details stay.", "Disconnect", model::disconnect, { asking = false }, no = "Keep it on", danger = true)
}

@Composable
private fun NotConnected(data: FoodbellDto, owner: Boolean, verified: Boolean, busy: String?, model: FoodbellModel, nav: Nav) {
    var code by rememberSaveable { mutableStateOf("") }
    val dropped = data.connection?.status == "disconnected"
    Page(
        "Connect Foodbell",
        nav::back,
        gap = 24.dp,
        subtitle = "Your Foodbell menu, deals and hours show here by themselves.",
        bottom = if (!owner || !data.configured) null else ({ BigButton("Connect", { model.connect(code) }, busy = busy == "connect", enabled = code.trim().length >= 6) }),
    ) {
        if (!data.configured) {
            Notice("Not ready just yet", body = "We’re still setting this up. Please look again soon.", background = Tone.Mint)
            return@Page
        }
        if (dropped) Notice("Foodbell was disconnected", body = "Connect it again with a new code.")
        if (!verified) Notice("This can verify you too", body = "Pass the shop phone check, then connect: no paperwork needed.", background = Tone.Mint, icon = LineIcons.Verified)
        Panel(gap = 10.dp) {
            Text("1.  In Foodbell, open Site settings, then TruOffers.", style = Type.Mid15)
            Text("2.  Tap Connect to TruOffers and copy the code. It works for 30 minutes.", style = Type.Mid15)
            Text("3.  Put it here.", style = Type.Mid15)
            Spacer(Modifier.height(2.dp))
            TextLink("Open my Foodbell dashboard", { nav.web(FOODBELL_DASHBOARD) })
        }
        if (owner) {
            Field(code, { code = it.uppercase().take(20) }, label = "Code from Foodbell", placeholder = "ABCD-2345", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Done))
        } else {
            Text("An owner has to connect it.", style = Type.Text15)
        }
    }
}
