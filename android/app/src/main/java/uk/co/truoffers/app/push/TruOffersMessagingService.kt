package uk.co.truoffers.app.push

import android.annotation.SuppressLint
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.launch
import uk.co.truoffers.app.TruOffersApp

/**
 * Receives push messages from the API (Firebase Cloud Messaging), and this phone's Firebase installation ID, which FCM
 * now addresses phones by (it replaced registration tokens): delivered on start-up, after register() and when it changes.
 */
// Lint still asks for onNewToken, which FCM deprecated for onRegistered (installation IDs) in 2026.
@SuppressLint("MissingFirebaseInstanceTokenRefresh")
class TruOffersMessagingService : FirebaseMessagingService() {

    override fun onRegistered(installationId: String) {
        val app = application as TruOffersApp
        app.container.appScope.launch { app.container.push.onRegistered(installationId) }
    }

    /** Called for messages that arrive while the app is open; Android shows them itself when it's in the background. */
    override fun onMessageReceived(message: RemoteMessage) {
        val notification = message.notification
        val title = notification?.title ?: message.data["title"] ?: return
        val body = notification?.body ?: message.data["body"].orEmpty()
        NotificationPresenter.show(
            context = this,
            title = title,
            body = body,
            channel = notification?.channelId ?: NotificationChannels.NEARBY,
            data = message.data,
            tag = notification?.tag,
        )
    }
}
