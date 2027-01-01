package uk.co.truoffers.business.ui

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.apiCall

val LocalApp = staticCompositionLocalOf<AppContainer> { error("AppContainer not provided") }

/** Says something at the bottom of the screen for a moment. */
val LocalSay = staticCompositionLocalOf<(String) -> Unit> { error("Messages not provided") }

/** The words said last, while they are still up. A sheet covers the place where a screen shows them, so it shows them itself. */
val LocalMessages = staticCompositionLocalOf { SnackbarHostState() }

/** What a screen shows: nothing yet, something, or why there is nothing. */
data class Load<T>(val value: T? = null, val error: String? = null)

/** A screen's work: one thing at a time, its failures said out loud. */
abstract class ScreenModel : ViewModel() {
    private val _busy = MutableStateFlow<String?>(null)

    /** Which action is running, for the button it belongs to. */
    val busy: StateFlow<String?> = _busy.asStateFlow()

    private val _messages = Channel<String>(Channel.BUFFERED)
    val messages = _messages.receiveAsFlow()

    fun say(text: String) {
        _messages.trySend(text)
    }

    /** Runs [block] unless something else is running. [onProblem] returns true for a failure the screen deals with itself. */
    fun act(name: String, onProblem: (ApiException) -> Boolean = { false }, block: suspend () -> Unit) {
        if (_busy.value != null) return
        _busy.value = name
        viewModelScope.launch {
            try {
                block()
            } catch (e: ApiException) {
                if (!onProblem(e)) say(e.message)
            } finally {
                _busy.value = null
            }
        }
    }
}

/** A screen that shows something from the API. It is fetched again each time the screen comes back to the front. */
open class LoadModel<T : Any>(private val fetch: suspend () -> T) : ScreenModel() {
    private val _state = MutableStateFlow(Load<T>())
    val state: StateFlow<Load<T>> = _state.asStateFlow()
    private var loading: Job? = null

    fun refresh() {
        loading?.cancel()
        loading = viewModelScope.launch { reload() }
    }

    fun retry() {
        _state.value = Load()
        refresh()
    }

    suspend fun reload() {
        try {
            show(apiCall { fetch() })
        } catch (e: ApiException) {
            // What is on screen already stays there
            if (_state.value.value == null) _state.value = Load(error = e.message)
        }
    }

    protected open fun show(value: T) {
        _state.value = Load(value)
    }
}

/** A view model built from the app's objects; [key] tells apart the same screen for two offers or two takeaways. */
@Composable
inline fun <reified VM : ViewModel> screenModel(key: String? = null, crossinline create: (AppContainer) -> VM): VM {
    val app = LocalApp.current
    return viewModel(key = key, factory = viewModelFactory { initializer { create(app) } })
}

/** Passes on what the model has to say. Returns the action that is running. */
@Composable
fun ScreenModel.listen(): String? {
    val say = LocalSay.current
    LaunchedEffect(this) { messages.collect { say(it) } }
    val running by busy.collectAsStateWithLifecycle()
    return running
}

@Composable
fun <T : Any> LoadModel<T>.current(): Load<T> {
    LifecycleResumeEffect(this) {
        refresh()
        onPauseOrDispose { }
    }
    val load by state.collectAsStateWithLifecycle()
    return load
}
