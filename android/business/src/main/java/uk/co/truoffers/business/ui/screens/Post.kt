package uk.co.truoffers.business.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.compose.viewModel
import uk.co.truoffers.business.core.DealType
import uk.co.truoffers.business.core.OfferDraft
import uk.co.truoffers.business.core.PostStep
import uk.co.truoffers.business.core.WHOLE_ORDER
import uk.co.truoffers.business.core.channelWords
import uk.co.truoffers.business.core.daysWords
import uk.co.truoffers.business.core.parseDay
import uk.co.truoffers.business.core.weekdayDate
import uk.co.truoffers.business.core.whenWords
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.OffersRoute
import uk.co.truoffers.business.ui.PlanRoute
import uk.co.truoffers.business.ui.VerifyRoute
import uk.co.truoffers.business.ui.components.Badge
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Coupon
import uk.co.truoffers.business.ui.components.Failed
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.PercentMark
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.StatusBar
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.Waiting
import uk.co.truoffers.business.ui.components.bottomSpace
import uk.co.truoffers.business.ui.components.topSpace
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

@Composable
fun PostScreen(nav: Nav, offerId: String?) {
    val app = LocalApp.current
    val manage = app.shops.current.collectAsStateWithLifecycle().value ?: return
    val model = viewModel(key = "post $offerId") { PostModel(app, createSavedStateHandle(), offerId) }
    val busy = model.listen()
    val state by model.state.collectAsStateWithLifecycle()
    val sent by model.sent.collectAsStateWithLifecycle()
    val error by model.error.collectAsStateWithLifecycle()
    val missing by model.missing.collectAsStateWithLifecycle()
    val plan by model.plan.collectAsStateWithLifecycle()
    var leaving by rememberSaveable { mutableStateOf(false) }

    val result = sent
    if (result != null) {
        BackHandler { nav.finish(OffersRoute) }
        SentPage(result, manage, model, nav)
        return
    }
    val shown = state
    if (shown == null) {
        Page(null, nav::back) { if (error == null) Waiting() else Failed(error.orEmpty(), model::fetch) }
        return
    }
    val draft = shown.draft
    fun back() {
        if (!model.back()) if (model.unsaved) leaving = true else nav.back()
    }
    BackHandler(onBack = ::back)

    key(shown.step) {
        if (shown.step == PostStep.REVIEW) {
            ReviewPage(draft, manage, busy, ::back, model)
        } else {
            Page(
                title = when (shown.step) {
                    PostStep.TYPE -> "What’s the deal?"
                    PostStep.DEAL -> dealQuestion(draft.type)
                    PostStep.DETAILS -> "Give it a name."
                    PostStep.CLAIM -> "How do they claim it?"
                    else -> "When does it run?"
                },
                onBack = ::back,
                middle = { Progress(shown.step.ordinal + 1, Modifier.weight(1f)) },
                // One that is out already has nowhere to be kept half-changed
                action = if (draft.alreadyPosted) null else ({ TextLink("Save", { model.saveDraft(nav) }, enabled = busy == null) }),
                bottom = {
                    if (missing != null) Text(missing.orEmpty(), style = Type.Mid15, color = Tone.Danger)
                    BigButton(
                        when {
                            shown.fromReview -> "Done"
                            shown.step == PostStep.WHEN -> "Review"
                            else -> "Next"
                        },
                        model::next,
                    )
                },
            ) {
                when (shown.step) {
                    PostStep.TYPE -> TypeStep(draft, model)
                    PostStep.DEAL -> DealStep(draft, model)
                    PostStep.DETAILS -> DetailsStep(draft, busy, model)
                    PostStep.CLAIM -> ClaimStep(draft, manage, model)
                    else -> WhenStep(draft, manage, model)
                }
            }
        }
    }

    plan?.let { reason ->
        Sheet(if (manage.isOwner) "Time for a bigger plan?" else "Your plan doesn’t have this", model::closePlan, subtitle = reason) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (manage.isOwner) BigButton("See the plans", { model.closePlan(); nav.go(PlanRoute) })
                if (!draft.alreadyPosted && shown.step == PostStep.REVIEW) BigButton("Keep it as a draft", { model.saveDraft(nav) }, look = ButtonLook.PAPER, busy = busy == "save")
            }
        }
    }
    if (leaving) {
        Sheet(if (draft.alreadyPosted) "Leave without saving?" else "Keep it for later?", { leaving = false }, subtitle = if (draft.alreadyPosted) "Your changes will be lost." else null) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (draft.alreadyPosted) BigButton("Keep editing", { leaving = false }) else BigButton("Save as a draft", { leaving = false; model.saveDraft(nav) })
                BigButton("Throw it away", { leaving = false; nav.back() }, look = ButtonLook.DANGER)
            }
        }
    }
}

private fun dealQuestion(type: DealType) = when (type) {
    DealType.PERCENT, DealType.POUNDS -> "How much off?"
    DealType.TWO_FOR_ONE -> "Two for one on what?"
    DealType.FREEBIE -> "What are you giving away?"
    DealType.MEAL -> "What’s in the deal?"
    DealType.OTHER -> "Tell us the deal."
}

private const val STEPS = 5

@Composable
private fun Progress(step: Int, modifier: Modifier) {
    Row(modifier.semantics { contentDescription = "Step $step of $STEPS" }, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (i in 1..STEPS) Box(Modifier.weight(1f).height(6.dp).background(if (i <= step) Tone.Green else Tone.Line, RoundedCornerShape(3.dp)))
    }
}

// ---- The last page ----

@Composable
private fun ReviewPage(draft: OfferDraft, manage: ManageDto, busy: String?, onBack: () -> Unit, model: PostModel) {
    val shop = manage.business
    Page(
        if (draft.alreadyPosted) "Change your offer." else "Ready to go?",
        onBack,
        subtitle = "This is what customers see.",
        bottom = {
            BigButton(
                when {
                    draft.alreadyPosted -> "Save changes"
                    !shop.verified -> "Save it"
                    manage.plan.autoApprove -> if (draft.startsOn != null) "Schedule it" else "Put it live"
                    else -> "Send for review"
                },
                model::post,
                busy = busy == "post",
            )
            val words = when {
                !shop.verified -> "It goes out once we’ve checked the takeaway is yours."
                !manage.plan.autoApprove -> "${manage.plan.name} plan offers are checked by our team first."
                else -> null
            }
            if (words != null) Text(words, style = Type.Text14, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        },
    ) {
        Coupon(
            Tone.Green,
            top = {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(shop.name, style = Type.Bold15, color = Tone.White)
                    if (shop.verified) Glyph(LineIcons.Verified, Tone.Yellow, size = 18.dp, label = "Verified")
                }
                BigText(draft.shownTitle, style = Type.H32, color = Tone.White, modifier = Modifier.padding(top = 8.dp))
                Text(listOf(draft.item.ifBlank { if (draft.type == DealType.PERCENT || draft.type == DealType.POUNDS) WHOLE_ORDER else "" }, channelWords(draft.collection, draft.delivery)).filter { it.isNotEmpty() }.joinToString(". ", postfix = "."), style = Type.Mid14, color = Tone.OnGreenQuiet, modifier = Modifier.padding(top = 6.dp))
                if (draft.shownDescription.isNotBlank()) Text(draft.shownDescription, style = Type.Mid14, color = Tone.OnGreenQuiet)
            },
            bottom = {
                Text(whenWords(draft.days, draft.from, draft.until), style = Type.Mid14, color = Tone.White, modifier = Modifier.weight(1f))
                Badge(draft.claimedBy.label)
            },
        )
        Column {
            SettingRow("The deal", value = draft.shownBadge, onClick = { model.edit(PostStep.DEAL) })
            SettingRow("Title and photo", value = if (draft.imageUrl == null) "No photo" else "Photo added", onClick = { model.edit(PostStep.DETAILS) })
            SettingRow("Claimed by", value = draft.claimedBy.label, onClick = { model.edit(PostStep.CLAIM) })
            SettingRow("Runs", value = runSummary(draft), divider = false, onClick = { model.edit(PostStep.WHEN) })
        }
    }
}

private fun runSummary(draft: OfferDraft): String = listOfNotNull(
    daysWords(draft.days),
    parseDay(draft.startsOn)?.let { "from ${weekdayDate(it)}" },
    if (draft.keepRunning) null else parseDay(draft.endsOn)?.let { "until ${weekdayDate(it)}" },
).joinToString(", ")

// ---- After it ----

@Composable
private fun SentPage(sent: PostModel.Sent, manage: ManageDto, model: PostModel, nav: Nav) {
    StatusBar(light = false)
    val (title, body) = when (sent.status) {
        "active" -> if (sent.changed) "Saved. It’s live." to "Customers see your changes now." else "It’s live." to "Customers can see it now."
        "scheduled" -> "All set." to (parseDay(sent.startsOn)?.let { "It goes live on ${weekdayDate(it)}." } ?: "It goes live on its day.")
        "paused" -> "Saved." to "It’s still paused. Turn it on when you’re ready."
        "draft" -> "Saved." to "It goes out as soon as we’ve checked the takeaway is yours."
        else -> "Sent. We’ll take it from here." to "We’ll let you know the moment it’s live."
    }
    val claim = manage.openClaim?.takeIf { sent.status == "draft" && it.status in setOf("draft", "info_requested") }
    Column(Modifier.fillMaxSize().background(Tone.Yellow).verticalScroll(rememberScrollState()).padding(start = 24.dp, end = 24.dp, top = topSpace(104.dp), bottom = bottomSpace() - 10.dp)) {
        PercentMark(342.dp, Tone.Ink, Tone.White, Modifier.align(Alignment.CenterHorizontally))
        Spacer(Modifier.weight(1f).heightIn(min = 32.dp))
        BigText(title, style = Type.H40, modifier = Modifier.semantics { heading() })
        Text(body, style = Type.Mid16, modifier = Modifier.padding(top = 10.dp, bottom = 24.dp))
        if (claim != null) {
            BigButton("Finish proving it’s yours", { nav.swap(VerifyRoute(claim.id)) }, look = ButtonLook.WHITE)
            Plain("Later") { nav.finish(OffersRoute) }
        } else {
            BigButton("Done", { nav.finish(OffersRoute) }, look = ButtonLook.WHITE)
            if (!sent.changed) Plain("Post another", model::another)
        }
    }
}

/** A button that is only its words. */
@Composable
private fun ColumnScope.Plain(text: String, onClick: () -> Unit) {
    Box(Modifier.align(Alignment.CenterHorizontally).padding(top = 8.dp).heightIn(min = 56.dp).clickable(onClick = onClick).padding(horizontal = 24.dp), contentAlignment = Alignment.Center) {
        Text(text, style = Type.Bold16)
    }
}
