package uk.co.truoffers.business.ui.screens

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.counted
import uk.co.truoffers.business.core.dateAndTime
import uk.co.truoffers.business.data.remote.ChannelBody
import uk.co.truoffers.business.data.remote.ClaimDto
import uk.co.truoffers.business.data.remote.CodeBody
import uk.co.truoffers.business.data.remote.EmailBody
import uk.co.truoffers.business.data.remote.FhrsBody
import uk.co.truoffers.business.data.remote.FhrsResultDto
import uk.co.truoffers.business.data.remote.SiteMethodBody
import uk.co.truoffers.business.data.remote.TicketReplyBody
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.Files
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.components.AskSheet
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Chevron
import uk.co.truoffers.business.ui.components.Choice
import uk.co.truoffers.business.ui.components.ChoiceSheet
import uk.co.truoffers.business.ui.components.CodeField
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.TextSheet
import uk.co.truoffers.business.ui.components.TopicTile
import uk.co.truoffers.business.ui.components.Waiting
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.rememberFilePicker
import uk.co.truoffers.business.ui.rememberPhotoPicker
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

/** Proving a takeaway is theirs: a code to the shop's own phone, then one more piece of proof, then our team. */
class VerifyModel(private val app: AppContainer, private val id: String) : LoadModel<ClaimDto>({ app.api.claim(id) }) {
    /** A code on its way to the shop phone: how it was sent, and the code itself against a local API. */
    data class CodeSent(val channel: String, val devCode: String?)

    private val _sent = MutableStateFlow<CodeSent?>(null)
    val sent: StateFlow<CodeSent?> = _sent.asStateFlow()
    private val _emailed = MutableStateFlow<Pair<String, String?>?>(null)

    /** The work email a code went to, with the code against a local API */
    val emailed: StateFlow<Pair<String, String?>?> = _emailed.asStateFlow()
    private val _ratings = MutableStateFlow<List<FhrsResultDto>?>(null)
    val ratings: StateFlow<List<FhrsResultDto>?> = _ratings.asStateFlow()

    private fun change(name: String, then: () -> Unit = {}, call: suspend () -> ClaimDto) = act(name) {
        show(apiCall { call() })
        then()
    }

    fun sendCode(channel: String) = act(channel) {
        val answer = apiCall { app.api.sendClaimCode(id, ChannelBody(channel)) }
        _sent.value = CodeSent(channel, answer.devCode)
        reload()
    }

    /** A wrong code is cleared with [onWrong], and the tries left are fetched again. */
    private fun checkCode(name: String, done: () -> Unit, onWrong: () -> Unit, call: suspend () -> ClaimDto) = act(name, { onWrong(); refresh(); false }) {
        show(apiCall { call() })
        done()
    }

    fun verifyPhone(code: String, done: () -> Unit, onWrong: () -> Unit) = checkCode("phone", done, onWrong) { app.api.verifyClaimCode(id, CodeBody(code)) }

    fun upload(context: Context, uri: Uri, type: String) = change("upload") {
        app.api.addDocument(id, Files.document(context, uri), type.toRequestBody("text/plain".toMediaType()))
    }

    fun removeDocument(document: String) = change("remove") { app.api.removeDocument(id, document) }

    fun emailCode(email: String) = act("email") {
        val answer = apiCall { app.api.sendDomainCode(id, EmailBody(email)) }
        _emailed.value = email to answer.devCode
    }

    fun verifyEmail(code: String, done: () -> Unit, onWrong: () -> Unit) = checkCode("emailCode", done, onWrong) { app.api.verifyDomainCode(id, CodeBody(code)) }

    fun checkSite(done: () -> Unit) = act("site") {
        val claim = apiCall { app.api.checkSite(id, SiteMethodBody("meta")) }
        show(claim)
        if (claim.domainCheckPassed) done() else say(claim.domainCheck.lastError ?: "We couldn’t see the tag yet")
    }

    fun findRating(name: String, postcode: String) = act("ratings") { _ratings.value = apiCall { app.api.searchHygiene(id, name.trim(), postcode.trim()) } }

    fun pickRating(rating: String, done: () -> Unit) = act("pick") {
        val claim = apiCall { app.api.pickHygiene(id, FhrsBody(rating)) }
        show(claim)
        if (claim.fhrsMatch) done() else say("The ${if (claim.fhrs?.nameMatches == false) "name" else "postcode"} on that rating is different from your listing")
    }

    fun message(text: String, done: () -> Unit) = change("message", done) { app.api.messageClaim(id, TicketReplyBody(text.trim())) }

    fun submit(nav: Nav) = act("submit") {
        show(apiCall { app.api.submitClaim(id) })
        say("Sent. We usually check within a working day.")
        nav.restart()
    }

    fun withdraw(nav: Nav) = act("withdraw") {
        apiCall { app.api.withdrawClaim(id) }
        nav.restart()
    }
}

private enum class Proof { PAPERWORK, WEBSITE, HYGIENE, SHOP_PHOTO }

private val DOCUMENTS = listOf(
    Choice("utility_bill", "Utility bill"),
    Choice("bank_letter", "Bank letter"),
    Choice("business_rates", "Business rates bill"),
    Choice("food_registration", "Food business registration"),
    Choice("other", "Something else"),
)

@Composable
fun VerifyScreen(nav: Nav, claimId: String) {
    val model = screenModel(claimId) { VerifyModel(it, claimId) }
    val busy = model.listen()
    val load = model.current()
    val sent by model.sent.collectAsStateWithLifecycle()
    var phoneOpen by rememberSaveable { mutableStateOf(false) }
    var proof by rememberSaveable { mutableStateOf<Proof?>(null) }
    var writing by rememberSaveable { mutableStateOf(false) }
    var stopping by rememberSaveable { mutableStateOf(false) }
    val claim = load.value
    val canSend = claim != null && claim.status in setOf("draft", "info_requested", "disputed")

    Page(
        "Prove it’s your shop.",
        nav::back,
        subtitle = claim?.business?.name,
        bottom = if (claim == null || !canSend) null else ({
            BigButton("Send for review", { model.submit(nav) }, enabled = claim.evidence.canSubmit, busy = busy == "submit")
            Text(
                when {
                    claim.evidence.canSubmit -> "Usually checked within a working day"
                    !claim.evidence.phone -> "Start with the shop phone"
                    else -> "Add one piece of proof to send it"
                },
                style = Type.Text14,
                modifier = Modifier.align(Alignment.CenterHorizontally),
            )
        }),
    ) {
        Loaded(load, model::retry) { shown ->
            ClaimState(shown, nav)
            if (shown.editable) {
                Step(1, "Answer the shop phone", done = shown.evidence.phone, body = phoneWords(shown), onClick = if (shown.evidence.phone) null else ({ phoneOpen = true }))
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Step(2, "Add one piece of proof", done = shown.evidence.canSubmit, body = "Any one is enough. More is faster.")
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        val open = shown.evidence.phone
                        Row(Modifier.height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            TopicTile(LineIcons.Document, "Bill or bank letter", { proof = Proof.PAPERWORK }, Modifier.weight(1f).fillMaxHeight(), done = shown.documents.any { it.type != "shop_photo" }, enabled = open)
                            TopicTile(LineIcons.Mail, "Website or work email", { proof = Proof.WEBSITE }, Modifier.weight(1f).fillMaxHeight(), done = shown.evidence.domain, enabled = open)
                        }
                        Row(Modifier.height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            TopicTile(LineIcons.Shield, "Food hygiene rating", { proof = Proof.HYGIENE }, Modifier.weight(1f).fillMaxHeight(), done = shown.evidence.fhrs, enabled = open)
                            TopicTile(LineIcons.Camera, "Shop front photo with your code", { proof = Proof.SHOP_PHOTO }, Modifier.weight(1f).fillMaxHeight(), done = shown.evidence.shopPhoto, enabled = open)
                        }
                    }
                }
            }
            if (shown.messages.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (m in shown.messages) {
                        Panel(background = if (m.from == "moderator") Tone.Mint else Tone.Paper, gap = 4.dp) {
                            Text("${if (m.from == "moderator") "TruOffers" else if (m.from == "system") "Update" else "You"}, ${dateAndTime(m.createdAt)}", style = Type.Text13)
                            Text(m.body, style = Type.Mid15)
                        }
                    }
                }
            }
            if (shown.editable) {
                Column {
                    if (shown.status != "draft") TextLink("Write to the team", { writing = true })
                    TextLink(if (shown.status == "draft") "This isn’t my takeaway" else "Stop this claim", { stopping = true }, color = Tone.Danger)
                }
            }
        }
    }

    if (claim != null) {
        if (phoneOpen && !claim.evidence.phone) PhoneSheet(claim, sent, busy, model, nav) { phoneOpen = false }
        when (proof) {
            Proof.PAPERWORK -> PaperworkSheet(claim, busy, model) { proof = null }
            Proof.WEBSITE -> WebsiteSheet(claim, busy, model) { proof = null }
            Proof.HYGIENE -> HygieneSheet(claim, busy, model) { proof = null }
            Proof.SHOP_PHOTO -> ShopPhotoSheet(claim, busy, model) { proof = null }
            null -> Unit
        }
        if (writing) TextSheet("Write to the team", "", { model.message(it) { } }, { writing = false }, lines = 5, max = 2000, saveLabel = "Send", check = { if (it.length < 2) "Write something first" else null })
        if (stopping) AskSheet("Stop this claim?", "You can start again later.", "Stop", { model.withdraw(nav) }, { stopping = false }, no = "Keep going", danger = true)
    }
}

private fun phoneWords(claim: ClaimDto) = when {
    claim.evidence.phone -> claim.phoneCheck.passedAt?.let { "Checked ${dateAndTime(it)}" } ?: "Checked"
    claim.phoneCheck.phoneHint == null -> "There’s no number on the listing"
    claim.phoneCheck.canText -> "We’ll text or call ${claim.phoneCheck.phoneHint} with a code"
    else -> "We’ll call ${claim.phoneCheck.phoneHint} and read out a code"
}

@Composable
private fun ClaimState(claim: ClaimDto, nav: Nav) {
    when (claim.status) {
        "approved" -> {
            Notice("You’re verified", body = "${claim.business.name} shows the verified tick, and your offers can go live.", background = Tone.Mint, icon = LineIcons.Verified)
            BigButton("Go to my shop", { nav.restart() })
        }
        "pending" -> Notice("We’re checking it", body = "Usually done within a working day. You can still add proof.", background = Tone.Mint)
        "info_requested" -> Notice("We need a bit more", body = claim.notes ?: "Read our message below, add what’s missing and send it again.")
        "disputed" -> Notice("Someone else runs this listing", body = "Add your proof. Our team looks at both sides and decides. Changes are paused until then.")
        "rejected" -> {
            Notice("This wasn’t approved", body = claim.notes ?: "We couldn’t confirm you run this takeaway.")
            BigButton("Ask our team", { nav.web("/contact?topic=claim") }, look = ButtonLook.PAPER)
        }
        "expired", "withdrawn" -> Notice("This claim is closed", body = "You can start again any time.", background = Tone.Paper)
    }
}

@Composable
private fun Step(number: Int, title: String, done: Boolean, body: String, onClick: (() -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier).padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(36.dp).background(if (done) Tone.Green else Tone.Yellow, CircleShape), contentAlignment = Alignment.Center) {
            if (done) Glyph(LineIcons.Check, Tone.White, size = 20.dp, weight = 3f, label = "Done") else Text("$number", style = Type.Bold16)
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = Type.Bold17)
            Text(body, style = Type.Text14)
        }
        if (onClick != null) Chevron()
    }
}

@Composable
private fun PhoneSheet(claim: ClaimDto, sent: VerifyModel.CodeSent?, busy: String?, model: VerifyModel, nav: Nav, onClose: () -> Unit) {
    var code by rememberSaveable { mutableStateOf("") }
    val check = claim.phoneCheck
    val contact = "/contact?topic=claim"
    if (check.phoneHint == null) {
        Sheet("We can’t reach the shop", onClose, subtitle = "This listing has no phone number we can use. Our team can sort it out.") {
            BigButton("Contact us", { nav.web(contact) })
        }
        return
    }
    val waiting = sent != null || check.sentAt != null
    Sheet(
        if (waiting) "Type the code." else "Answer the shop phone",
        onClose,
        subtitle = when {
            sent?.channel == "call" -> "We’re calling ${check.phoneHint} now. The call reads out a 6-digit code."
            sent != null -> "We texted a 6-digit code to ${check.phoneHint}."
            waiting -> "We sent a code to ${check.phoneHint}. It works for 10 minutes."
            check.canText -> "We’ll send a 6-digit code to ${check.phoneHint}."
            else -> "We’ll call ${check.phoneHint} and read out a 6-digit code. Landlines often can’t get texts."
        },
    ) {
        if (waiting) {
            fun verify() = model.verifyPhone(code, onClose) { code = "" }
            CodeField(code, { typed -> code = typed; if (typed.length == 6) verify() }, enabled = busy != "phone")
            TestCode(sent?.devCode)
            BigButton("Check", { verify() }, enabled = code.length == 6, busy = busy == "phone")
            if (check.attemptsLeft in 1..2) Text("${counted(check.attemptsLeft, "try", "tries")} left", style = Type.Text14)
        }
        val look = if (waiting) ButtonLook.PAPER else ButtonLook.GREEN
        val canSend = check.sendsLeft > 0
        val call: @Composable (ButtonLook) -> Unit = { BigButton(if (waiting && sent?.channel == "call") "Call again" else "Call the shop", { model.sendCode("call") }, look = it, icon = LineIcons.Phone, busy = busy == "call", enabled = canSend) }
        val text: @Composable (ButtonLook) -> Unit = { BigButton(if (waiting && sent?.channel != "call") "Text a new code" else "Text me a code", { model.sendCode("sms") }, look = it, icon = LineIcons.Chat, busy = busy == "sms", enabled = canSend) }
        if (check.canText) { text(look); call(ButtonLook.PAPER) } else { call(look); text(ButtonLook.PAPER) }
        TextLink("Can’t use this number? Contact us", { nav.web(contact) })
    }
}

@Composable
private fun PaperworkSheet(claim: ClaimDto, busy: String?, model: VerifyModel, onClose: () -> Unit) {
    val context = LocalContext.current
    var type by rememberSaveable { mutableStateOf("utility_bill") }
    var choosing by rememberSaveable { mutableStateOf(false) }
    val pickFile = rememberFilePicker("application/pdf", "image/*") { model.upload(context, it, type) }
    val pickPhoto = rememberPhotoPicker { model.upload(context, it, type) }
    Sheet("Bill or bank letter", onClose, subtitle = "It needs your takeaway’s name and address, and a date in the last 3 months.") {
        Documents(claim, claim.documents.filter { it.type != "shop_photo" }.map { it.id }.toSet(), model)
        if (claim.documents.size >= 3) {
            Text("That’s the most we can take: 3 files.", style = Type.Text15)
        } else {
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) { choosing = true }, verticalAlignment = Alignment.CenterVertically) {
                Text("This is a", style = Type.Mid16, modifier = Modifier.weight(1f))
                Text(DOCUMENTS.first { it.value == type }.label, style = Type.Text14)
                Chevron()
            }
            BigButton("Choose a photo", pickPhoto, icon = LineIcons.Camera, busy = busy == "upload")
            BigButton("Choose a PDF or file", pickFile, look = ButtonLook.PAPER, enabled = busy != "upload")
        }
    }
    if (choosing) ChoiceSheet("What is it?", DOCUMENTS, type, { type = it }, { choosing = false })
}

@Composable
private fun Documents(claim: ClaimDto, ids: Set<String>, model: VerifyModel) {
    val shown = claim.documents.filter { it.id in ids }
    if (shown.isEmpty()) return
    Column {
        for (document in shown) {
            Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Glyph(LineIcons.Check, Tone.Green, size = 20.dp, weight = 3f)
                Text(if (document.type == "shop_photo") "Shop front photo" else DOCUMENTS.firstOrNull { it.value == document.type }?.label ?: "Document", style = Type.Mid15, modifier = Modifier.weight(1f))
                if (claim.status == "draft" || claim.status == "info_requested") TextLink("Remove", { model.removeDocument(document.id) }, color = Tone.Danger, style = Type.Mid14)
            }
            Divider()
        }
    }
}

@Composable
private fun WebsiteSheet(claim: ClaimDto, busy: String?, model: VerifyModel, onClose: () -> Unit) {
    val emailed by model.emailed.collectAsStateWithLifecycle()
    val domain = claim.domainCheck.domain
    var email by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    when {
        claim.evidence.domain -> Sheet("Done", onClose, subtitle = "We checked ${claim.domainCheck.email ?: domain.orEmpty()}.") { BigButton("Close", onClose) }
        domain == null -> Sheet("Website or work email", onClose, subtitle = "There’s no website of your own on the listing, so this one can’t be used. Pick another kind of proof.") { BigButton("Close", onClose) }
        else -> Sheet("Website or work email", onClose, subtitle = "We’ll email a code to an address that ends in @$domain.") {
            val sentTo = emailed
            if (sentTo == null) {
                Field(email, { email = it.trim() }, placeholder = "you@$domain", keyboard = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Done))
                BigButton("Email me a code", { model.emailCode(email) }, enabled = isEmail(email), busy = busy == "email")
            } else {
                Text("We sent a code to ${sentTo.first}.", style = Type.Mid15)
                fun verify() = model.verifyEmail(code, onClose) { code = "" }
                CodeField(code, { typed -> code = typed; if (typed.length == 6) verify() }, enabled = busy != "emailCode")
                TestCode(sentTo.second)
                BigButton("Check", { verify() }, enabled = code.length == 6, busy = busy == "emailCode")
            }
            claim.domainCheck.metaTag?.let { tag ->
                Text("No email there? Add this tag to your homepage, inside <head>, and we’ll look for it.", style = Type.Text14)
                SelectionContainer { Text(tag, style = Type.Text13, color = Tone.Ink, modifier = Modifier.fillMaxWidth().background(Tone.Paper, RoundedCornerShape(14.dp)).padding(14.dp)) }
                BigButton("Check my website", { model.checkSite(onClose) }, look = ButtonLook.PAPER, busy = busy == "site", height = 48.dp)
            }
        }
    }
}

@Composable
private fun HygieneSheet(claim: ClaimDto, busy: String?, model: VerifyModel, onClose: () -> Unit) {
    val ratings by model.ratings.collectAsStateWithLifecycle()
    var name by rememberSaveable { mutableStateOf(claim.business.name) }
    var postcode by rememberSaveable { mutableStateOf(claim.business.postcode.orEmpty()) }
    if (claim.evidence.fhrs) {
        Sheet("Done", onClose, subtitle = "We matched ${claim.fhrs?.name ?: "your rating"}.") { BigButton("Close", onClose) }
        return
    }
    Sheet("Food hygiene rating", onClose, subtitle = "Find your shop on the Food Standards Agency’s list.") {
        Field(name, { name = it }, label = "Name on the rating", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next))
        Field(postcode, { postcode = it.uppercase().take(8) }, label = "Postcode", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done))
        BigButton("Find my rating", { model.findRating(name, postcode) }, enabled = name.trim().length >= 2, busy = busy == "ratings")
        if (busy == "pick") Waiting()
        ratings?.let { found ->
            if (found.isEmpty()) Text("Nothing found. Try a shorter name.", style = Type.Text15)
            Column {
                for (rating in found) {
                    Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).clickable(enabled = busy == null, role = Role.Button) { model.pickRating(rating.fhrsId, onClose) }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(rating.name, style = Type.Bold16)
                            Text(listOfNotNull(rating.address, rating.postcode).filter { it.isNotBlank() }.joinToString(", "), style = Type.Text14)
                        }
                        if (!rating.rating.isNullOrBlank()) Text(rating.rating, style = Type.Bold16, modifier = Modifier.padding(horizontal = 12.dp))
                        Chevron()
                    }
                    Divider()
                }
            }
        }
    }
}

@Composable
private fun ShopPhotoSheet(claim: ClaimDto, busy: String?, model: VerifyModel, onClose: () -> Unit) {
    val context = LocalContext.current
    val pick = rememberPhotoPicker { model.upload(context, it, "shop_photo") }
    Sheet("Shop front photo", onClose, subtitle = "Write this code on paper, hold it up in front of the shop, and take a photo.") {
        Box(Modifier.fillMaxWidth().background(Tone.Mint, RoundedCornerShape(22.dp)).padding(24.dp), contentAlignment = Alignment.Center) {
            BigText(claim.shopPhotoCode.orEmpty(), style = Type.H40)
        }
        Documents(claim, claim.documents.filter { it.type == "shop_photo" }.map { it.id }.toSet(), model)
        if (claim.documents.size < 3) BigButton("Choose the photo", pick, icon = LineIcons.Camera, busy = busy == "upload") else Text("You’ve added 3 files, which is the most we can take.", style = Type.Text15)
    }
}
