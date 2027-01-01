package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.data.PendingClaim
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.BusinessDto
import uk.co.truoffers.business.data.remote.MyClaimDto
import uk.co.truoffers.business.data.remote.NewBusinessDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.data.remote.list
import uk.co.truoffers.business.data.remote.text
import uk.co.truoffers.business.ui.AddShopRoute
import uk.co.truoffers.business.ui.ConfirmEmailRoute
import uk.co.truoffers.business.ui.CreateAccountRoute
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.ScreenModel
import uk.co.truoffers.business.ui.VerifyRoute
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Chevron
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.Waiting
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

/**
 * Finding a takeaway on TruOffers, or adding one. What they choose is kept while they make an account and confirm their
 * email, and the claim is started once both are done.
 */
class FindShopModel(private val app: AppContainer) : ScreenModel() {
    data class Search(val words: String = "", val results: List<BusinessDto>? = null, val searching: Boolean = false, val error: String? = null)

    private val _search = MutableStateFlow(Search())
    val search: StateFlow<Search> = _search.asStateFlow()
    private val _open = MutableStateFlow<List<MyClaimDto>>(emptyList())

    /** Claims they started before */
    val open: StateFlow<List<MyClaimDto>> = _open.asStateFlow()

    private val _alike = MutableStateFlow<List<JsonObject>>(emptyList())

    /** Listings that may be the takeaway they typed in */
    val alike: StateFlow<List<JsonObject>> = _alike.asStateFlow()

    private var typing: Job? = null
    private var adding: PendingClaim? = null

    /** The first screen after signing in also goes on with what they chose before. */
    suspend fun start(nav: Nav, carryOn: Boolean) {
        if (app.session.user.value == null) return
        bestEffort { _open.value = apiCall { app.api.myClaims() }.filter { it.open } }
        if (carryOn) app.shops.pendingClaim()?.let { choose(it, nav) }
    }

    fun type(words: String) {
        typing?.cancel()
        val wanted = words.trim()
        _search.value = _search.value.copy(words = words, error = null, searching = wanted.length >= 2, results = _search.value.results.takeIf { wanted.length >= 2 })
        if (wanted.length < 2) return
        typing = viewModelScope.launch {
            delay(300)
            _search.value = try {
                _search.value.copy(results = apiCall { app.api.searchBusinesses(wanted) }.items, searching = false)
            } catch (e: ApiException) {
                _search.value.copy(searching = false, error = e.message)
            }
        }
    }

    fun claim(id: String, name: String, nav: Nav) {
        _alike.value = emptyList()
        choose(PendingClaim(businessId = id, name = name), nav)
    }

    fun add(shop: NewBusinessDto, nav: Nav) = choose(PendingClaim(name = shop.name, new = shop), nav)

    /** None of the takeaways alike is theirs. */
    fun addAnyway(nav: Nav) {
        val pending = adding ?: return
        _alike.value = emptyList()
        choose(pending.copy(confirmNotDuplicate = true), nav)
    }

    fun dropAlike() {
        _alike.value = emptyList()
        viewModelScope.launch { bestEffort { app.shops.setPendingClaim(null) } }
    }

    private fun choose(pending: PendingClaim, nav: Nav) = act("claim", { failed(it, pending, nav) }) {
        app.shops.setPendingClaim(pending)
        val user = app.session.user.value
        when {
            user == null -> nav.go(CreateAccountRoute)
            !user.emailVerified -> nav.go(ConfirmEmailRoute)
            else -> nav.go(VerifyRoute(app.shops.startClaim(pending).id))
        }
    }

    private fun failed(problem: ApiException, pending: PendingClaim, nav: Nav): Boolean {
        // With no connection the choice is still good the next time the app opens
        if (problem.isOffline) return false
        val started = problem.details?.text("claimId")
        val matches = problem.details?.list("duplicates").orEmpty()
        if (problem.code == "possible_duplicates" && matches.isNotEmpty()) {
            adding = pending
            _alike.value = matches
            return true
        }
        viewModelScope.launch { bestEffort { app.shops.setPendingClaim(null) } }
        if (started != null) nav.go(VerifyRoute(started)) else say(problem.message)
        return true
    }

    fun signOut() = act("signOut") { app.session.signOut() }
}

@Composable
fun FindShopScreen(nav: Nav, start: Boolean) {
    val app = LocalApp.current
    val model = screenModel { FindShopModel(it) }
    val busy = model.listen()
    val search by model.search.collectAsStateWithLifecycle()
    val open by model.open.collectAsStateWithLifecycle()
    val alike by model.alike.collectAsStateWithLifecycle()
    val user by app.session.user.collectAsStateWithLifecycle()
    LaunchedEffect(model) { model.start(nav, carryOn = start) }

    Page(
        "Which one is yours?",
        onBack = if (start) null else nav::back,
        subtitle = "Many takeaways are already listed. Claim yours free.",
        action = if (start && user != null) ({ TextLink("Log out", model::signOut, color = Tone.Danger) }) else null,
        bottom = { BigButton("Mine isn’t here, add it", { nav.go(AddShopRoute) }, look = ButtonLook.PAPER) },
    ) {
        for (claim in open) {
            val shop = claim.business ?: continue
            Notice("Carry on with ${shop.name}", body = if (claim.status == "pending") "We’re checking it" else "You’ve started, but not finished", onClick = { nav.go(VerifyRoute(claim.id)) })
        }
        Field(
            search.words,
            model::type,
            placeholder = "Name or postcode",
            keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Search),
            leading = { Glyph(LineIcons.Search, Tone.Quiet) },
            trailing = if (search.words.isEmpty()) null else ({ Glyph(LineIcons.Close, Tone.Quiet, Modifier.clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button) { model.type("") }, label = "Clear") }),
        )
        val results = search.results
        when {
            busy == "claim" -> Waiting()
            search.error != null -> Text(search.error.orEmpty(), style = Type.Mid15, color = Tone.Danger)
            results == null && search.searching -> Waiting()
            results != null && results.isEmpty() && !search.searching -> Text("Nothing by that name. Try the postcode, or add yours below.", style = Type.Text15)
            results != null -> Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                results.forEachIndexed { i, shop -> ShopResult(shop, first = i == 0, onClick = { model.claim(shop.id, shop.name, nav) }) }
            }
        }
    }
    if (alike.isNotEmpty()) AlikeSheet(alike, model, nav)
}

@Composable
private fun ShopResult(shop: BusinessDto, first: Boolean, onClick: () -> Unit) {
    Panel(background = if (first) Tone.Mint else Tone.Paper, onClick = onClick, gap = 6.dp) {
        Text(shop.name, style = Type.Bold22)
        Text(shop.fullAddress, style = Type.Text15)
        Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            // Someone else may run it already: proving it is theirs opens a check by our team
            Text(if (shop.verified) "Already claimed. Is it yours?" else "This is mine", style = Type.Bold15, color = Tone.Green)
            Chevron(Tone.Green)
        }
    }
}

@Composable
private fun AlikeSheet(alike: List<JsonObject>, model: FindShopModel, nav: Nav) {
    Sheet("Is it one of these?", model::dropAlike, subtitle = "These look like yours and are already listed.") {
        Column {
            for (shop in alike) {
                val id = shop.text("_id") ?: continue
                val name = shop.text("name").orEmpty()
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 64.dp).clickable(role = Role.Button) { model.claim(id, name, nav) }.padding(vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(name, style = Type.Bold16)
                        Text(listOfNotNull(shop.text("address"), shop.text("town"), shop.text("postcode")).filter { it.isNotBlank() }.distinct().joinToString(", "), style = Type.Text14)
                    }
                    Chevron()
                }
                Divider()
            }
        }
        BigButton("No, add mine", { model.addAnyway(nav) })
    }
}

private val POSTCODE = Regex("^[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}$")

/** "b249ep" → "B24 9EP". Null when it isn't a whole postcode. */
internal fun tidyPostcode(text: String): String? {
    val compact = text.uppercase().filter { it.isLetterOrDigit() }
    if (compact.length !in 5..7) return null
    return (compact.dropLast(3) + " " + compact.takeLast(3)).takeIf { POSTCODE.matches(it) }
}

/** Enough of a UK number to send; the API checks it properly. */
internal fun looksLikePhone(text: String): Boolean = text.count { it.isDigit() } in 10..13

@Composable
fun AddShopScreen(nav: Nav) {
    val model = screenModel { FindShopModel(it) }
    val busy = model.listen()
    val alike by model.alike.collectAsStateWithLifecycle()
    var name by rememberSaveable { mutableStateOf("") }
    var address by rememberSaveable { mutableStateOf("") }
    var town by rememberSaveable { mutableStateOf("") }
    var postcode by rememberSaveable { mutableStateOf("") }
    var phone by rememberSaveable { mutableStateOf("") }
    var website by rememberSaveable { mutableStateOf("") }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    fun send() {
        val code = tidyPostcode(postcode)
        problem = when {
            name.trim().length < 2 -> "Add the takeaway’s name"
            address.trim().length < 3 -> "Add the street and number"
            code == null -> "Check the postcode, like B24 9EP"
            !looksLikePhone(phone) -> "Add the shop’s phone number"
            else -> null
        }
        if (problem == null && code != null) {
            model.add(NewBusinessDto(name.trim(), address.trim(), town.trim(), code, phone.trim(), website.trim().takeIf { it.isNotEmpty() }?.let(::withScheme)), nav)
        }
    }
    Page(
        "Add your takeaway.",
        nav::back,
        subtitle = "It’s free, and it takes a minute.",
        gap = 18.dp,
        bottom = {
            if (problem != null) Text(problem.orEmpty(), style = Type.Mid15, color = Tone.Danger)
            BigButton("Next", ::send, busy = busy == "claim")
        },
    ) {
        val words = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next)
        Field(name, { name = it.take(100); problem = null }, label = "Takeaway name", keyboard = words)
        Field(address, { address = it.take(200); problem = null }, label = "Street and number", placeholder = "9 Edwards Rd", keyboard = words)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Field(town, { town = it.take(80); problem = null }, Modifier.weight(1.3f), label = "Town or city", placeholder = "Birmingham", keyboard = words)
            Field(postcode, { postcode = it.take(8).uppercase(); problem = null }, Modifier.weight(1f), label = "Postcode", placeholder = "B24 9EP", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Next))
        }
        Field(phone, { phone = it.take(20); problem = null }, label = "Shop phone", placeholder = "0121 496 0123", hint = "We send a code to this number to check the shop is yours.", keyboard = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Next))
        Field(website, { website = it.trim().take(200) }, label = "Website, if you have one", placeholder = "yourtakeaway.co.uk", keyboard = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done))
    }
    if (alike.isNotEmpty()) AlikeSheet(alike, model, nav)
}

/** People type "dialacurry.co.uk"; the API wants the whole address. */
internal fun withScheme(url: String): String = if (url.startsWith("http://") || url.startsWith("https://")) url else "https://$url"
