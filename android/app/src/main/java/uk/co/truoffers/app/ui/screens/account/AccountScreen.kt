package uk.co.truoffers.app.ui.screens.account

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import uk.co.truoffers.app.R
import uk.co.truoffers.app.ui.components.TabHeader
import uk.co.truoffers.app.ui.theme.LocalTruColors
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.HelpOutline
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.DeleteForever
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.PrivacyTip
import androidx.compose.material.icons.rounded.Restaurant
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import uk.co.truoffers.app.BuildConfig
import uk.co.truoffers.app.core.orNull
import uk.co.truoffers.app.data.ThemeMode
import uk.co.truoffers.app.data.remote.ApiClient
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.push.NotificationChannels
import uk.co.truoffers.app.push.NotificationPresenter
import uk.co.truoffers.app.ui.AppNavigator
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.LocalSnackbar
import uk.co.truoffers.app.ui.components.External
import uk.co.truoffers.app.ui.components.SettingLinkRow
import uk.co.truoffers.app.ui.components.SettingsGroup

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AccountScreen(navigator: AppNavigator) {
    val container = LocalAppContainer.current
    val account by container.account.account.collectAsStateWithLifecycle()
    val location by container.preferences.location.collectAsStateWithLifecycle(initialValue = null)
    val prefs by container.preferences.searchPreferences.collectAsStateWithLifecycle(initialValue = uk.co.truoffers.app.data.SearchPreferences())
    val alerts by container.preferences.alerts.collectAsStateWithLifecycle(initialValue = uk.co.truoffers.app.data.AlertPreferences())
    val theme by container.preferences.theme.collectAsStateWithLifecycle(initialValue = ThemeMode.SYSTEM)
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbar = LocalSnackbar.current
    var confirmDelete by rememberSaveable { mutableStateOf(false) }
    var showLicences by rememberSaveable { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        TabHeader("Profile")
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            ProfileCard(account?.name, account?.email, onSignIn = { navigator.signIn() })

            SettingsGroup("Your offers") {
                SettingLinkRow("Your area", navigator::chooseLocation, subtitle = location?.label ?: "Not chosen yet", icon = Icons.Rounded.Place)
                SettingLinkRow(
                    "Tastes and distance",
                    navigator::preferences,
                    subtitle = buildString {
                        append(if (prefs.cuisines.isEmpty()) "Every cuisine" else "${prefs.cuisines.size} favourite ${if (prefs.cuisines.size == 1) "cuisine" else "cuisines"}")
                        append(" · up to ${prefs.radiusMiles} miles")
                    },
                    icon = Icons.Rounded.Restaurant,
                )
                SettingLinkRow(
                    "Notifications",
                    navigator::notificationSettings,
                    subtitle = when {
                        alerts.nearby && alerts.followed -> "Nearby offers and takeaways you follow"
                        alerts.nearby -> "Nearby offers"
                        alerts.followed -> "Takeaways you follow"
                        else -> "Off"
                    },
                    icon = Icons.Rounded.Notifications,
                )
            }

            SettingsGroup("Appearance") {
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
                    val modes = listOf(ThemeMode.SYSTEM to "Device", ThemeMode.LIGHT to "Light", ThemeMode.DARK to "Dark")
                    modes.forEachIndexed { index, (mode, label) ->
                        SegmentedButton(
                            selected = theme == mode,
                            onClick = { scope.launch { container.preferences.setTheme(mode) } },
                            shape = SegmentedButtonDefaults.itemShape(index, modes.size),
                        ) { Text(label) }
                    }
                }
            }

            SettingsGroup("About") {
                SettingLinkRow("Help", { External.openWeb(context, ApiClient.siteUrl("/help")) }, icon = Icons.AutoMirrored.Rounded.HelpOutline)
                SettingLinkRow("Privacy policy", { External.openWeb(context, ApiClient.siteUrl("/privacy")) }, icon = Icons.Rounded.PrivacyTip)
                SettingLinkRow("Terms", { External.openWeb(context, ApiClient.siteUrl("/terms")) }, icon = Icons.Rounded.Description)
                SettingLinkRow("Open-source licences", { showLicences = true }, icon = Icons.Rounded.Code)
            }

            if (account != null) {
                SettingsGroup(null) {
                    SettingLinkRow("Sign out", { scope.launch { container.account.signOut(); snackbar.showSnackbar("Signed out") } }, icon = Icons.AutoMirrored.Rounded.Logout, showChevron = false)
                    SettingLinkRow(
                        "Delete account",
                        { confirmDelete = true },
                        subtitle = "Removes your account, saved offers and follows",
                        icon = Icons.Rounded.DeleteForever,
                        titleColor = MaterialTheme.colorScheme.error,
                        showChevron = false,
                    )
                }
            }

            if (BuildConfig.DEBUG) {
                SettingsGroup("Developer (debug builds only)") {
                    SettingLinkRow(
                        "Show a test notification",
                        {
                            scope.launch {
                                val here = container.preferences.location.first()
                                val offer = here?.let { orNull { container.offers.search(it, prefs, null, limit = 1).offers.firstOrNull() } }
                                NotificationPresenter.show(
                                    context,
                                    title = offer?.let { "${it.displayLabel} at ${it.takeaway?.name}" } ?: "Test notification",
                                    body = offer?.title ?: "Choose an area first to get a real offer here.",
                                    channel = NotificationChannels.NEARBY,
                                    data = offer?.let { mapOf("type" to "offer", "offerId" to it.id) } ?: emptyMap(),
                                    tag = "test",
                                )
                            }
                        },
                        subtitle = "Uses the same code as a real push; tap it to test opening the offer",
                        icon = Icons.Rounded.NotificationsActive,
                    )
                    SettingLinkRow(
                        "Register this phone with a test ID",
                        {
                            scope.launch {
                                val message = try {
                                    container.push.sync(registeredId = "debugTestPhone0000001")
                                    "Sent this phone's settings to the API as debugTestPhone0000001"
                                } catch (e: Exception) {
                                    if (e is kotlinx.coroutines.CancellationException) throw e
                                    uk.co.truoffers.app.data.remote.ApiErrors.from(e).message
                                }
                                snackbar.showSnackbar(message)
                            }
                        },
                        subtitle = "Without Firebase there's no installation ID: this checks the API side of push",
                        icon = Icons.Rounded.NotificationsActive,
                    )
                }
            }

            Text(
                "TruOffers ${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.align(Alignment.CenterHorizontally).padding(vertical = 8.dp),
            )
            Spacer(Modifier.height(8.dp))
        }
    }

    if (confirmDelete) {
        var deleting by rememberSaveable { mutableStateOf(false) }
        var deleteError by rememberSaveable { mutableStateOf<String?>(null) }
        DeleteAccountDialog(
            busy = deleting,
            error = deleteError,
            onDismiss = { if (!deleting) confirmDelete = false },
            onConfirm = {
                deleting = true
                deleteError = null
                scope.launch {
                    try {
                        container.account.deleteAccount()
                        confirmDelete = false
                        snackbar.showSnackbar("Your account has been deleted")
                    } catch (e: ApiException) {
                        // Shown in the dialog: a snackbar would sit behind it
                        deleteError = e.message
                    } finally {
                        deleting = false
                    }
                }
            },
        )
    }
    if (showLicences) {
        AlertDialog(
            onDismissRequest = { showLicences = false },
            confirmButton = { TextButton(onClick = { showLicences = false }) { Text("Close") } },
            title = { Text("Open-source licences") },
            text = {
                val text = androidx.compose.runtime.remember {
                    orNull { context.assets.open("licenses/Inter-OFL.txt").bufferedReader().use { it.readText() } } ?: ""
                }
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text("Inter typeface", style = MaterialTheme.typography.titleSmall)
                    Text(text, style = MaterialTheme.typography.bodySmall)
                    Spacer(Modifier.height(12.dp))
                    Text(
                        "This app also uses AndroidX, Jetpack Compose, Kotlin, OkHttp, Retrofit, Coil and Firebase Cloud Messaging, under the Apache License 2.0.",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            },
        )
    }
}

@Composable
private fun ProfileCard(name: String?, email: String?, onSignIn: () -> Unit) {
    val tru = LocalTruColors.current
    Surface(shape = RoundedCornerShape(24.dp), color = tru.tint, contentColor = MaterialTheme.colorScheme.onSurface, modifier = Modifier.fillMaxWidth()) {
        if (name != null && email != null) {
            val initials = name.split(' ').filter { it.firstOrNull()?.isLetterOrDigit() == true }.take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "?" }
            Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primary, modifier = Modifier.size(60.dp)) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(initials, style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onPrimary)
                    }
                }
                Column(Modifier.weight(1f)) {
                    Text(name, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(email, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        } else {
            Row(Modifier.padding(start = 20.dp, top = 18.dp, bottom = 18.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Get more from TruOffers", style = MaterialTheme.typography.titleLarge)
                    Text(
                        "Sign in to save offers, follow takeaways and hear the moment they post a new deal.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(6.dp))
                    Button(
                        onClick = onSignIn,
                        modifier = Modifier.heightIn(min = 48.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = tru.cta, contentColor = tru.onCta),
                    ) { Text("Sign in", style = MaterialTheme.typography.titleSmall) }
                }
                Image(painterResource(R.drawable.cuisine_burger), null, Modifier.size(96.dp))
            }
        }
    }
}

/** Typing DELETE, as on the website (passwordless accounts confirm this way). */
@Composable
private fun DeleteAccountDialog(busy: Boolean, error: String?, onDismiss: () -> Unit, onConfirm: () -> Unit) {
    var typed by rememberSaveable { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        icon = { androidx.compose.material3.Icon(Icons.Rounded.DeleteForever, null) },
        title = { Text("Delete your account?") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Your account, saved offers and followed takeaways will be deleted. This can't be undone.")
                OutlinedTextField(value = typed, onValueChange = { typed = it }, label = { Text("Type DELETE to confirm") }, singleLine = true, enabled = !busy)
                if (error != null) Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
            }
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                enabled = typed.trim() == "DELETE" && !busy,
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error, contentColor = MaterialTheme.colorScheme.onError),
            ) { Text(if (busy) "Deleting…" else "Delete account") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
