package uk.co.truoffers.business.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.ui.graphics.toArgb
import androidx.core.net.toUri
import uk.co.truoffers.business.ui.theme.Tone

/** Pages outside the app: payments on Stripe's site, the public page, guides. */
object Web {
    /** In a tab over the app, or the browser. False when nothing on the phone can open it. */
    fun open(context: Context, url: String): Boolean {
        val uri = url.trim().toUri()
        if (uri.scheme != "https" && uri.scheme != "http") return false
        return try {
            CustomTabsIntent.Builder()
                .setShowTitle(true)
                .setDefaultColorSchemeParams(CustomTabColorSchemeParams.Builder().setToolbarColor(Tone.Green.toArgb()).build())
                .build()
                .launchUrl(context, uri)
            true
        } catch (_: ActivityNotFoundException) {
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            } catch (_: ActivityNotFoundException) {
                false
            }
        }
    }
}
