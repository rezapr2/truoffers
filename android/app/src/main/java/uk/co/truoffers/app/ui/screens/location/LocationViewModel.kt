package uk.co.truoffers.app.ui.screens.location

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uk.co.truoffers.app.analytics.Analytics
import uk.co.truoffers.app.core.Postcodes
import uk.co.truoffers.app.core.orNull
import uk.co.truoffers.app.data.UserLocation
import uk.co.truoffers.app.data.local.AppPreferences
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.remote.SuggestDto
import uk.co.truoffers.app.data.remote.SuggestTownDto
import uk.co.truoffers.app.data.repository.LocationRepository

data class LocationState(
    val query: String = "",
    val suggestions: SuggestDto = SuggestDto(),
    val current: UserLocation? = null,
    /** "device" while finding the phone's position, or the postcode/town being looked up. */
    val busy: String? = null,
    val error: String? = null,
)

class LocationViewModel(
    private val repository: LocationRepository,
    private val preferences: AppPreferences,
    private val analytics: Analytics,
) : ViewModel() {
    private val _state = MutableStateFlow(LocationState())
    val state: StateFlow<LocationState> = _state.asStateFlow()

    private val _done = MutableSharedFlow<UserLocation>(extraBufferCapacity = 1)

    /** Emits once a place is saved. */
    val done: SharedFlow<UserLocation> = _done.asSharedFlow()

    private val query = MutableStateFlow("")

    init {
        viewModelScope.launch { preferences.location.collect { loc -> _state.update { it.copy(current = loc) } } }
        @OptIn(FlowPreview::class)
        viewModelScope.launch {
            query.debounce(250).distinctUntilChanged().collectLatest { q ->
                val suggestions = if (q.trim().length < 2) SuggestDto() else orNull { repository.suggest(q) } ?: SuggestDto()
                _state.update { it.copy(suggestions = suggestions) }
            }
        }
    }

    fun onQuery(text: String) {
        _state.update { it.copy(query = text, error = null) }
        query.value = text
    }

    /** The keyboard's search key: a postcode is looked up, otherwise the first town suggested is used. */
    fun submit() {
        val text = _state.value.query.trim()
        when {
            Postcodes.isPostcodeOrDistrict(text) -> choosePostcode(text)
            _state.value.suggestions.towns.isNotEmpty() -> chooseTown(_state.value.suggestions.towns.first())
            text.isNotEmpty() -> _state.update { it.copy(error = "Enter a UK postcode, like LS6 1AA, or choose a town from the list.") }
        }
    }

    fun choosePostcode(postcode: String) = resolve(postcode) { repository.fromPostcode(postcode) }

    fun chooseTown(town: SuggestTownDto) {
        val district = town.area ?: return
        resolve(town.name) { repository.fromTown(town.name, district) }
    }

    fun hasPermission(): Boolean = repository.hasLocationPermission()

    fun useDevice() = resolve("device") { repository.fromDevice() }

    fun permissionDenied() = _state.update { it.copy(error = "Location is off for TruOffers. Enter a postcode or town instead.", busy = null) }

    private fun resolve(label: String, lookup: suspend () -> UserLocation) {
        if (_state.value.busy != null) return
        _state.update { it.copy(busy = label, error = null) }
        viewModelScope.launch {
            try {
                val location = lookup()
                preferences.setLocation(location)
                analytics.track("postcode_search", area = location.area, extra = mapOf("source" to if (location.fromDevice) "device" else "search"))
                _state.update { it.copy(busy = null) }
                _done.tryEmit(location)
            } catch (e: ApiException) {
                _state.update { it.copy(busy = null, error = e.message) }
            }
        }
    }
}
