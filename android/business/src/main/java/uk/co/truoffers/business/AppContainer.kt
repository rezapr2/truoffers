package uk.co.truoffers.business

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.data.SessionRepository
import uk.co.truoffers.business.data.ShopRepository
import uk.co.truoffers.business.data.local.AppPreferences
import uk.co.truoffers.business.data.remote.ApiClient
import uk.co.truoffers.business.data.remote.BusinessApi
import uk.co.truoffers.business.data.remote.SessionTokenHolder
import uk.co.truoffers.business.push.PushRegistrar

/** The app's objects, built once and passed in by hand, as in the customer app. */
class AppContainer(context: Context) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val tokens = SessionTokenHolder()
    val okHttp: OkHttpClient = ApiClient.okHttp(tokens)
    val api: BusinessApi = ApiClient.api(okHttp)
    val preferences = AppPreferences(context)
    val session = SessionRepository(api, preferences, tokens, scope)
    val shops = ShopRepository(api, preferences)
    val push = PushRegistrar(context.applicationContext, api, preferences, session, scope)

    private val _ready = MutableStateFlow(false)

    /** True once we know whether someone is signed in, so the right first screen shows. */
    val ready: StateFlow<Boolean> = _ready.asStateFlow()

    fun start() {
        scope.launch {
            bestEffort { session.restore() }
            _ready.value = true
            push.start()
        }
    }
}
