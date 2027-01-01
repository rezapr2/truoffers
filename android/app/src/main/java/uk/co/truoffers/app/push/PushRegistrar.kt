package uk.co.truoffers.app.push

import android.content.Context
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import uk.co.truoffers.app.BuildConfig
import uk.co.truoffers.app.core.bestEffort
import uk.co.truoffers.app.data.local.AppPreferences
import uk.co.truoffers.app.data.remote.ForgetDeviceBody
import uk.co.truoffers.app.data.remote.RegisterDeviceBody
import uk.co.truoffers.app.data.remote.TruOffersApi
import uk.co.truoffers.app.data.repository.AccountRepository

/**
 * Keeps the API's record of this phone up to date (PUT /api/app/devices): its Firebase installation ID, where "near you"
 * is, the distance and cuisines, which alerts are on, and who is signed in. It sends when any of those change, when the
 * app comes to the front (to notice notification permission changes) and at least daily so the phone isn't forgotten.
 * With both alerts off, or notifications blocked in Android, the phone is forgotten instead.
 *
 * FCM addresses phones by their installation ID, which arrives in TruOffersMessagingService.onRegistered (on start-up,
 * after register(), and whenever it changes). Needs Firebase (app/google-services.json): without it [available] is false
 * and nothing is sent.
 */
class PushRegistrar(
    private val context: Context,
    private val api: TruOffersApi,
    private val prefs: AppPreferences,
    private val account: AccountRepository,
    private val scope: CoroutineScope,
) {
    private val lock = Mutex()

    /** Whether this build can receive push at all. */
    val available: Boolean by lazy { try { FirebaseApp.getApps(context).isNotEmpty() } catch (_: Exception) { false } }

    private val _serverReady = MutableStateFlow<Boolean?>(null)

    /** Whether the server sends app push (false until Firebase is set up there); null until known. */
    val serverReady: StateFlow<Boolean?> = _serverReady.asStateFlow()

    fun systemNotificationsEnabled(): Boolean = NotificationManagerCompat.from(context).areNotificationsEnabled()

    @OptIn(FlowPreview::class)
    fun start() {
        if (!available) return
        scope.launch {
            combine(prefs.location, prefs.searchPreferences.map { it.cuisines to it.radiusMiles }, prefs.alerts, account.account.map { it?.id }) { a, b, c, d -> listOf(a, b, c, d) }
                .distinctUntilChanged()
                .drop(1)
                .debounce(800)
                .collect { bestEffort { sync() } }
        }
        // start() runs in the background, and Android only takes lifecycle observers on the main thread
        scope.launch(Dispatchers.Main) {
            ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
                override fun onStart(owner: LifecycleOwner) {
                    scope.launch { bestEffort { sync() } }
                }
            })
        }
    }

    /** FCM registered this phone, with this installation ID (the same as before, or a new one). */
    suspend fun onRegistered(installationId: String) {
        if (!available) return
        bestEffort { sync(installationId) }
    }

    /** Sends this phone's state if it changed (or a day has passed). Throws on network errors; callers ignore them. */
    suspend fun sync(registeredId: String? = null) = lock.withLock {
        val state = prefs.pushState()
        val installationId = registeredId ?: state.installationId
        if (installationId == null) {
            // Not registered with FCM yet: ask, and carry on when onRegistered brings the ID
            withContext(Dispatchers.Main) { FirebaseMessaging.getInstance().register() }
            return@withLock
        }
        val previous = state.installationId?.takeIf { it != installationId }

        val location = prefs.location.first()
        val search = prefs.searchPreferences.first()
        val alerts = prefs.alerts.first()
        val systemOn = systemNotificationsEnabled()
        val signedIn = account.signedIn
        val nearby = alerts.nearby && systemOn && location != null
        val followed = alerts.followed && systemOn && signedIn
        val now = System.currentTimeMillis()

        if (!nearby && !followed) {
            if (state.lastHash != FORGOTTEN || previous != null) {
                bestEffort { api.forgetDevice(ForgetDeviceBody(installationId)) }
                previous?.let { bestEffort { api.forgetDevice(ForgetDeviceBody(it)) } }
                prefs.setPushState(AppPreferences.PushState(installationId, FORGOTTEN, now))
            }
            return@withLock
        }

        val body = RegisterDeviceBody(
            installationId = installationId,
            previousInstallationId = previous,
            lat = location?.lat,
            lng = location?.lng,
            area = location?.area,
            radiusMiles = search.radiusMiles,
            cuisines = search.cuisines.sorted(),
            nearbyAlerts = nearby,
            followAlerts = followed,
            appVersion = BuildConfig.VERSION_NAME,
            device = Build.MODEL.take(80),
        )
        val hash = "${body.hashCode()}:$signedIn:${account.account.value?.id}"
        if (hash == state.lastHash && previous == null && now - state.lastSentAt < DAY_MS) return@withLock

        val result = api.registerDevice(body)
        _serverReady.value = result.pushEnabled
        prefs.setPushState(AppPreferences.PushState(installationId, hash, now))
        // Signed in here, but the API didn't recognise the session: it has expired
        if (signedIn && !result.linked && account.signedIn) account.onSessionExpired()
    }

    private companion object {
        const val FORGOTTEN = "forgotten"
        const val DAY_MS = 24 * 60 * 60 * 1000L
    }
}
