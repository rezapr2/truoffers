package uk.co.truoffers.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.MutableStateFlow
import uk.co.truoffers.app.data.ThemeMode
import uk.co.truoffers.app.push.NotificationTarget
import uk.co.truoffers.app.ui.TruOffersRoot
import uk.co.truoffers.app.ui.theme.TruOffersTheme

class MainActivity : ComponentActivity() {
    // Where a tapped notification wants to go, until the app has opened it
    private val pendingTarget = MutableStateFlow<NotificationTarget?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        val container = (application as TruOffersApp).container

        // Keep the splash until we know who is signed in and whether onboarding is done
        val onboarded = MutableStateFlow<Boolean?>(null)
        splash.setKeepOnScreenCondition { onboarded.value == null || !container.ready.value }

        if (savedInstanceState == null) pendingTarget.value = NotificationTarget.from(intent)

        setContent {
            val theme by container.preferences.theme.collectAsStateWithLifecycle(initialValue = ThemeMode.SYSTEM)
            val isOnboarded by container.preferences.onboarded.collectAsStateWithLifecycle(initialValue = null)
            val ready by container.ready.collectAsStateWithLifecycle()
            LaunchedEffect(isOnboarded) { onboarded.value = isOnboarded }

            val dark = when (theme) {
                ThemeMode.SYSTEM -> isSystemInDarkTheme()
                ThemeMode.LIGHT -> false
                ThemeMode.DARK -> true
            }
            LaunchedEffect(dark) {
                val scrim = Color.Transparent.toArgb()
                enableEdgeToEdge(
                    statusBarStyle = if (dark) SystemBarStyle.dark(scrim) else SystemBarStyle.light(scrim, scrim),
                    navigationBarStyle = if (dark) SystemBarStyle.dark(scrim) else SystemBarStyle.light(scrim, scrim),
                )
            }

            TruOffersTheme(darkTheme = dark) {
                val startOnboarded = isOnboarded
                if (ready && startOnboarded != null) {
                    TruOffersRoot(
                        container = container,
                        onboarded = startOnboarded,
                        pendingTarget = pendingTarget,
                        onTargetHandled = { pendingTarget.value = null },
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        NotificationTarget.from(intent)?.let { pendingTarget.value = it }
    }
}
