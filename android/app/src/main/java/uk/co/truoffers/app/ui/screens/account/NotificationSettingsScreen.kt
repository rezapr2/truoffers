package uk.co.truoffers.app.ui.screens.account

import uk.co.truoffers.app.ui.components.ScreenHeader
import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.NearMe
import androidx.compose.material.icons.rounded.NotificationsOff
import androidx.compose.material.icons.rounded.Storefront
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import uk.co.truoffers.app.BuildConfig
import uk.co.truoffers.app.data.AlertPreferences
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.ui.AppNavigator
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.LocalSnackbar
import uk.co.truoffers.app.ui.components.DealsNearYouSetting
import uk.co.truoffers.app.ui.components.SettingToggleRow
import uk.co.truoffers.app.ui.components.SettingsGroup
import uk.co.truoffers.app.ui.theme.LocalTruColors

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationSettingsScreen(navigator: AppNavigator) {
    val container = LocalAppContainer.current
    val alerts by container.preferences.alerts.collectAsStateWithLifecycle(initialValue = AlertPreferences())
    val account by container.account.account.collectAsStateWithLifecycle()
    val serverReady by container.push.serverReady.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbar = LocalSnackbar.current
    // Re-read when coming back from Android's settings
    var systemOn by remember { mutableStateOf(container.push.systemNotificationsEnabled()) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { systemOn = container.push.systemNotificationsEnabled() }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        systemOn = granted || container.push.systemNotificationsEnabled()
        if (!granted) openAppNotificationSettings(context)
    }
    val setAlerts: (AlertPreferences) -> Unit = { scope.launch { container.preferences.setAlerts(it) } }

    Scaffold(
        topBar = { ScreenHeader("Notifications", onBack = navigator::back) },
        containerColor = MaterialTheme.colorScheme.surface,
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            if (!systemOn) {
                val tru = LocalTruColors.current
                Surface(shape = MaterialTheme.shapes.large, color = tru.urgentContainer, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Icon(Icons.Rounded.NotificationsOff, null, tint = tru.onUrgentContainer)
                            Text("Notifications are off for TruOffers", style = MaterialTheme.typography.titleMedium, color = tru.onUrgentContainer)
                        }
                        Text("Turn them on to hear about new offers. You choose which ones below.", style = MaterialTheme.typography.bodyMedium, color = tru.onUrgentContainer)
                        Button(onClick = {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) permission.launch(Manifest.permission.POST_NOTIFICATIONS) else openAppNotificationSettings(context)
                        }) { Text("Turn on notifications") }
                    }
                }
            }
            if (!container.push.available || serverReady == false) {
                Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.secondaryContainer, modifier = Modifier.fillMaxWidth()) {
                    Text(
                        if (!container.push.available) {
                            if (BuildConfig.DEBUG) "Push isn't set up in this build (no google-services.json). Your choices are saved for when it is." else "Notifications aren't available on this phone."
                        } else {
                            "TruOffers is getting notifications ready. Your choices are saved and will apply as soon as they start."
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSecondaryContainer,
                        modifier = Modifier.padding(16.dp),
                    )
                }
            }

            SettingsGroup("Push notifications") {
                SettingToggleRow(
                    "New offers near you",
                    alerts.nearby,
                    { setAlerts(alerts.copy(nearby = it)) },
                    subtitle = "For your area and favourite cuisines. Up to 3 a day, never between 10pm and 9am.",
                    icon = Icons.Rounded.NearMe,
                    enabled = systemOn,
                )
                SettingToggleRow(
                    "Takeaways you follow",
                    alerts.followed && account != null,
                    { setAlerts(alerts.copy(followed = it)) },
                    subtitle = if (account == null) "Sign in and follow takeaways to hear about their new offers" else "When one posts a new offer",
                    icon = Icons.Rounded.Storefront,
                    enabled = systemOn && account != null,
                )
                if (account == null) {
                    TextButton(onClick = { navigator.signIn("follow") }, modifier = Modifier.padding(start = 72.dp)) { Text("Sign in") }
                }
            }

            // Not tied to this phone's notifications: without them, a deal comes by email
            DealsNearYouSetting(onSignIn = { navigator.signIn() })

            account?.let { acc ->
                SettingsGroup("Email") {
                    SettingToggleRow(
                        "Email me about followed takeaways",
                        acc.emailAlerts,
                        { on ->
                            scope.launch {
                                try {
                                    container.account.setEmailAlerts(on)
                                } catch (e: ApiException) {
                                    snackbar.showSnackbar(e.message)
                                }
                            }
                        },
                        subtitle = "Sent to ${acc.email}",
                        icon = Icons.Rounded.Email,
                    )
                }
            }
        }
    }
}

private fun openAppNotificationSettings(context: android.content.Context) {
    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
        context.startActivity(intent)
    } catch (_: Exception) {
        context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${context.packageName}".toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
