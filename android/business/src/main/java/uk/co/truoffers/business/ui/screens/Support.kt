package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.dateAndTime
import uk.co.truoffers.business.core.shortDate
import uk.co.truoffers.business.data.remote.NewTicketBody
import uk.co.truoffers.business.data.remote.TicketDto
import uk.co.truoffers.business.data.remote.TicketMessageDto
import uk.co.truoffers.business.data.remote.TicketReplyBody
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.RequestRoute
import uk.co.truoffers.business.ui.RequestsRoute
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.LineIcon
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.NothingHere
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.TopicTile
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

/** What a question is about, as the API files it (support.module.ts SUPPORT_TOPICS). */
private enum class Topic(val key: String, val label: String, val icon: LineIcon) {
    LISTING("listing", "My listing", LineIcons.Shop),
    CLAIM("claim", "Verification", LineIcons.Verified),
    OFFER("offer", "Offers", LineIcons.Tag),
    BILLING("billing", "Billing", LineIcons.Card),
}

class SupportModel(private val app: AppContainer) : LoadModel<List<TicketDto>>({ app.api.myTickets() }) {
    fun send(topic: String, subject: String, message: String, businessId: String?, nav: Nav, onSent: () -> Unit) = act("send") {
        val ticket = apiCall { app.api.openTicket(NewTicketBody(topic, subject.take(150), message.trim(), businessId)) }
        onSent()
        say("Sent. We’ll reply here and by email.")
        nav.go(RequestRoute(ticket.id))
    }
}

@Composable
fun SupportScreen(nav: Nav) {
    val shop = LocalApp.current.shops.current.collectAsStateWithLifecycle().value?.business
    val model = screenModel { SupportModel(it) }
    val busy = model.listen()
    val requests = model.current().value
    var topic by rememberSaveable { mutableStateOf<Topic?>(null) }
    var message by rememberSaveable { mutableStateOf("") }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }

    fun send() {
        problem = if (message.trim().length < 10) "Tell us a little more" else null
        if (problem != null) return
        val about = topic?.label ?: "A question"
        model.send(topic?.key ?: "other", if (shop != null) "$about: ${shop.name}" else about, message, shop?.id, nav) {
            message = ""
            topic = null
        }
    }
    Page("How can we help?", nav::back, bottom = { BigButton("Send", ::send, busy = busy == "send") }) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            for (pair in Topic.entries.chunked(2)) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    for (one in pair) TopicTile(one.icon, one.label, { topic = if (topic == one) null else one }, Modifier.weight(1f), on = topic == one)
                }
            }
        }
        Field(message, { message = it.take(5000); problem = null }, label = "Your message", placeholder = "Tell us what’s up", lines = 4, error = problem, keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
        SettingRow("Your requests", value = requests?.let { list -> if (list.isEmpty()) "None yet" else list.count { it.status == "pending" }.let { if (it > 0) "$it waiting for you" else "${list.size}" } }, icon = LineIcons.Chat, divider = false, onClick = if (requests?.isEmpty() == true) null else ({ nav.go(RequestsRoute) }))
    }
}

// ---- Earlier requests ----

internal fun requestState(status: String): String = when (status) {
    "open" -> "With our team"
    "pending" -> "Waiting for you"
    "closed" -> "Closed"
    else -> status
}

class RequestsModel(app: AppContainer) : LoadModel<List<TicketDto>>({ app.api.myTickets() })

@Composable
fun RequestsScreen(nav: Nav) {
    val model = screenModel { RequestsModel(it) }
    model.listen()
    val load = model.current()
    Page("Your requests", nav::back) {
        Loaded(load, model::retry) { requests ->
            if (requests.isEmpty()) NothingHere("No requests yet", "When you write to us, our answers show here.")
            Column {
                for (one in requests) {
                    SettingRow(
                        one.subject,
                        detail = "${one.number}, ${shortDate(one.updatedAt)}",
                        value = if (one.status == "pending") null else requestState(one.status),
                        tag = if (one.status == "pending") "Waiting for you" else null,
                        divider = one != requests.last(),
                        onClick = { nav.go(RequestRoute(one.id)) },
                    )
                }
            }
        }
    }
}

// ---- One request ----

class RequestModel(private val app: AppContainer, private val id: String) : LoadModel<TicketDto>({ app.api.ticket(id) }) {
    fun reply(words: String, onSent: () -> Unit) = act("reply") {
        show(apiCall { app.api.replyToTicket(id, TicketReplyBody(words.trim())) })
        onSent()
    }
}

@Composable
fun RequestScreen(nav: Nav, id: String) {
    val model = screenModel(id) { RequestModel(it, id) }
    val busy = model.listen()
    val load = model.current()
    val request = load.value
    var words by rememberSaveable { mutableStateOf("") }
    Page(
        request?.subject ?: if (load.error != null) "Your request" else null,
        nav::back,
        subtitle = request?.let { "${it.number}, ${requestState(it.status).lowercase()}" },
        bottom = if (request == null) null else ({
            Field(words, { words = it.take(5000) }, placeholder = if (request.status == "closed") "Write to open it again" else "Write a reply", lines = 2, keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            BigButton("Send", { model.reply(words) { words = "" } }, enabled = words.isNotBlank(), busy = busy == "reply")
        }),
    ) {
        Loaded(load, model::retry) { ticket ->
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { for (message in ticket.messages) Bubble(message) }
        }
    }
}

/** Theirs on the right in green, ours on the left. */
@Composable
private fun Bubble(message: TicketMessageDto) {
    if (message.from == "system") {
        Text(message.body, style = Type.Text13, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        return
    }
    val mine = message.from == "customer"
    Column(
        Modifier.fillMaxWidth().padding(start = if (mine) 40.dp else 0.dp, end = if (mine) 0.dp else 40.dp).background(if (mine) Tone.Green else Tone.Mint, RoundedCornerShape(20.dp)).padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(message.body, style = Type.Mid15, color = if (mine) Tone.White else Tone.Ink)
        Text(if (mine) dateAndTime(message.createdAt) else "TruOffers, ${dateAndTime(message.createdAt)}", style = Type.Text13, color = if (mine) Tone.OnGreenQuiet else Tone.Quiet)
    }
}
