package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.data.remote.CloseAccountBody
import uk.co.truoffers.business.data.remote.CodeBody
import uk.co.truoffers.business.data.remote.CodeSentDto
import uk.co.truoffers.business.data.remote.EmailBody
import uk.co.truoffers.business.data.remote.PasswordBody
import uk.co.truoffers.business.data.remote.PhoneBody
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.PlanRoute
import uk.co.truoffers.business.ui.ScreenModel
import uk.co.truoffers.business.ui.components.AskSheet
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.CodeField
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.Switch
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

/** A code by text at every sign-in, the password, and closing the account. */
class SecurityModel(private val app: AppContainer) : ScreenModel() {
    private val _sent = MutableStateFlow<CodeSentDto?>(null)

    /** A code is on its way to the number they typed */
    val sent: StateFlow<CodeSentDto?> = _sent.asStateFlow()

    fun send(phone: String) = act("send") { _sent.value = apiCall { app.api.startSmsCodes(PhoneBody(phone.trim())) } }

    fun turnOn(code: String, onWrong: () -> Unit) = act("on", { onWrong(); false }) {
        apiCall { app.api.enableSmsCodes(CodeBody(code)) }
        app.session.refresh()
        _sent.value = null
        say("On. We’ll text you a code when you sign in.")
    }

    fun turnOff(password: String) = act("off") {
        apiCall { app.api.disableSmsCodes(PasswordBody(password.ifEmpty { null })) }
        app.session.refresh()
        say("Codes by text are off")
    }

    fun startOver() {
        _sent.value = null
    }

    fun newPassword() = act("password") {
        val email = app.session.user.value?.email ?: return@act
        apiCall { app.api.forgotPassword(EmailBody(email)) }
        say("We emailed you a link")
    }

    fun close(password: String) = act("close") {
        // This phone stops getting alerts while the session still works
        apiCall { app.api.closeAccount(CloseAccountBody(password.ifEmpty { null })) }
        bestEffort { app.session.signOut() }
    }
}

@Composable
fun SecurityScreen(nav: Nav) {
    val app = LocalApp.current
    val user = app.session.user.collectAsStateWithLifecycle().value ?: return
    val subscription = app.shops.current.collectAsStateWithLifecycle().value?.takeIf { it.isOwner }?.plan?.subscription
    val model = screenModel { SecurityModel(it) }
    val busy = model.listen()
    val sent by model.sent.collectAsStateWithLifecycle()
    val on = user.smsTwoFactor?.enabled == true
    var phone by rememberSaveable { mutableStateOf("") }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    var code by rememberSaveable { mutableStateOf("") }
    var asking by rememberSaveable { mutableStateOf<String?>(null) }

    fun send() {
        if (looksLikePhone(phone)) model.send(phone) else problem = "Type your mobile number, like 07700 900123"
    }
    fun check() = model.turnOn(code) { code = "" }

    Page(
        "Lock it down.",
        nav::back,
        bottom = when {
            on -> null
            sent != null -> ({ BigButton("Turn it on", ::check, enabled = code.length == 6, busy = busy == "on") })
            else -> ({ BigButton("Text me a code", ::send, busy = busy == "send") })
        },
    ) {
        Panel(background = Tone.Mint) {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Text me a code", style = Type.Bold18)
                    Text(if (on) "On${user.smsTwoFactor.phoneHint?.let { ", to $it" }.orEmpty()}" else "Off", style = Type.Text14)
                }
                Switch(on, "Text me a code", { if (on) asking = "off" else if (sent == null) send() }, enabled = busy == null)
            }
        }
        if (!on && sent == null) {
            Field(
                phone, { phone = it.take(20); problem = null }, label = "UK mobile number", placeholder = "07", error = problem,
                keyboard = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done), actions = KeyboardActions(onDone = { send() }),
            )
        }
        sent?.takeIf { !on }?.let { answer ->
            Text("Type the 6-digit code we sent to ${answer.phoneHint ?: "your mobile"}.", style = Type.Text15)
            CodeField(code, { typed -> code = typed; if (typed.length == 6) check() }, enabled = busy != "on")
            TextLink("Use another number", { model.startOver(); code = "" })
            TestCode(answer.devCode)
        }
        Text("We text a 6-digit code after your password. Nobody gets in without your phone.", style = Type.Text15)
        Spacer(Modifier.height(4.dp))
        Column {
            SettingRow("Change my password", enabled = busy == null, onClick = { asking = "password" })
            SettingRow("Close my account", color = Tone.Danger, divider = false, enabled = busy == null, onClick = { asking = "close" })
        }
    }

    when (asking) {
        "off" -> PasswordSheet("Turn off the codes?", "Your password alone will be enough to sign in.", "Turn them off", { model.turnOff(it) }, { asking = null })
        "password" -> AskSheet("Change your password", "We’ll email a link to ${user.email}. Open it to pick a new one.", "Email me the link", model::newPassword, { asking = null })
        "close" -> PasswordSheet("Close your account?", "We delete your name, email and sign-in for good. Your takeaway’s page stays on TruOffers.", "Close it for good", { model.close(it) }, { asking = null }) {
            if (subscription?.paid == true && !subscription.cancelAtPeriodEnd) Notice("Cancel your plan first", body = "Or your card keeps being charged.", onClick = { asking = null; nav.go(PlanRoute) })
        }
    }
}

/** Asks for the password before something only they should do. An account made with Google has none. */
@Composable
private fun PasswordSheet(title: String, body: String, yes: String, onYes: (String) -> Unit, onClose: () -> Unit, above: @Composable () -> Unit = {}) {
    // Not saved with the screen: a password never goes to disk
    var password by remember { mutableStateOf("") }
    Sheet(title, onClose, body) {
        above()
        Field(password, { password = it.take(200) }, label = "Your password", hint = "You sign in with Google? Leave this empty.", transform = PasswordVisualTransformation(), keyboard = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done))
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            BigButton(yes, { onYes(password); onClose() }, look = ButtonLook.DANGER)
            BigButton("Not now", onClose)
        }
    }
}
