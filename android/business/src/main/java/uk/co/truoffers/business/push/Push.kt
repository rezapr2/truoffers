package uk.co.truoffers.business.push

import android.Manifest
import android.annotation.SuppressLint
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
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import uk.co.truoffers.business.BuildConfig
import uk.co.truoffers.business.BusinessApp
import uk.co.truoffers.business.MainActivity
import uk.co.truoffers.business.R
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.data.SessionRepository
import uk.co.truoffers.business.data.local.AppPreferences
import uk.co.truoffers.business.data.remote.BusinessApi
import uk.co.truoffers.business.data.remote.ForgetDeviceBody
import uk.co.truoffers.business.data.remote.RegisterDeviceBody

/** The app's one kind of notification. The id matches the API's (fcm.service.ts). */
const val CHANNEL_UPDATES = "business_updates"

fun createNotificationChannel(context: Context) {
    val channel = NotificationChannel(CHANNEL_UPDATES, context.getString(R.string.channel_updates), NotificationManager.IMPORTANCE_DEFAULT)
    channel.description = context.getString(R.string.channel_updates_description)
    context.getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
}

/** What a tapped notification carries: the same link as the message in the inbox, and which takeaway it is about. */
data class PushTarget(val link: String?, val businessId: String?) {
    companion object {
        const val LINK = "link"
        const val BUSINESS = "businessId"
        private val ID = Regex("^[a-f0-9]{24}$")

        /** An intent's extras can come from anywhere: only a path on our site and a well-formed id are kept. */
        fun from(intent: Intent?): PushTarget? {
            val extras = intent?.extras ?: return null
            val link = extras.getString(LINK)?.takeIf { it.startsWith("/") && !it.startsWith("//") && it.length <= 300 } ?: return null
            return PushTarget(link, extras.getString(BUSINESS)?.takeIf { ID.matches(it) })
        }
    }
}

/**
 * Keeps the API's record of this phone up to date: its Firebase installation ID and who is signed in on it. It is sent
 * when someone signs in and daily after that, and forgotten when they sign out. Needs Firebase
 * (business/google-services.json): without it nothing is sent.
 */
class PushRegistrar(
    private val context: Context,
    private val api: BusinessApi,
    private val prefs: AppPreferences,
    private val session: SessionRepository,
    private val scope: CoroutineScope,
) {
    private val lock = Mutex()

    /** Whether this build can receive notifications at all. */
    val available: Boolean by lazy { runCatching { FirebaseApp.getApps(context).isNotEmpty() }.getOrDefault(false) }

    fun start() {
        if (!available) return
        scope.launch {
            session.user.map { it?.id }.distinctUntilChanged().drop(1).collect { bestEffort { sync() } }
        }
        scope.launch(Dispatchers.Main) {
            ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
                // Coming back to the app, perhaps from Android's notification settings
                override fun onStart(owner: LifecycleOwner) {
                    scope.launch { bestEffort { sync() } }
                }
            })
        }
    }

    suspend fun onRegistered(installationId: String) {
        if (available) bestEffort { sync(installationId) }
    }

    /** Throws on network errors; callers ignore them and it is tried again next time. */
    private suspend fun sync(registeredId: String? = null) = lock.withLock {
        val state = prefs.pushState()
        val installationId = registeredId ?: state.installationId
        if (installationId == null) {
            // Not registered with FCM yet: ask, and carry on when onRegistered brings the ID
            withContext(Dispatchers.Main) { FirebaseMessaging.getInstance().register() }
            return@withLock
        }
        val previous = state.installationId?.takeIf { it != installationId }
        val user = session.user.value?.id?.takeIf { NotificationManagerCompat.from(context).areNotificationsEnabled() }
        val now = System.currentTimeMillis()
        if (user == null) {
            if (state.sentFor != null || previous != null) {
                api.forgetDevice(ForgetDeviceBody(previous ?: installationId))
                prefs.setPushState(AppPreferences.PushState(installationId, null, now))
            } else if (state.installationId == null) {
                prefs.setPushState(AppPreferences.PushState(installationId, null, now))
            }
            return@withLock
        }
        if (user == state.sentFor && previous == null && now - state.sentAt < DAY_MS) return@withLock
        api.registerDevice(RegisterDeviceBody(installationId, previous, BuildConfig.VERSION_NAME, Build.MODEL.take(80)))
        prefs.setPushState(AppPreferences.PushState(installationId, user, now))
    }

    private companion object {
        const val DAY_MS = 24 * 60 * 60 * 1000L
    }
}

/** Receives messages that arrive while the app is open (Android shows the others itself), and this phone's ID from FCM. */
// Lint still asks for onNewToken, which FCM deprecated for onRegistered (installation IDs) in 2026.
@SuppressLint("MissingFirebaseInstanceTokenRefresh")
class BusinessMessagingService : FirebaseMessagingService() {
    override fun onRegistered(installationId: String) {
        val container = (application as BusinessApp).container
        container.scope.launch { container.push.onRegistered(installationId) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val title = message.notification?.title ?: return
        val body = message.notification?.body.orEmpty()
        val key = message.notification?.tag ?: title
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(PushTarget.LINK, message.data[PushTarget.LINK])
            putExtra(PushTarget.BUSINESS, message.data[PushTarget.BUSINESS])
        }
        val notification = NotificationCompat.Builder(this, CHANNEL_UPDATES)
            .setSmallIcon(R.drawable.ic_stat_business)
            .setColor(ContextCompat.getColor(this, R.color.brand_green))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(this, key.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .build()
        bestEffort { NotificationManagerCompat.from(this).notify(key, 1, notification) }
    }
}
