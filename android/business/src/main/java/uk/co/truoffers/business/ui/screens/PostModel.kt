package uk.co.truoffers.business.ui.screens

import android.content.Context
import android.net.Uri
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.OfferDraft
import uk.co.truoffers.business.core.PostStep
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.AppJson
import uk.co.truoffers.business.data.remote.SavedOfferDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.Files
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.OffersRoute
import uk.co.truoffers.business.ui.ScreenModel

/**
 * Writing an offer, one question at a time. What they have written outlives Android closing the app in the background;
 * nothing reaches the API until Save or the last button.
 */
class PostModel(private val app: AppContainer, private val saved: SavedStateHandle, private val offerId: String?) : ScreenModel() {
    @Serializable
    data class State(
        val draft: OfferDraft = OfferDraft(),
        val step: PostStep = PostStep.TYPE,
        /** They came from the last page, and go back to it */
        val fromReview: Boolean = false,
        /** Opened on the last page, with no steps behind it to go back through */
        val openedOnReview: Boolean = false,
    )

    /** What the API made of it. */
    data class Sent(val status: String, val changed: Boolean, val startsOn: String?)

    private val _state = MutableStateFlow(saved.get<String>(KEY)?.let { runCatching { AppJson.decodeFromString(State.serializer(), it) }.getOrNull() } ?: State().takeIf { offerId == null })

    /** Null while an offer that exists is being fetched. */
    val state: StateFlow<State?> = _state.asStateFlow()
    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()
    private val _sent = MutableStateFlow<Sent?>(null)
    val sent: StateFlow<Sent?> = _sent.asStateFlow()
    private val _plan = MutableStateFlow<String?>(null)

    /** Why their plan stops this, when it does */
    val plan: StateFlow<String?> = _plan.asStateFlow()
    private val _missing = MutableStateFlow<String?>(null)

    /** What is missing on this step, once they tried to go on */
    val missing: StateFlow<String?> = _missing.asStateFlow()

    private var start: OfferDraft = OfferDraft()
    private val orderLink get() = app.shops.current.value?.business?.orderUrl

    init {
        if (_state.value == null) fetch()
    }

    fun fetch() {
        val id = offerId ?: return
        _error.value = null
        viewModelScope.launch {
            try {
                val offer = apiCall { app.api.offer(id) }
                val draft = OfferDraft.from(offer)
                start = draft
                // A draft opens where it was left; one that is whole, or already out, at the last page
                val step = draft.firstProblem(orderLink)?.first?.takeIf { !draft.alreadyPosted } ?: PostStep.REVIEW
                set(State(draft, step, openedOnReview = step == PostStep.REVIEW))
            } catch (e: ApiException) {
                _error.value = e.message
            }
        }
    }

    private fun set(state: State) {
        _state.value = state
        saved[KEY] = AppJson.encodeToString(State.serializer(), state)
    }

    fun change(how: (OfferDraft) -> OfferDraft) {
        val now = _state.value ?: return
        _missing.value = null
        set(now.copy(draft = how(now.draft)))
    }

    fun next() {
        val now = _state.value ?: return
        val problem = now.draft.problem(now.step, orderLink)
        _missing.value = problem
        if (problem != null) return
        set(now.copy(step = if (now.fromReview) PostStep.REVIEW else PostStep.entries[now.step.ordinal + 1], fromReview = false))
    }

    /** From the last page to one of the steps, and back again with Done. */
    fun edit(step: PostStep) {
        val now = _state.value ?: return
        _missing.value = null
        set(now.copy(step = step, fromReview = true))
    }

    /** One step back. False on the first one: then it is the screen that closes. */
    fun back(): Boolean {
        val now = _state.value ?: return false
        _missing.value = null
        when {
            now.fromReview -> set(now.copy(step = PostStep.REVIEW, fromReview = false))
            now.openedOnReview || now.step == PostStep.TYPE -> return false
            else -> set(now.copy(step = PostStep.entries[now.step.ordinal - 1]))
        }
        return true
    }

    /** Whether leaving now would lose something. */
    val unsaved get() = _state.value?.let { it.draft != start } == true && _sent.value == null

    fun addPhoto(context: Context, uri: Uri) = act("photo") {
        val photo = Files.photo(context, uri)
        val url = apiCall { app.api.uploadImage(photo) }.url
        change { it.copy(imageUrl = url) }
    }

    fun saveDraft(nav: Nav) = act("save", ::stopped) {
        send(submit = false)
        _plan.value = null
        say("Saved to your drafts")
        nav.finish(OffersRoute)
    }

    fun post() {
        val now = _state.value ?: return
        val problem = now.draft.firstProblem(orderLink)
        if (problem != null) {
            set(now.copy(step = problem.first, fromReview = true))
            _missing.value = problem.second
            return
        }
        act("post", ::stopped) {
            // A paused offer stays paused when it is changed: sending it would switch it on
            val answer = send(submit = now.draft.wasStatus != "paused")
            _sent.value = Sent(answer.offer?.status ?: answer.decision.status, changed = now.draft.alreadyPosted, startsOn = now.draft.startsOn)
            saved.remove<String>(KEY)
            bestEffort { app.shops.refresh() }
        }
    }

    private suspend fun send(submit: Boolean): SavedOfferDto {
        val draft = checkNotNull(_state.value).draft
        val body = draft.toBody(submit)
        return apiCall { if (draft.offerId == null) app.api.createOffer(app.shops.id, body) else app.api.updateOffer(draft.offerId, body) }
    }

    private fun stopped(problem: ApiException): Boolean {
        if (!problem.needsPlan) return false
        _plan.value = problem.message
        return true
    }

    fun askForPlan(reason: String) {
        _plan.value = reason
    }

    fun closePlan() {
        _plan.value = null
    }

    fun another() {
        start = OfferDraft()
        set(State())
        _sent.update { null }
    }

    private companion object {
        const val KEY = "post"
    }
}
