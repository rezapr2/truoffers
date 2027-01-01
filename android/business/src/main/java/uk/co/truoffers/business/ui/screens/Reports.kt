package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.counted
import uk.co.truoffers.business.core.dateAndTime
import uk.co.truoffers.business.core.shortDate
import uk.co.truoffers.business.data.remote.MessageBody
import uk.co.truoffers.business.data.remote.ReportCaseDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.components.BackButton
import uk.co.truoffers.business.ui.components.Badge
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.Heading
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.PercentMark
import uk.co.truoffers.business.ui.components.StatusBar
import uk.co.truoffers.business.ui.components.TextSheet
import uk.co.truoffers.business.ui.components.bottomSpace
import uk.co.truoffers.business.ui.components.topSpace
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

class ReportsModel(private val app: AppContainer, private val id: String) : LoadModel<List<ReportCaseDto>>({ app.api.reports(id) }) {
    /** A reply when our team asked something; otherwise the one appeal against what was decided. */
    fun answer(case: ReportCaseDto, message: String) = act(case.id) {
        val body = MessageBody(message)
        apiCall { if (case.canReply) app.api.replyToReport(id, case.id, body) else app.api.appealReport(id, case.id, body) }
        reload()
        say(if (case.canReply) "Sent to our team" else "We’ll look at it again")
    }
}

@Composable
fun ReportsScreen(nav: Nav) {
    val shop = LocalApp.current.shops.current.collectAsStateWithLifecycle().value?.business ?: return
    val model = screenModel("reports ${shop.id}") { ReportsModel(it, shop.id) }
    val busy = model.listen()
    val load = model.current()
    if (load.value?.isEmpty() == true) return AllClear(nav)
    var answering by rememberSaveable { mutableStateOf<String?>(null) }
    Page("Customer reports", nav::back) {
        Loaded(load, model::retry) { cases ->
            for (case in cases) ReportCard(case, busy == case.id) { answering = case.id }
            Text("We never share who reported.", style = Type.Text14, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        }
    }
    load.value?.firstOrNull { it.id == answering }?.let { case ->
        TextSheet(
            if (case.canReply) "Your reply" else "Your appeal", "", { model.answer(case, it) }, { answering = null },
            subtitle = if (case.canReply) case.infoMessage else "Why should we put the offer back? You can ask once.",
            max = 2000, lines = 5, saveLabel = "Send", check = { if (it.length < 3) "Write a few words" else null },
        )
    }
}

@Composable
private fun AllClear(nav: Nav) {
    StatusBar(light = false)
    Column(Modifier.fillMaxSize().background(Tone.White).padding(start = 24.dp, end = 24.dp, top = topSpace(), bottom = bottomSpace()), verticalArrangement = Arrangement.spacedBy(22.dp)) {
        BackButton(nav::back)
        Heading("Customer reports")
        Column(Modifier.weight(1f).fillMaxWidth().background(Tone.Mint, RoundedCornerShape(28.dp)).padding(horizontal = 24.dp, vertical = 28.dp)) {
            PercentMark(150.dp, Tone.Green, Tone.Green)
            Spacer(Modifier.weight(1f))
            BigText("All clear.", style = Type.H36)
            Text("Nobody has reported your offers. If they do, you’ll see our decision and the reason here.", style = Type.Text15)
        }
        Text("We never share who reported.", style = Type.Text14, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun ReportCard(case: ReportCaseDto, busy: Boolean, onAnswer: () -> Unit) {
    Panel(shape = RoundedCornerShape(24.dp), padding = PaddingValues(20.dp), gap = 12.dp) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(case.offer?.title ?: "An offer", style = Type.Bold17, modifier = Modifier.weight(1f))
            when (case.status) {
                "upheld" -> Badge("Offer removed", Tone.Danger, Tone.White)
                "rejected" -> Badge("No action", Tone.Mint, Tone.Green)
                "info_requested" -> Badge("We need your reply")
                else -> Badge("Being checked", Tone.White)
            }
        }
        val reasons = case.reasons.joinToString(", ") { if (it.count > 1) "${it.label} (${it.count})" else it.label }
        Text(listOf(counted(case.reportCount, "report"), reasons).filter { it.isNotEmpty() }.joinToString(": "), style = Type.Text14)
        when (case.status) {
            "info_requested" -> Notice("Reply by ${dateAndTime(case.infoDeadline)}", body = case.infoMessage)
            "upheld" -> Text(listOfNotNull("Removed on ${shortDate(case.decidedAt)}", case.decisionReason).joinToString(": ") + ". " + case.decisionNote.orEmpty(), style = Type.Mid15)
            "rejected" -> Text("We looked into it and took no action. ${case.decisionNote.orEmpty()}".trim(), style = Type.Mid15)
        }
        for (reply in case.businessReplies) Said("You, ${dateAndTime(reply.at)}", reply.message)
        case.appeal?.let { appeal ->
            Said("Your appeal, ${dateAndTime(appeal.at)}", appeal.message)
            if (appeal.response.isNullOrBlank()) Text("We’re looking at your appeal.", style = Type.Text14) else Said("Our answer", appeal.response)
        }
        if (case.canReply || case.canAppeal) BigButton(if (case.canReply) "Reply" else "Ask us to look again", onAnswer, busy = busy, height = 48.dp)
    }
}

/** Something somebody wrote, and when. */
@Composable
private fun Said(who: String, words: String) {
    Column(Modifier.fillMaxWidth().background(Tone.White, RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(who, style = Type.Text13)
        Text(words, style = Type.Mid15)
    }
}
