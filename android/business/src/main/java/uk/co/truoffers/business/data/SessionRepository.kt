package uk.co.truoffers.business.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.data.local.LocalStore
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.AppJson
import uk.co.truoffers.business.data.remote.BusinessApi
import uk.co.truoffers.business.data.remote.ChallengeBody
import uk.co.truoffers.business.data.remote.ChallengeCodeBody
import uk.co.truoffers.business.data.remote.CodeSentDto
import uk.co.truoffers.business.data.remote.GoogleBody
import uk.co.truoffers.business.data.remote.LoginBody
import uk.co.truoffers.business.data.remote.RegisterBody
import uk.co.truoffers.business.data.remote.SessionTokenHolder
import uk.co.truoffers.business.data.remote.SignInDto
import uk.co.truoffers.business.data.remote.UserDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.data.remote.text
import java.util.Base64

/** What signing in led to. */
sealed interface SignInStep {
    data object Done : SignInStep

    /** They turned on codes by text: one is on its way */
    data class TextedCode(val challengeToken: String, val phoneHint: String?, val devCode: String?) : SignInStep
}

/**
 * Who is signed in. A business session lasts as long as the API gives it (7 days) and isn't renewed: the API only renews
 * customers' sessions. After that the owner signs in again.
 */
class SessionRepository(
    private val api: BusinessApi,
    private val store: LocalStore,
    private val tokens: SessionTokenHolder,
    private val scope: CoroutineScope,
) {
    private val _user = MutableStateFlow<UserDto?>(null)
    val user: StateFlow<UserDto?> = _user.asStateFlow()

    private val _expired = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** The session was refused: it ran out, or they signed out everywhere. */
    val expired: SharedFlow<Unit> = _expired.asSharedFlow()

    private val lock = Mutex()

    init {
        tokens.onSessionRejected = { rejected ->
            scope.launch {
                if (tokens.token == rejected) {
                    signOut()
                    _expired.tryEmit(Unit)
                }
            }
        }
    }

    /** At start-up: the saved session, then a fresh copy of the account in the background. */
    suspend fun restore(now: Long = System.currentTimeMillis()) {
        val token = store.sessionToken()
        val saved = store.sessionUser()?.let { runCatching { AppJson.decodeFromString(UserDto.serializer(), it) }.getOrNull() }
        if (token == null || saved == null || runsOutBefore(token, now)) {
            store.setSession(null, null)
            return
        }
        tokens.token = token
        _user.value = saved
        scope.launch { bestEffort { refresh() } }
    }

    suspend fun signIn(email: String, password: String): SignInStep = accept(apiCall { api.login(LoginBody(email.trim(), password)) })

    suspend fun signInWithGoogle(idToken: String): SignInStep = accept(apiCall { api.google(GoogleBody(idToken)) })

    suspend fun register(name: String, email: String, password: String, marketingEmails: Boolean): SignInStep =
        accept(apiCall { api.register(RegisterBody(name.trim(), email.trim(), password, marketingEmails)) })

    suspend fun verifyCode(challengeToken: String, code: String): SignInStep = accept(apiCall { api.verifySignInCode(ChallengeCodeBody(challengeToken, code)) })

    suspend fun resendCode(challengeToken: String): CodeSentDto = apiCall { api.resendSignInCode(ChallengeBody(challengeToken)) }

    private suspend fun accept(answer: SignInDto): SignInStep {
        val token = answer.accessToken
        val user = answer.user
        if (token != null && user != null) {
            lock.withLock {
                store.setSession(token, AppJson.encodeToString(UserDto.serializer(), user))
                tokens.token = token
                _user.value = user
            }
            return SignInStep.Done
        }
        val challenge = answer.challengeToken
        if (challenge != null && answer.method == "sms") return SignInStep.TextedCode(challenge, answer.phoneHint, answer.devCode)
        // An authenticator app: only our own staff accounts have one
        throw ApiException(403, "This account signs in on the TruOffers website, not in this app.")
    }

    suspend fun refresh() {
        if (tokens.token == null) return
        val me = apiCall { api.me() }
        lock.withLock {
            val token = tokens.token ?: return
            store.setSession(token, AppJson.encodeToString(UserDto.serializer(), me))
            _user.value = me
        }
    }

    suspend fun signOut() = lock.withLock {
        tokens.token = null
        _user.value = null
        store.setSession(null, null)
    }

    private companion object {
        /** From the token itself (a JWT); one that can't be read is left for the API to refuse. */
        fun runsOutBefore(token: String, now: Long): Boolean {
            val payload = token.split('.').getOrNull(1) ?: return false
            val json = runCatching { AppJson.parseToJsonElement(String(Base64.getUrlDecoder().decode(payload), Charsets.UTF_8)) }.getOrNull() as? JsonObject
            val until = json?.text("exp")?.toLongOrNull() ?: return false
            return until * 1000 <= now
        }
    }
}
