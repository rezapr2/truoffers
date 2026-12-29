package uk.co.truoffers.app.push

import uk.co.truoffers.app.core.bestEffort
import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import uk.co.truoffers.app.MainActivity
import uk.co.truoffers.app.R
import uk.co.truoffers.app.data.remote.ApiClient

/** The app's notification channels; people can switch each off in Android's settings. Ids match the API (fcm.service.ts). */
object NotificationChannels {
    const val NEARBY = "nearby_offers"
    const val FOLLOWED = "followed_takeaways"

    fun create(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannels(
            listOf(
                NotificationChannel(NEARBY, context.getString(R.string.channel_nearby), NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = context.getString(R.string.channel_nearby_description)
                },
                NotificationChannel(FOLLOWED, context.getString(R.string.channel_followed), NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = context.getString(R.string.channel_followed_description)
                },
            ),
        )
    }
}

/**
 * Where a tapped notification leads, from the message's data (or a launch intent's extras). [alertId] is set for a deal
 * the takeaway paid to send.
 */
data class NotificationTarget(val offerId: String?, val takeawaySlug: String?, val alertId: String? = null) {
    companion object {
        const val EXTRA_OFFER_ID = "offerId"
        const val EXTRA_TAKEAWAY_SLUG = "businessSlug"
        const val EXTRA_ALERT_ID = "alertId"
        private val ID = Regex("^[a-f0-9]{24}$")
        private val SLUG = Regex("^[a-z0-9-]{1,120}$")

        /** Only well-formed ids and slugs: an intent's extras can come from anywhere. */
        fun from(offerId: String?, takeawaySlug: String?, alertId: String? = null): NotificationTarget? {
            val offer = offerId?.takeIf { ID.matches(it) }
            val slug = takeawaySlug?.takeIf { SLUG.matches(it) }
            return if (offer == null && slug == null) null else NotificationTarget(offer, slug, alertId?.takeIf { offer != null && ID.matches(it) })
        }

        fun from(intent: Intent?): NotificationTarget? =
            intent?.extras?.let { from(it.getString(EXTRA_OFFER_ID), it.getString(EXTRA_TAKEAWAY_SLUG), it.getString(EXTRA_ALERT_ID)) }
    }
}

/**
 * Shows a notification while the app is open (when it's closed, Android shows the FCM notification itself and a tap
 * opens the app with the same data as extras).
 */
object NotificationPresenter {
    fun show(context: Context, title: String, body: String, channel: String, data: Map<String, String>, tag: String?) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val target = NotificationTarget.from(
            data[NotificationTarget.EXTRA_OFFER_ID],
            data[NotificationTarget.EXTRA_TAKEAWAY_SLUG],
            data[NotificationTarget.EXTRA_ALERT_ID],
        )
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            target?.offerId?.let { putExtra(NotificationTarget.EXTRA_OFFER_ID, it) }
            target?.takeawaySlug?.let { putExtra(NotificationTarget.EXTRA_TAKEAWAY_SLUG, it) }
            target?.alertId?.let { putExtra(NotificationTarget.EXTRA_ALERT_ID, it) }
        }
        val key = tag ?: target?.offerId ?: title
        val pending = PendingIntent.getActivity(context, key.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val channelId = if (channel == NotificationChannels.FOLLOWED) NotificationChannels.FOLLOWED else NotificationChannels.NEARBY
        val notification = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_truoffers)
            .setColor(ContextCompat.getColor(context, R.color.brand_green))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pending)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .apply { offAction(context, key, data["offUrl"])?.let(::addAction) }
            .build()
        bestEffort { NotificationManagerCompat.from(context).notify(key, 1, notification) }
    }

    /** "Turn off these alerts" on a paid deal: the site's own link, which needs no sign-in. */
    private fun offAction(context: Context, key: String, offUrl: String?): NotificationCompat.Action? {
        if (offUrl == null || !offUrl.startsWith(ApiClient.siteUrl("/"))) return null
        val open = Intent(Intent.ACTION_VIEW, offUrl.toUri())
        val pending = PendingIntent.getActivity(context, "off-$key".hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Action.Builder(0, context.getString(R.string.notification_turn_off), pending).build()
    }
}
