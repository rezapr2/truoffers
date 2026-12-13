package uk.co.truoffers.app.ui.screens.onboarding

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uk.co.truoffers.app.core.orNull
import uk.co.truoffers.app.data.AlertPreferences
import uk.co.truoffers.app.data.Cuisine
import uk.co.truoffers.app.data.local.AppPreferences
import uk.co.truoffers.app.data.repository.OffersRepository

data class OnboardingState(
    val cuisines: List<Cuisine> = emptyList(),
    val selected: Set<String> = emptySet(),
    val radiusMiles: Int = 5,
    val delivery: Boolean = false,
    val collection: Boolean = false,
)

class OnboardingViewModel(private val repository: OffersRepository, private val preferences: AppPreferences) : ViewModel() {
    private val _state = MutableStateFlow(OnboardingState())
    val state: StateFlow<OnboardingState> = _state.asStateFlow()
    private val _finished = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val finished: SharedFlow<Unit> = _finished.asSharedFlow()

    init {
        loadCuisines(null)
    }

    /** With an area, the cuisines are those with live offers around it. */
    fun locationChosen(area: String?) = loadCuisines(area)

    private fun loadCuisines(area: String?) {
        viewModelScope.launch {
            val list = orNull { repository.cuisines(area) } ?: return@launch
            // Popular ones first; nearby cuisines without offers right now are still offered (they'll get some)
            _state.update { it.copy(cuisines = list.sortedByDescending { c -> c.liveOfferCount ?: 0 }) }
        }
    }

    fun toggleCuisine(slug: String) = _state.update { it.copy(selected = if (slug in it.selected) it.selected - slug else it.selected + slug) }
    fun setRadius(miles: Int) = _state.update { it.copy(radiusMiles = miles.coerceIn(1, 15)) }
    fun setDelivery(on: Boolean) = _state.update { it.copy(delivery = on) }
    fun setCollection(on: Boolean) = _state.update { it.copy(collection = on) }

    fun savePreferences() {
        val s = _state.value
        viewModelScope.launch {
            preferences.updateSearchPreferences { it.copy(cuisines = s.selected, radiusMiles = s.radiusMiles, delivery = s.delivery, collection = s.collection) }
        }
    }

    /**
     * [notifications]: whether the visitor turned them on. "Not now" turns nearby alerts off; alerts from followed
     * takeaways only start once they sign in and follow one, so they stay on (Android's permission still decides).
     */
    fun finish(notifications: Boolean) {
        viewModelScope.launch {
            preferences.setAlerts(AlertPreferences(nearby = notifications, followed = true))
            preferences.setOnboarded()
            _finished.tryEmit(Unit)
        }
    }
}
