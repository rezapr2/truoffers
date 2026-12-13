package uk.co.truoffers.app.ui.components

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri
import uk.co.truoffers.app.ui.theme.Brand
import androidx.compose.ui.graphics.toArgb

/** Leaving the app: order sites, calls, maps and sharing. Each returns false when nothing on the phone can do it. */
object External {
    /** A web page in a Custom Tab (in the app's colours), or the browser. */
    fun openWeb(context: Context, url: String): Boolean {
        val uri = runCatchingUri(url) ?: return false
        if (uri.scheme != "https" && uri.scheme != "http") return false
        return try {
            CustomTabsIntent.Builder()
                .setShowTitle(true)
                .setDefaultColorSchemeParams(CustomTabColorSchemeParams.Builder().setToolbarColor(Brand.Green.toArgb()).build())
                .build()
                .launchUrl(context, uri)
            true
        } catch (_: ActivityNotFoundException) {
            start(context, Intent(Intent.ACTION_VIEW, uri))
        }
    }

    /** Opens the dialler with the number filled in (no call permission needed: the person presses call). */
    fun dial(context: Context, phone: String): Boolean =
        start(context, Intent(Intent.ACTION_DIAL, "tel:${phone.filter { it.isDigit() || it == '+' }}".toUri()))

    /** Directions in Google Maps (or the browser), to the takeaway's address or position. */
    fun directions(context: Context, destination: String): Boolean =
        start(context, Intent(Intent.ACTION_VIEW, "https://www.google.com/maps/dir/?api=1&destination=${Uri.encode(destination)}".toUri()))

    fun share(context: Context, subject: String, text: String): Boolean {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, subject)
            putExtra(Intent.EXTRA_TEXT, text)
        }
        return start(context, Intent.createChooser(send, "Share offer"))
    }

    private fun start(context: Context, intent: Intent): Boolean = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }

    private fun runCatchingUri(url: String): Uri? = try {
        url.trim().toUri()
    } catch (_: Exception) {
        null
    }
}
