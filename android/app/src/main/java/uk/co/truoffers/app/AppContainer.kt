package uk.co.truoffers.app

import uk.co.truoffers.app.core.bestEffort
import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import uk.co.truoffers.app.analytics.Analytics
import uk.co.truoffers.app.data.local.AppPreferences
import uk.co.truoffers.app.data.remote.ApiClient
import uk.co.truoffers.app.data.remote.SessionTokenHolder
import uk.co.truoffers.app.data.remote.TruOffersApi
import uk.co.truoffers.app.data.repository.AccountRepository
import uk.co.truoffers.app.data.repository.LocationRepository
import uk.co.truoffers.app.data.repository.OffersRepository
import uk.co.truoffers.app.push.PushRegistrar

/**
 * The app's objects, built once and shared (constructor injection by hand: no annotation processing to go wrong).
 * Screens get what they need from here through their ViewModel factories.
 */
class AppContainer(context: Context) {
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val sessionTokens = SessionTokenHolder()
    val okHttp: OkHttpClient = ApiClient.okHttp(sessionTokens)
    val api: TruOffersApi = ApiClient.api(okHttp)

    val preferences = AppPreferences(context)
    val offers = OffersRepository(api, appScope)
    val account = AccountRepository(api, preferences, sessionTokens, appScope, onOffersSeen = offers::remember)
    val location = LocationRepository(context.applicationContext, api)
    val analytics = Analytics(api, appScope)
    val push = PushRegistrar(context.applicationContext, api, preferences, account, appScope)

    private val _ready = MutableStateFlow(false)

    /** True once the saved session has been loaded, so the first screen knows who is signed in. */
    val ready: StateFlow<Boolean> = _ready.asStateFlow()

    fun start() {
        appScope.launch {
            bestEffort { account.restore() }
            _ready.value = true
            // After the session is restored: a registration sent before would unlink the phone from the account
            push.start()
        }
    }
}
