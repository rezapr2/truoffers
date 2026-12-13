package uk.co.truoffers.app.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.doublePreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import uk.co.truoffers.app.data.AlertPreferences
import uk.co.truoffers.app.data.SearchPreferences
import uk.co.truoffers.app.data.SortOption
import uk.co.truoffers.app.data.ThemeMode
import uk.co.truoffers.app.data.UserLocation
import java.io.IOException

private val Context.settingsStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

// Kept apart so it can be left out of backups (res/xml/data_extraction_rules.xml)
private val Context.sessionStore: DataStore<Preferences> by preferencesDataStore(name = "session")

/** Where the signed-in session is kept (AppPreferences on the phone; a fake in tests). */
interface SessionStore {
    suspend fun sessionToken(): String?
    suspend fun sessionAccount(): String?
    suspend fun setSession(token: String?, accountJson: String?)
}

/** What the app remembers on the phone: the visitor's area, preferences and alert choices, and the session. */
class AppPreferences(context: Context, private val cipher: TokenCipher = TokenCipher()) : SessionStore {
    private val settings = context.applicationContext.settingsStore
    private val session = context.applicationContext.sessionStore

    private fun <T> DataStore<Preferences>.read(transform: (Preferences) -> T): Flow<T> =
        data.catch { if (it is IOException) emit(emptyPreferences()) else throw it }.map(transform).distinctUntilChanged()

    // ---- First run ----

    val onboarded: Flow<Boolean> = settings.read { it[ONBOARDED] == true }
    suspend fun setOnboarded() = settings.edit { it[ONBOARDED] = true }

    // ---- Where offers are searched from ----

    val location: Flow<UserLocation?> = settings.read { p ->
        val lat = p[LAT]
        val lng = p[LNG]
        val label = p[LABEL]
        if (lat == null || lng == null || label == null) null
        else UserLocation(label = label, area = p[AREA], lat = lat, lng = lng, postcode = p[POSTCODE], fromDevice = p[FROM_DEVICE] == true)
    }

    suspend fun setLocation(location: UserLocation) = settings.edit {
        it[LABEL] = location.label
        it[LAT] = location.lat
        it[LNG] = location.lng
        it[FROM_DEVICE] = location.fromDevice
        location.area?.let { area -> it[AREA] = area } ?: it.remove(AREA)
        location.postcode?.let { pc -> it[POSTCODE] = pc } ?: it.remove(POSTCODE)
    }

    // ---- Preferences ----

    val searchPreferences: Flow<SearchPreferences> = settings.read { p ->
        SearchPreferences(
            cuisines = p[CUISINES].orEmpty(),
            radiusMiles = (p[RADIUS] ?: 5).coerceIn(1, 15),
            delivery = p[DELIVERY] == true,
            collection = p[COLLECTION] == true,
            verifiedOnly = p[VERIFIED_ONLY] == true,
            sort = SortOption.of(p[SORT]),
        )
    }

    suspend fun setSearchPreferences(prefs: SearchPreferences) = settings.edit {
        it[CUISINES] = prefs.cuisines
        it[RADIUS] = prefs.radiusMiles.coerceIn(1, 15)
        it[DELIVERY] = prefs.delivery
        it[COLLECTION] = prefs.collection
        it[VERIFIED_ONLY] = prefs.verifiedOnly
        it[SORT] = prefs.sort.name
    }

    suspend fun updateSearchPreferences(change: (SearchPreferences) -> SearchPreferences) =
        setSearchPreferences(change(searchPreferences.first()))

    val alerts: Flow<AlertPreferences> = settings.read { AlertPreferences(nearby = it[ALERT_NEARBY] != false, followed = it[ALERT_FOLLOWED] != false) }

    suspend fun setAlerts(alerts: AlertPreferences) = settings.edit {
        it[ALERT_NEARBY] = alerts.nearby
        it[ALERT_FOLLOWED] = alerts.followed
    }

    val theme: Flow<ThemeMode> = settings.read { p -> ThemeMode.entries.firstOrNull { it.name == p[THEME] } ?: ThemeMode.SYSTEM }
    suspend fun setTheme(mode: ThemeMode) = settings.edit { it[THEME] = mode.name }

    // ---- Push registration bookkeeping ----

    suspend fun pushState(): PushState = settings.data.first().let { PushState(it[PUSH_ID], it[PUSH_HASH], it[PUSH_AT] ?: 0L) }

    suspend fun setPushState(state: PushState) = settings.edit {
        state.installationId?.let { id -> it[PUSH_ID] = id } ?: it.remove(PUSH_ID)
        state.lastHash?.let { h -> it[PUSH_HASH] = h } ?: it.remove(PUSH_HASH)
        it[PUSH_AT] = state.lastSentAt
    }

    // ---- Session (encrypted) ----

    override suspend fun sessionToken(): String? = session.data.catch { emit(emptyPreferences()) }.first()[TOKEN]?.let(cipher::decrypt)

    override suspend fun sessionAccount(): String? = session.data.catch { emit(emptyPreferences()) }.first()[ACCOUNT]

    override suspend fun setSession(token: String?, accountJson: String?) {
        session.edit {
            val sealed = token?.let(cipher::encrypt)
            if (sealed != null && accountJson != null) {
                it[TOKEN] = sealed
                it[ACCOUNT] = accountJson
            } else {
                it.remove(TOKEN)
                it.remove(ACCOUNT)
            }
        }
    }

    /** This phone's Firebase installation ID (from onRegistered) and what was last sent for it. */
    data class PushState(val installationId: String?, val lastHash: String?, val lastSentAt: Long)

    private companion object {
        val ONBOARDED = booleanPreferencesKey("onboarded")
        val LABEL = stringPreferencesKey("location_label")
        val AREA = stringPreferencesKey("location_area")
        val POSTCODE = stringPreferencesKey("location_postcode")
        val LAT = doublePreferencesKey("location_lat")
        val LNG = doublePreferencesKey("location_lng")
        val FROM_DEVICE = booleanPreferencesKey("location_from_device")
        val CUISINES = stringSetPreferencesKey("cuisines")
        val RADIUS = intPreferencesKey("radius_miles")
        val DELIVERY = booleanPreferencesKey("delivery")
        val COLLECTION = booleanPreferencesKey("collection")
        val VERIFIED_ONLY = booleanPreferencesKey("verified_only")
        val SORT = stringPreferencesKey("sort")
        val ALERT_NEARBY = booleanPreferencesKey("alerts_nearby")
        val ALERT_FOLLOWED = booleanPreferencesKey("alerts_followed")
        val THEME = stringPreferencesKey("theme")
        val PUSH_ID = stringPreferencesKey("push_installation_id")
        val PUSH_HASH = stringPreferencesKey("push_hash")
        val PUSH_AT = longPreferencesKey("push_at")
        val TOKEN = stringPreferencesKey("token")
        val ACCOUNT = stringPreferencesKey("account")
    }
}
