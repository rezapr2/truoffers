package uk.co.truoffers.business

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.MutableStateFlow
import uk.co.truoffers.business.push.PushTarget
import uk.co.truoffers.business.ui.BusinessRoot
import uk.co.truoffers.business.ui.theme.BusinessTheme

class MainActivity : ComponentActivity() {
    // Where a tapped notification wants to go, until the app has opened it
    private val tapped = MutableStateFlow<PushTarget?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        // Light whatever the phone is set to, as the app is; StatusBar() turns the clock white over green screens
        val light = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        enableEdgeToEdge(statusBarStyle = light, navigationBarStyle = light)
        super.onCreate(savedInstanceState)
        val container = (application as BusinessApp).container
        splash.setKeepOnScreenCondition { !container.ready.value }
        if (savedInstanceState == null) tapped.value = PushTarget.from(intent)

        setContent {
            val ready by container.ready.collectAsStateWithLifecycle()
            BusinessTheme {
                if (ready) BusinessRoot(container, tapped) { tapped.value = null }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        PushTarget.from(intent)?.let { tapped.value = it }
    }
}
