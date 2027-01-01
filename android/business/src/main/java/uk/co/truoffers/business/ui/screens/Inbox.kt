package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.BuildConfig
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.core.dateAndTime
import uk.co.truoffers.business.core.noteTarget
import uk.co.truoffers.business.data.remote.MarkReadBody
import uk.co.truoffers.business.data.remote.NoteDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcon
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.NothingHere
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

class InboxModel(private val app: AppContainer, shopId: String) : LoadModel<List<NoteDto>>({ app.api.notes(shopId) }) {
    fun markAllRead() = act("read") {
        apiCall { app.api.markNotesRead(MarkReadBody()) }
        reload()
    }

    fun open(note: NoteDto, nav: Nav) {
        if (note.readAt == null) viewModelScope.launch { bestEffort { app.api.markNotesRead(MarkReadBody(listOf(note.id))) } }
        noteTarget(note.link, BuildConfig.SITE_URL)?.let(nav::to)
    }
}

@Composable
fun InboxScreen(nav: Nav) {
    val shop = LocalApp.current.shops.current.collectAsStateWithLifecycle().value?.business ?: return
    val model = screenModel("inbox ${shop.id}") { InboxModel(it, shop.id) }
    model.listen()
    val load = model.current()
    Page(
        "Inbox",
        nav::back,
        action = if (load.value?.any { it.readAt == null } == true) ({ TextLink("Mark read", model::markAllRead) }) else null,
    ) {
        Loaded(load, model::retry) { notes ->
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                for (note in notes) NoteCard(note) { model.open(note, nav) }
            }
            NothingHere(if (notes.isEmpty()) "Nothing yet" else "That’s everything", "Approvals, new followers, plan renewals and messages from our team show up here.")
        }
    }
}

@Composable
private fun NoteCard(note: NoteDto, onClick: () -> Unit) {
    val unread = note.readAt == null
    Panel(Modifier.semantics { stateDescription = if (unread) "New" else "Read" }, background = if (unread) Tone.Mint else Tone.Paper, onClick = onClick) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Glyph(noteIcon(note.type), Tone.Green, Modifier.padding(top = 1.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(note.title, style = Type.Bold15)
                if (!note.body.isNullOrBlank()) Text(note.body, style = Type.Text14)
                Text(dateAndTime(note.createdAt), style = Type.Text13, modifier = Modifier.padding(top = 4.dp))
            }
        }
    }
}

private fun noteIcon(type: String): LineIcon = when {
    type.endsWith("_approved") || type.endsWith("_published") || type == "addon_done" -> LineIcons.Check
    type.startsWith("promotion") || type.startsWith("addon") -> LineIcons.Megaphone
    type.startsWith("offer") -> LineIcons.Tag
    type.startsWith("claim") || type == "reverification_due" -> LineIcons.Shield
    type.startsWith("subscription") || type.startsWith("payment") || type.startsWith("plan") -> LineIcons.Card
    type.startsWith("report") -> LineIcons.Flag
    type.startsWith("support") -> LineIcons.Chat
    type.startsWith("team") || type.startsWith("owner") || type.contains("follower") -> LineIcons.People
    type == "order_link_broken" -> LineIcons.Link
    type == "monthly_report" -> LineIcons.Chart
    else -> LineIcons.Bell
}
