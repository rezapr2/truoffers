package uk.co.truoffers.business.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.first
import uk.co.truoffers.business.data.local.TokenCipher
import java.io.IOException

private val Context.settingsStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

// Kept apart so it can be left out of backups (res/xml/data_extraction_rules.xml)
private val Context.sessionStore: DataStore<Preferences> by preferencesDataStore(name = "session")

/** What is kept between visits. AppPreferences on the phone; a fake in tests. */
interface LocalStore {
    suspend fun sessionToken(): String?
    suspend fun sessionUser(): String?
    suspend fun setSession(token: String?, userJson: String?)
    suspend fun shopId(): String?
    suspend fun setShopId(id: String?)

    /** The takeaway picked before there was an account to claim it with */
    suspend fun pendingClaim(): String?
    suspend fun setPendingClaim(json: String?)
}

class AppPreferences(context: Context, private val cipher: TokenCipher = TokenCipher("truoffers_business_session")) : LocalStore {
    private val settings = context.applicationContext.settingsStore
    private val session = context.applicationContext.sessionStore

    private suspend fun DataStore<Preferences>.read(): Preferences =
        data.catch { if (it is IOException) emit(emptyPreferences()) else throw it }.first()

    private suspend fun set(key: Preferences.Key<String>, value: String?) {
        settings.edit { if (value != null) it[key] = value else it.remove(key) }
    }

    override suspend fun sessionToken(): String? = session.read()[TOKEN]?.let(cipher::decrypt)
    override suspend fun sessionUser(): String? = session.read()[USER]

    override suspend fun setSession(token: String?, userJson: String?) {
        session.edit {
            val sealed = token?.let(cipher::encrypt)
            if (sealed != null && userJson != null) {
                it[TOKEN] = sealed
                it[USER] = userJson
            } else {
                it.remove(TOKEN)
                it.remove(USER)
            }
        }
    }

    override suspend fun shopId(): String? = settings.read()[SHOP]
    override suspend fun setShopId(id: String?) = set(SHOP, id)
    override suspend fun pendingClaim(): String? = settings.read()[PENDING_CLAIM]
    override suspend fun setPendingClaim(json: String?) = set(PENDING_CLAIM, json)

    /** Android's "allow notifications?" is asked once; after that it is the owner's to change in settings. */
    suspend fun askedAboutNotifications(): Boolean = settings.read()[ASKED] == true
    suspend fun setAskedAboutNotifications() {
        settings.edit { it[ASKED] = true }
    }

    /** This phone's Firebase installation ID (from onRegistered), who it was last sent for, and when. */
    data class PushState(val installationId: String?, val sentFor: String?, val sentAt: Long)

    suspend fun pushState(): PushState = settings.read().let { PushState(it[PUSH_ID], it[PUSH_FOR], it[PUSH_AT] ?: 0L) }

    suspend fun setPushState(state: PushState) {
        settings.edit {
            state.installationId?.let { id -> it[PUSH_ID] = id } ?: it.remove(PUSH_ID)
            state.sentFor?.let { user -> it[PUSH_FOR] = user } ?: it.remove(PUSH_FOR)
            it[PUSH_AT] = state.sentAt
        }
    }

    private companion object {
        val TOKEN = stringPreferencesKey("token")
        val USER = stringPreferencesKey("user")
        val SHOP = stringPreferencesKey("shop_id")
        val PENDING_CLAIM = stringPreferencesKey("pending_claim")
        val ASKED = booleanPreferencesKey("asked_about_notifications")
        val PUSH_ID = stringPreferencesKey("push_installation_id")
        val PUSH_FOR = stringPreferencesKey("push_sent_for")
        val PUSH_AT = longPreferencesKey("push_sent_at")
    }
}
