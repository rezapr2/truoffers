package uk.co.truoffers.business.ui.screens

import android.content.Context
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.BuildConfig
import uk.co.truoffers.business.core.orNull
import uk.co.truoffers.business.data.SignInStep
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.EmailBody
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.ConfirmEmailRoute
import uk.co.truoffers.business.ui.CreateAccountRoute
import uk.co.truoffers.business.ui.FindShopRoute
import uk.co.truoffers.business.ui.ForgotPasswordRoute
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.ScreenModel
import uk.co.truoffers.business.ui.SignInCodeRoute
import uk.co.truoffers.business.ui.SignInRoute
import uk.co.truoffers.business.ui.TodayRoute
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.CodeField
import uk.co.truoffers.business.ui.components.Failed
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.PercentMark
import uk.co.truoffers.business.ui.components.StatusBar
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.TickRow
import uk.co.truoffers.business.ui.components.Waiting
import uk.co.truoffers.business.ui.components.bottomSpace
import uk.co.truoffers.business.ui.components.topSpace
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

private val EMAIL = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$")
internal fun isEmail(text: String) = EMAIL.matches(text.trim())

/** Signing in and making an account: both end at a session, or at a code to type. */
class AccountModel(private val app: AppContainer) : ScreenModel() {
    private val _problem = MutableStateFlow<String?>(null)
    val problem: StateFlow<String?> = _problem.asStateFlow()
    private val _google = MutableStateFlow(false)

    /** Whether "Google" can work: this build has the client id, and the API takes it. */
    val google: StateFlow<Boolean> = _google.asStateFlow()

    suspend fun checkGoogle() {
        if (BuildConfig.GOOGLE_CLIENT_ID.isNotEmpty()) _google.value = orNull { app.api.providers().google } == true
    }

    fun clearProblem() {
        _problem.value = null
    }

    fun signIn(email: String, password: String, nav: Nav) {
        if (!isEmail(email)) return complain("Type the email you signed up with")
        if (password.isEmpty()) return complain("Type your password")
        enter("signIn", nav) { app.session.signIn(email, password) }
    }

    fun register(name: String, email: String, password: String, news: Boolean, nav: Nav) {
        when {
            name.trim().length < 2 -> complain("Add your name")
            !isEmail(email) -> complain("Check the email address")
            password.length < 8 -> complain("Use at least 8 characters for the password")
            else -> enter("register", nav) { app.session.register(name, email, password, news) }
        }
    }

    fun google(context: Context, nav: Nav) = enter("google", nav) {
        val option = GetSignInWithGoogleOption.Builder(BuildConfig.GOOGLE_CLIENT_ID).build()
        val credential = try {
            CredentialManager.create(context).getCredential(context, GetCredentialRequest.Builder().addCredentialOption(option).build()).credential
        } catch (_: GetCredentialCancellationException) {
            return@enter null
        } catch (_: NoCredentialException) {
            throw ApiException(ApiException.UNKNOWN, "There’s no Google account on this phone. Use your email and password.")
        } catch (_: GetCredentialException) {
            throw ApiException(ApiException.UNKNOWN, "Google sign-in didn’t work on this phone. Use your email and password.")
        }
        val token = try {
            if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) GoogleIdTokenCredential.createFrom(credential.data).idToken else null
        } catch (_: GoogleIdTokenParsingException) {
            null
        } ?: throw ApiException(ApiException.UNKNOWN, "Google sign-in didn’t work. Use your email and password.")
        app.session.signInWithGoogle(token)
    }

    private fun complain(text: String) {
        _problem.value = text
    }

    private fun enter(name: String, nav: Nav, step: suspend () -> SignInStep?) = act(name, { _problem.value = it.message; true }) {
        _problem.value = null
        when (val result = step()) {
            null -> Unit
            SignInStep.Done -> nav.restart()
            is SignInStep.TextedCode -> nav.go(SignInCodeRoute(result.challengeToken, result.phoneHint, result.devCode))
        }
    }
}

@Composable
fun SignInScreen(nav: Nav) {
    val model = screenModel { AccountModel(it) }
    val busy = model.listen()
    val problem by model.problem.collectAsStateWithLifecycle()
    val google by model.google.collectAsStateWithLifecycle()
    val activity = LocalActivity.current
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var shown by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(model) { model.checkGoogle() }
    StatusBar(light = true)

    BoxWithConstraints(Modifier.fillMaxSize().background(Tone.Green).clipToBounds()) {
        val whole = maxHeight
        Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState())) {
            Box(Modifier.fillMaxWidth().heightIn(min = whole)) {
                PercentMark(360.dp, Tone.Yellow, Tone.White, Modifier.offset(x = 92.dp, y = (-64).dp))
                Column(Modifier.align(Alignment.BottomStart).padding(start = 24.dp, end = 24.dp, top = 290.dp, bottom = bottomSpace()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    BigText("More orders, straight to you.", style = Type.H40, color = Tone.White, modifier = Modifier.semantics { heading() })
                    Text("TruOffers for Business", style = Type.Mid16, color = Tone.OnGreenQuiet, modifier = Modifier.padding(bottom = 8.dp))
                    Field(
                        email,
                        { email = it.trim(); model.clearProblem() },
                        label = "Work email",
                        placeholder = "you@yourtakeaway.co.uk",
                        background = Tone.White,
                        labelColor = Tone.OnGreenQuiet,
                        keyboard = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                        modifier = Modifier.semantics { contentType = ContentType.Username + ContentType.EmailAddress },
                    )
                    Field(
                        password,
                        { password = it; model.clearProblem() },
                        label = "Password",
                        placeholder = "Your password",
                        background = Tone.White,
                        labelColor = Tone.OnGreenQuiet,
                        error = problem,
                        transform = if (shown) VisualTransformation.None else PasswordVisualTransformation(),
                        keyboard = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                        actions = KeyboardActions(onGo = { model.signIn(email, password, nav) }),
                        trailing = { if (password.isNotEmpty()) TextLink(if (shown) "Hide" else "Show", { shown = !shown }, style = Type.Mid14) },
                        modifier = Modifier.semantics { contentType = ContentType.Password },
                    )
                    BigButton("Sign in", { model.signIn(email, password, nav) }, look = ButtonLook.YELLOW, busy = busy == "signIn")
                    if (google && activity != null) BigButton("Continue with Google", { model.google(activity, nav) }, look = ButtonLook.WHITE, busy = busy == "google", height = 48.dp)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        TextLink("Forgot password", { nav.go(ForgotPasswordRoute(email)) }, color = Tone.White, style = Type.Mid14)
                        TextLink("Add my takeaway", { nav.go(FindShopRoute()) }, color = Tone.Yellow, style = Type.Bold14)
                    }
                }
            }
        }
    }
}

class CodeModel(private val app: AppContainer, private val challenge: String) : ScreenModel() {
    private val _wrong = MutableStateFlow<String?>(null)
    val wrong: StateFlow<String?> = _wrong.asStateFlow()
    private val _devCode = MutableStateFlow<String?>(null)
    val devCode: StateFlow<String?> = _devCode.asStateFlow()

    fun clear() {
        _wrong.value = null
    }

    fun verify(code: String, nav: Nav, onWrong: () -> Unit) = act("verify", { _wrong.value = it.message; onWrong(); true }) {
        if (app.session.verifyCode(challenge, code) == SignInStep.Done) nav.restart()
    }

    fun resend() = act("resend") {
        _devCode.value = app.session.resendCode(challenge).devCode
        say("We sent a new code")
    }
}

private const val RESEND_AFTER = 30

@Composable
fun SignInCodeScreen(nav: Nav, route: SignInCodeRoute) {
    val model = screenModel(route.challenge) { CodeModel(it, route.challenge) }
    val busy = model.listen()
    val wrong by model.wrong.collectAsStateWithLifecycle()
    val newDevCode by model.devCode.collectAsStateWithLifecycle()
    var code by rememberSaveable { mutableStateOf("") }
    var wait by rememberSaveable { mutableIntStateOf(RESEND_AFTER) }
    LaunchedEffect(wait) {
        if (wait > 0) {
            delay(1000)
            wait--
        }
    }
    fun check() = model.verify(code, nav) { code = "" }
    Page(
        "Check your texts.",
        nav::back,
        subtitle = "We sent a 6-digit code to ${route.phoneHint?.let { "the mobile $it" } ?: "your mobile"}.",
        bottom = { BigButton("Continue", ::check, enabled = code.length == 6, busy = busy == "verify") },
    ) {
        CodeField(code, { typed ->
            code = typed
            model.clear()
            if (typed.length == 6) check()
        }, enabled = busy != "verify")
        if (wrong != null) Text(wrong.orEmpty(), style = Type.Mid15, color = Tone.Danger)
        if (wait > 0) {
            Text("Send it again in 0:${wait.toString().padStart(2, '0')}", style = Type.Mid15, color = Tone.Quiet)
        } else {
            TextLink("Send it again", { model.resend(); wait = RESEND_AFTER }, enabled = busy == null)
        }
        TestCode(newDevCode ?: route.devCode)
    }
}

/** Against a local API the code isn't texted to anyone: development builds show it. */
@Composable
internal fun TestCode(code: String?) {
    if (BuildConfig.DEBUG && code != null) Notice("Test code: $code", background = Tone.Paper)
}

class ForgotModel(private val app: AppContainer) : ScreenModel() {
    private val _sentTo = MutableStateFlow<String?>(null)
    val sentTo: StateFlow<String?> = _sentTo.asStateFlow()

    fun send(email: String) = act("send") {
        apiCall { app.api.forgotPassword(EmailBody(email.trim())) }
        _sentTo.value = email.trim()
    }
}

@Composable
fun ForgotPasswordScreen(nav: Nav, startEmail: String) {
    val model = screenModel { ForgotModel(it) }
    val busy = model.listen()
    val sentTo by model.sentTo.collectAsStateWithLifecycle()
    var email by rememberSaveable { mutableStateOf(startEmail) }
    Page(
        if (sentTo == null) "Forgot it? No problem." else "Check your email.",
        nav::back,
        subtitle = if (sentTo == null) "We’ll email you a link to set a new password." else "If $sentTo has an account, a link to set a new password is on its way.",
        bottom = {
            if (sentTo == null) BigButton("Send the link", { model.send(email) }, enabled = isEmail(email), busy = busy == "send")
            else BigButton("Back to sign in", nav::back)
        },
    ) {
        if (sentTo == null) {
            Field(email, { email = it.trim() }, label = "Work email", placeholder = "you@yourtakeaway.co.uk", keyboard = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Done))
        }
    }
}

@Composable
fun CreateAccountScreen(nav: Nav) {
    val app = LocalApp.current
    val model = screenModel { AccountModel(it) }
    val busy = model.listen()
    val problem by model.problem.collectAsStateWithLifecycle()
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var shown by rememberSaveable { mutableStateOf(false) }
    var news by rememberSaveable { mutableStateOf(false) }
    var shop by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { shop = app.shops.pendingClaim()?.name }
    Page(
        "Now, who are you?",
        nav::back,
        subtitle = shop?.let { "Make an account to run $it." } ?: "Make an account to run your takeaway.",
        gap = 18.dp,
        bottom = {
            BigButton("Create my account", { model.register(name, email, password, news, nav) }, busy = busy == "register")
            TextLink("I have an account already", { nav.go(SignInRoute) }, Modifier.align(Alignment.CenterHorizontally))
        },
    ) {
        Field(name, { name = it.take(80); model.clearProblem() }, label = "Your name", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next), modifier = Modifier.semantics { contentType = ContentType.PersonFullName })
        Field(email, { email = it.trim(); model.clearProblem() }, label = "Work email", placeholder = "you@yourtakeaway.co.uk", keyboard = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next), modifier = Modifier.semantics { contentType = ContentType.NewUsername + ContentType.EmailAddress })
        Field(
            password,
            { password = it.take(72); model.clearProblem() },
            label = "Password",
            hint = "At least 8 characters",
            error = problem,
            transform = if (shown) VisualTransformation.None else PasswordVisualTransformation(),
            keyboard = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            trailing = { if (password.isNotEmpty()) TextLink(if (shown) "Hide" else "Show", { shown = !shown }, style = Type.Mid14) },
            modifier = Modifier.semantics { contentType = ContentType.NewPassword },
        )
        TickRow("Email me tips and news from TruOffers", news, { news = it })
        Column {
            Text("By creating an account you agree to our terms and privacy policy.", style = Type.Text13)
            Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                TextLink("Terms", { nav.web("/terms") }, style = Type.Bold14)
                TextLink("Privacy policy", { nav.web("/privacy") }, style = Type.Bold14)
            }
        }
    }
}

class ConfirmEmailModel(private val app: AppContainer) : ScreenModel() {
    /** [asked]: they pressed the button, rather than coming back to the app. */
    fun check(asked: Boolean, nav: Nav) = act(if (asked) "check" else "look", { !asked }) {
        app.session.refresh()
        if (app.session.user.value?.emailVerified == true) nav.restart()
        else if (asked) say("Not confirmed yet. Tap the link in the email first.")
    }

    fun resend() = act("resend") {
        apiCall { app.api.resendEmailCheck() }
        say("We sent it again")
    }

    fun signOut() = act("signOut") { app.session.signOut() }
}

/** The API starts a claim only for a confirmed email. */
@Composable
fun ConfirmEmailScreen(nav: Nav) {
    val app = LocalApp.current
    val model = screenModel { ConfirmEmailModel(it) }
    val busy = model.listen()
    val user by app.session.user.collectAsStateWithLifecycle()
    LifecycleResumeEffect(model) {
        model.check(asked = false, nav)
        onPauseOrDispose { }
    }
    Page(
        "Check your email.",
        onBack = null,
        subtitle = "We sent a link to ${user?.email.orEmpty()}. Tap it, then come back here.",
        bottom = {
            BigButton("I’ve tapped it", { model.check(asked = true, nav) }, busy = busy == "check")
            BigButton("Send it again", model::resend, look = ButtonLook.PAPER, busy = busy == "resend", height = 48.dp)
        },
    ) {
        Text("Can’t see it? Look in your junk folder.", style = Type.Text15)
        TextLink("Use another email", model::signOut)
    }
}

/**
 * Finds out where someone who is signed in belongs: on with a claim they chose, to finding their takeaway, or to work.
 * [stay]: a screen of theirs is coming back after Android closed the app, and only needs the takeaway loaded.
 */
@Composable
fun OpeningScreen(nav: Nav, stay: Boolean = false) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var problem by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(attempt) {
        problem = null
        try {
            app.shops.load()
            val pending = app.shops.pendingClaim()
            val none = app.shops.current.value == null
            when {
                stay && !none -> Unit
                pending != null && app.session.user.value?.emailVerified != true -> nav.restart(ConfirmEmailRoute)
                // The next screen starts the claim, and can show what stands in its way
                pending != null || none -> nav.restart(FindShopRoute(start = true))
                else -> nav.restart(TodayRoute)
            }
        } catch (e: ApiException) {
            problem = e.message
        }
    }
    StatusBar(light = false)
    Column(Modifier.fillMaxSize().padding(start = 24.dp, end = 24.dp, top = topSpace()), verticalArrangement = Arrangement.Center) {
        val message = problem
        if (message == null) {
            Waiting()
        } else {
            Failed(message, { attempt++ })
            TextLink("Log out", { scope.launch { app.session.signOut() } }, Modifier.align(Alignment.CenterHorizontally).padding(top = 8.dp), color = Tone.Danger)
        }
        Spacer(Modifier.padding(bottom = bottomSpace()))
    }
}
