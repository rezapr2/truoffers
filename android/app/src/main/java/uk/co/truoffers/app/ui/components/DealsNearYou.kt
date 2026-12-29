package uk.co.truoffers.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.LocalOffer
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import uk.co.truoffers.app.core.Postcodes
import uk.co.truoffers.app.core.orNull
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.remote.DealsQuestionDto
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.LocalSnackbar

/**
 * Consent to deals that takeaways nearby pay to send ("Quiet-day alert"). Its own choice, off until turned on, and kept
 * on the account, so it is the same on the website. "Near" is the account's postcode, asked for when there isn't one.
 */
@Composable
fun DealsNearYouSetting(onSignIn: () -> Unit) {
    val container = LocalAppContainer.current
    val account by container.account.account.collectAsStateWithLifecycle()
    val snackbar = LocalSnackbar.current
    val scope = rememberCoroutineScope()
    var asked by remember { mutableStateOf<DealsQuestionDto?>(null) }
    var askingPostcode by rememberSaveable { mutableStateOf(false) }
    var postcode by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        asked = orNull { container.account.dealsQuestion() }
        if (postcode.isEmpty()) postcode = orNull { container.preferences.location.first()?.let { it.postcode ?: it.area } }.orEmpty()
    }
    val acc = account
    val on = acc?.localDeals == true
    val save: (suspend () -> Unit) -> Unit = { change ->
        scope.launch {
            busy = true
            try {
                change()
                askingPostcode = false
            } catch (e: ApiException) {
                // The question may have been reworded since the screen opened: show the one being asked now
                asked = orNull { container.account.dealsQuestion() } ?: asked
                snackbar.showSnackbar(e.message)
            } finally {
                busy = false
            }
        }
    }
    val turnOn: (String?) -> Unit = { at -> asked?.let { question -> save { container.account.turnOnDeals(question.wording, at) } } }

    SettingsGroup("Deals near you") {
        SettingToggleRow(
            asked?.question ?: "Alerts about deals near you",
            on,
            { yes ->
                when {
                    !yes -> save { container.account.turnOffDeals() }
                    acc?.postcode != null -> turnOn(null)
                    else -> askingPostcode = true
                }
            },
            subtitle = listOfNotNull(
                asked?.details ?: "We couldn’t load this just now. Check your connection.".takeIf { !on },
                acc?.postcode?.let { "“Near you” is around $it." },
            ).joinToString(" ").ifEmpty { null },
            icon = Icons.Rounded.LocalOffer,
            // Saying yes needs the question on screen; turning it off never does
            enabled = acc != null && !busy && (on || asked != null),
        )
        if (acc == null) {
            TextButton(onClick = onSignIn, modifier = Modifier.padding(start = 72.dp)) { Text("Sign in to turn this on") }
        } else if (askingPostcode && !on) {
            Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val submit = { if (Postcodes.isPostcodeOrDistrict(postcode)) turnOn(postcode) }
                DealsPostcodeField(postcode, { postcode = it }, onDone = submit)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = submit, enabled = !busy && Postcodes.isPostcodeOrDistrict(postcode)) { Text("Turn on deal alerts") }
                    TextButton(onClick = { askingPostcode = false }) { Text("Cancel") }
                }
            }
        }
    }
}

/** Where "near you" is. A district ("LS6") is enough. */
@Composable
fun DealsPostcodeField(value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, onDone: () -> Unit = {}) {
    val wrong = value.isNotBlank() && !Postcodes.isPostcodeOrDistrict(value)
    OutlinedTextField(
        value = value,
        onValueChange = { onChange(it.take(8).uppercase()) },
        label = { Text("Your postcode") },
        supportingText = { Text(if (wrong) "Enter a UK postcode, like LS6 1AA" else "So we know which takeaways are near you") },
        isError = wrong,
        singleLine = true,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        shape = MaterialTheme.shapes.large,
        modifier = modifier.fillMaxWidth(),
    )
}

/** On a deal opened from a paid alert: that it was promoted, why they got it, and a way to stop them. */
@Composable
fun PromotedNote(takeaway: String?, onSignIn: () -> Unit, modifier: Modifier = Modifier) {
    val container = LocalAppContainer.current
    val account by container.account.account.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var turnedOff by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.secondaryContainer, contentColor = MaterialTheme.colorScheme.onSecondaryContainer, modifier = modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 16.dp)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (!turnedOff) Text("Promoted", style = MaterialTheme.typography.titleSmall, modifier = Modifier.semantics { heading() })
            Text(
                error ?: if (turnedOff) {
                    "You won’t get alerts about deals near you any more. Takeaways you follow still reach you."
                } else {
                    "${takeaway ?: "This takeaway"} paid to send you this deal. You got it because you said yes to alerts about deals near you."
                },
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
            when {
                turnedOff -> Unit
                account == null -> TextButton(onClick = onSignIn) { Text("Sign in to turn them off") }
                account?.localDeals == true -> TextButton(
                    enabled = !busy,
                    onClick = {
                        scope.launch {
                            busy = true
                            error = null
                            try {
                                container.account.turnOffDeals()
                                turnedOff = true
                            } catch (e: ApiException) {
                                error = e.message
                            } finally {
                                busy = false
                            }
                        }
                    },
                ) { Text("Turn off these alerts") }
            }
        }
    }
}
