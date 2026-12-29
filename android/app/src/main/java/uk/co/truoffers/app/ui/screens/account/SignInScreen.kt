package uk.co.truoffers.app.ui.screens.account

import uk.co.truoffers.app.ui.components.ScreenHeader
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.draw.alpha
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.MarkEmailRead
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import uk.co.truoffers.app.data.remote.ApiClient
import uk.co.truoffers.app.ui.LocalSnackbar
import uk.co.truoffers.app.ui.LocalUiScope
import uk.co.truoffers.app.ui.appViewModel
import uk.co.truoffers.app.ui.components.DealsPostcodeField
import uk.co.truoffers.app.ui.components.External

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SignInScreen(reason: String?, onDone: () -> Unit, onBack: () -> Unit) {
    val vm = appViewModel { SignInViewModel(it.account) { it.preferences.location.first()?.let { at -> at.postcode ?: at.area } } }
    val snackbar = LocalSnackbar.current
    val uiScope = LocalUiScope.current
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(vm) {
        vm.done.collect { message ->
            onDone()
            if (message != null) uiScope.launch { snackbar.showSnackbar(message) }
        }
    }

    Scaffold(
        topBar = { ScreenHeader("", onBack = { if (state.step == SignInState.Step.CODE) vm.changeEmail() else onBack() }) },
        containerColor = MaterialTheme.colorScheme.surface,
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp)) {
            AnimatedContent(targetState = state.step, label = "step") { step ->
                when (step) {
                    SignInState.Step.EMAIL -> EmailStep(reason, state, vm)
                    SignInState.Step.CODE -> CodeStep(state, vm)
                }
            }
        }
    }
}

@Composable
private fun Badge(icon: androidx.compose.ui.graphics.vector.ImageVector) {
    Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.size(64.dp)) {
        Box(contentAlignment = Alignment.Center) { Icon(icon, null, tint = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.size(30.dp)) }
    }
}

@Composable
private fun EmailStep(reason: String?, state: SignInState, vm: SignInViewModel) {
    val context = LocalContext.current
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Badge(Icons.Rounded.Email)
        Text(
            when (reason) {
                "save" -> "Sign in to save offers"
                "follow" -> "Sign in to follow takeaways"
                else -> "Sign in to TruOffers"
            },
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            "Save offers for later, follow your favourite takeaways and hear when they post new deals. No password: we'll email you a code.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        OutlinedTextField(
            value = state.email,
            onValueChange = vm::onEmail,
            label = { Text("Email address") },
            singleLine = true,
            isError = state.error != null,
            supportingText = state.error?.let { { Text(it, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) } },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Send),
            keyboardActions = KeyboardActions(onSend = { vm.sendCode() }),
            shape = MaterialTheme.shapes.large,
            modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics { contentType = ContentType.EmailAddress },
        )
        Row(
            Modifier.fillMaxWidth().toggleable(value = state.marketing, role = Role.Checkbox, onValueChange = vm::onMarketing),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(checked = state.marketing, onCheckedChange = null)
            Spacer(Modifier.size(12.dp))
            Text("Email me offers and news (optional)", style = MaterialTheme.typography.bodyMedium)
        }
        state.dealsQuestion?.let { asked ->
            Row(
                Modifier.fillMaxWidth().toggleable(value = state.deals, role = Role.Checkbox, onValueChange = vm::onDeals),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Checkbox(checked = state.deals, onCheckedChange = null)
                Spacer(Modifier.size(12.dp))
                Column {
                    Text(asked.question, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                    Text(asked.details, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (state.deals) DealsPostcodeField(state.postcode, vm::onPostcode)
        }
        Button(onClick = vm::sendCode, enabled = !state.busy, modifier = Modifier.fillMaxWidth().height(56.dp)) {
            if (state.busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
            else Text("Email me a code", style = MaterialTheme.typography.titleMedium)
        }
        Text(
            "By continuing you agree to our terms and privacy policy.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { External.openWeb(context, ApiClient.siteUrl("/terms")) }) { Text("Terms") }
            TextButton(onClick = { External.openWeb(context, ApiClient.siteUrl("/privacy")) }) { Text("Privacy policy") }
        }
    }
}

@Composable
private fun CodeStep(state: SignInState, vm: SignInViewModel) {
    val focus = remember { FocusRequester() }
    // Focus on arrival, and again after a wrong code so the next try can be typed straight away
    LaunchedEffect(state.error) { focus.requestFocus() }
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Badge(Icons.Rounded.MarkEmailRead)
        Text("Check your email", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() })
        Text(
            "We sent a 6-digit code to ${state.email}. It works for a few minutes.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        // Never disabled while checking: a disabled field drops the keyboard focus (the ViewModel ignores input meanwhile)
        CodeBoxes(state.code, vm::onCode, enabled = true, isError = state.error != null, modifier = Modifier.focusRequester(focus))
        AnimatedVisibility(state.error != null) {
            Text(state.error.orEmpty(), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        }
        if (state.busy) Row(verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            Spacer(Modifier.size(12.dp))
            Text("Signing you in…")
        }
        state.devCode?.let {
            Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.secondaryContainer) {
                Text("Development build: your code is $it", modifier = Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = vm::resend, enabled = state.resendIn == 0 && !state.busy) {
                Text(if (state.resendIn > 0) "Send a new code in ${state.resendIn}s" else "Send a new code")
            }
            TextButton(onClick = vm::changeEmail) { Text("Use a different email") }
        }
    }
}

/** Six boxes for the code; typing or pasting fills them (digits only), and the sixth digit signs in. */
@Composable
private fun CodeBoxes(code: String, onChange: (String) -> Unit, enabled: Boolean, isError: Boolean, modifier: Modifier = Modifier) {
    val field = rememberTextFieldState(code)
    // The screen's state can clear the code (a wrong one): mirror that into the field
    LaunchedEffect(code) { if (field.text.toString() != code) field.setTextAndPlaceCursorAtEnd(code) }
    LaunchedEffect(field) { snapshotFlow { field.text.toString() }.collect { if (it != code) onChange(it) } }
    BasicTextField(
        state = field,
        enabled = enabled,
        inputTransformation = {
            val digits = asCharSequence().filter { it.isDigit() }.take(6).toString()
            if (digits != asCharSequence().toString()) replace(0, length, digits)
        },
        lineLimits = TextFieldLineLimits.SingleLine,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
        modifier = modifier.semantics {
            contentDescription = "Six-digit code, ${code.length} of 6 entered"
            contentType = ContentType.SmsOtpCode
        },
        decorator = { innerTextField ->
            Box {
                // The real field stays in place (input, paste, cursor) but out of sight behind the boxes
                Box(Modifier.alpha(0f)) { innerTextField() }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    repeat(6) { index ->
                        val char = code.getOrNull(index)
                        val active = index == code.length && enabled
                        val color = when {
                            isError -> MaterialTheme.colorScheme.error
                            active -> MaterialTheme.colorScheme.primary
                            else -> MaterialTheme.colorScheme.outline
                        }
                        Box(
                            Modifier.weight(1f).height(60.dp).border(if (active) 2.dp else 1.dp, color, MaterialTheme.shapes.medium),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(char?.toString() ?: "", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                        }
                    }
                }
            }
        },
    )
}
