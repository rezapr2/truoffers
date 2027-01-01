package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.bestEffort
import uk.co.truoffers.business.core.plainNumber
import uk.co.truoffers.business.core.pounds
import uk.co.truoffers.business.core.price
import uk.co.truoffers.business.core.shortDate
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.BillingDto
import uk.co.truoffers.business.data.remote.CheckoutBody
import uk.co.truoffers.business.data.remote.CouponBody
import uk.co.truoffers.business.data.remote.CouponDto
import uk.co.truoffers.business.data.remote.PaymentDto
import uk.co.truoffers.business.data.remote.PlanDto
import uk.co.truoffers.business.data.remote.SubscriptionDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.ShopRoute
import uk.co.truoffers.business.ui.VerifyRoute
import uk.co.truoffers.business.ui.components.AskSheet
import uk.co.truoffers.business.ui.components.Badge
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.NothingHere
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.Segments
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.TextSheet
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

private const val YEARLY = "annual"

/** They pay for it themselves, so a change is a change of what they pay. */
internal val SubscriptionDto.paid get() = price > 0 && !comp

internal fun PlanDto.price(interval: String) = if (interval == YEARLY) annualPrice else monthlyPrice

/** The same rule as the API (billing.service.ts changePlan): dearer by the month starts now, cheaper at the next renewal. */
internal fun startsNow(from: SubscriptionDto, plans: List<PlanDto>, to: PlanDto, interval: String): Boolean {
    fun aMonth(plan: PlanDto, i: String) = if (i == YEARLY) plan.annualPrice / 12 else plan.monthlyPrice
    val now = plans.firstOrNull { it.key == from.planKey } ?: return true
    return aMonth(to, interval) >= aMonth(now, from.interval)
}

/** "20% off for 3 months", "£5 off your first payment". */
internal fun couponWords(coupon: CouponDto): String {
    val off = coupon.percentOff?.takeIf { it > 0 }?.let { "${plainNumber(it)}% off" } ?: "${pounds(coupon.amountOff ?: 0.0)} off"
    return when (coupon.duration) {
        "repeating" -> "$off for ${coupon.durationInMonths ?: 1} months"
        "forever" -> "$off every payment"
        else -> "$off your first payment"
    }
}

class PlanModel(private val app: AppContainer, private val id: String) : LoadModel<BillingDto>({
    bestEffort { app.shops.refresh() }
    app.api.billing(id)
}) {
    private val _coupons = MutableStateFlow<Map<String, CouponDto>>(emptyMap())

    /** The discount code they typed, by the plans it works on */
    val coupons: StateFlow<Map<String, CouponDto>> = _coupons.asStateFlow()

    fun checkCoupon(code: String, plans: List<PlanDto>, interval: String) {
        if (code.isBlank()) {
            _coupons.value = emptyMap()
            return
        }
        act("coupon") {
            var refusal: ApiException? = null
            val found = mutableMapOf<String, CouponDto>()
            for (plan in plans) {
                try {
                    found[plan.key] = apiCall { app.api.previewCoupon(CouponBody(code.trim().uppercase(), plan.key, interval)) }
                } catch (e: ApiException) {
                    refusal = e
                }
            }
            _coupons.value = found
            if (found.isEmpty()) refusal?.let { throw it }
            found.values.firstOrNull()?.let { say("${couponWords(it)}. Now pick your plan.") }
        }
    }

    fun start(plan: PlanDto, interval: String, nav: Nav) = act(plan.key) {
        val answer = apiCall { app.api.checkout(id, CheckoutBody(plan.key, interval, _coupons.value[plan.key]?.code)) }
        // The plan switches on once Stripe says it is paid; this page looks again when they come back to it
        if (answer.url != null) nav.web(answer.url) else done("You’re on ${plan.name}")
    }

    fun change(plan: PlanDto, interval: String, nav: Nav) = act(plan.key) {
        val answer = apiCall { app.api.changePlan(id, CheckoutBody(plan.key, interval)) }
        if (answer.url != null) nav.web(answer.url) else done("Your change to ${plan.name} is saved")
    }

    fun cancel() = act("cancel") {
        apiCall { app.api.cancelPlan(id) }
        done("Your plan is cancelled")
    }

    fun keep() = act("keep") {
        apiCall { app.api.resumePlan(id) }
        done("Your plan carries on")
    }

    fun card(nav: Nav) = act("card") { apiCall { app.api.billingPortal(id) }.url?.let(nav::web) }

    private suspend fun done(words: String) {
        reload()
        say(words)
    }
}

@Composable
fun PlanScreen(nav: Nav) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    if (!manage.isOwner) {
        Page("Plan", nav::back) { NothingHere("For owners", "Ask an owner of ${manage.business.name} to change the plan.") }
        return
    }
    val model = screenModel("plan ${manage.business.id}") { PlanModel(it, manage.business.id) }
    val busy = model.listen()
    val load = model.current()
    val coupons by model.coupons.collectAsStateWithLifecycle()
    // Until they pick one: what they pay by already
    var picked by rememberSaveable { mutableStateOf<String?>(null) }
    val interval = picked ?: load.value?.subscription?.interval ?: "monthly"
    var changing by rememberSaveable { mutableStateOf<String?>(null) }
    var cancelling by rememberSaveable { mutableStateOf(false) }
    var coupon by rememberSaveable { mutableStateOf(false) }
    var invoices by rememberSaveable { mutableStateOf(false) }

    Page("Pick your plan", nav::back, subtitle = "0% commission on every plan.", gap = 18.dp) {
        Loaded(load, model::retry) { billing ->
            val sub = billing.subscription
            val (free, paid) = billing.plans.sortedBy { it.sortOrder }.partition { it.monthlyPrice <= 0 }
            fun nameOf(key: String) = billing.plans.firstOrNull { it.key == key }?.name ?: key
            val until = shortDate(sub?.currentPeriodEnd)
            when {
                !billing.canBuy -> Notice("Get verified first", body = "Then you can pick a plan.", icon = LineIcons.Verified, onClick = { manage.openClaim?.let { nav.go(VerifyRoute(it.id)) } ?: nav.tab(ShopRoute) })
                sub == null -> Unit
                sub.status == "past_due" -> Notice("Your last payment failed", body = "Update your card to keep your plan.", icon = LineIcons.Card, onClick = { model.card(nav) })
                sub.cancelAtPeriodEnd -> Notice("Your plan ends on $until", body = "Tap to keep ${billing.plan.name}.", onClick = model::keep)
                sub.pendingPlanKey != null -> Notice("You move to ${nameOf(sub.pendingPlanKey)} on $until", body = "Tap to keep ${billing.plan.name}.", onClick = model::keep)
            }
            Segments(listOf("monthly" to "Monthly", YEARLY to "Yearly, 2 months free"), interval, { picked = it }, weight = { if (it == YEARLY) 1.7f else 1f })

            (paid + free).forEachIndexed { i, plan ->
                val onIt = plan.key == billing.plan.key
                val current = onIt && (sub == null || !sub.paid || sub.interval == interval || plan.monthlyPrice <= 0)
                PlanCard(
                    plan, interval,
                    look = if (plan.monthlyPrice <= 0) PlanLook.PAPER else if (i == 0) PlanLook.GREEN else PlanLook.MINT,
                    tag = if (onIt) "Your plan" else if (plan.key == billing.business.plannedPlanKey && sub == null) "Your pick" else null,
                    note = when {
                        onIt && sub?.comp == true -> "On us: nothing to pay."
                        current && sub != null && sub.paid && !sub.cancelAtPeriodEnd && until.isNotEmpty() -> "Renews on $until."
                        coupons[plan.key] != null && sub?.paid != true -> coupons.getValue(plan.key).let { "${it.code}: ${couponWords(it)}." }
                        plan.trialDays > 0 && sub == null -> "Free for the first ${plan.trialDays} days."
                        else -> null
                    },
                    button = when {
                        current -> null
                        plan.monthlyPrice <= 0 -> if (sub != null && !sub.cancelAtPeriodEnd && sub.paid) "Cancel and move to ${plan.name}" else null
                        onIt && sub?.paid == true -> if (interval == YEARLY) "Pay yearly" else "Pay monthly"
                        sub?.paid == true -> "Switch to ${plan.name}"
                        else -> "Choose ${plan.name}"
                    },
                    enabled = busy == null && (billing.canBuy || plan.monthlyPrice <= 0),
                    busy = busy == plan.key || (busy == "cancel" && plan.monthlyPrice <= 0),
                ) {
                    when {
                        plan.monthlyPrice <= 0 -> cancelling = true
                        sub?.paid == true -> changing = plan.key
                        else -> model.start(plan, interval, nav)
                    }
                }
            }
            Column {
                if (sub?.paid != true) SettingRow("Discount code", value = coupons.values.firstOrNull()?.code ?: if (busy == "coupon") "Checking…" else "Add", icon = LineIcons.Ticket, enabled = busy == null, onClick = { coupon = true })
                if (billing.stripeEnabled && billing.business.hasStripeCustomer) SettingRow("Update card", icon = LineIcons.Card, enabled = busy == null, onClick = { model.card(nav) })
                SettingRow("Invoices", value = if (billing.payments.isEmpty()) "None yet" else "${billing.payments.size}", icon = LineIcons.Document, divider = false, onClick = if (billing.payments.isEmpty()) null else ({ invoices = true }))
            }
            if (billing.canBuy && sub?.paid != true) Text("You pay on a secure Stripe page, then close it to come back.", style = Type.Text13, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())

            billing.plans.firstOrNull { it.key == changing }?.let { to ->
                if (sub != null) AskSheet(
                    if (to.key == sub.planKey) "Pay for ${to.name} ${if (interval == YEARLY) "yearly" else "monthly"}?" else "Move to ${to.name}?",
                    changeBody(sub, billing.plans, to, interval),
                    "Yes, change it", { model.change(to, interval, nav) }, { changing = null },
                )
            }
            if (cancelling) AskSheet("Cancel your plan?", if (until.isEmpty()) "You move to Free at the end of what you’ve paid for." else "You keep ${billing.plan.name} until $until, then move to Free.", "Cancel my plan", model::cancel, { cancelling = false }, no = "Keep it", danger = true)
            if (coupon) TextSheet("Discount code", coupons.values.firstOrNull()?.code.orEmpty(), { model.checkCoupon(it, paid, interval) }, { coupon = false }, placeholder = "WELCOME20", max = 40, capitals = KeyboardCapitalization.Characters, saveLabel = "Use it", clearLabel = "Take it off")
            if (invoices) InvoicesSheet(billing.payments, nav) { invoices = false }
        }
    }
}

internal fun changeBody(sub: SubscriptionDto, plans: List<PlanDto>, to: PlanDto, interval: String): String {
    val cost = "${price(to.price(interval))}${vat(to)} ${if (interval == YEARLY) "a year" else "a month"}"
    return if (startsNow(sub, plans, to, interval)) "It starts now, at $cost. We charge the difference to your card today."
    else "It starts on ${shortDate(sub.currentPeriodEnd)}, at $cost. Until then nothing changes."
}

private fun vat(plan: PlanDto) = if (plan.pricesIncludeVat) "" else " + VAT"

private enum class PlanLook { GREEN, MINT, PAPER }

@Composable
private fun PlanCard(plan: PlanDto, interval: String, look: PlanLook, tag: String?, note: String?, button: String?, enabled: Boolean, busy: Boolean, onClick: () -> Unit) {
    val green = look == PlanLook.GREEN
    val color = if (green) Tone.White else Tone.Ink
    val quiet = if (green) Tone.OnGreenQuiet else Tone.Quiet
    Panel(background = when (look) { PlanLook.GREEN -> Tone.Green; PlanLook.MINT -> Tone.Mint; PlanLook.PAPER -> Tone.Paper }, shape = RoundedCornerShape(24.dp), padding = PaddingValues(22.dp), gap = 14.dp) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(plan.name, style = Type.Bold20, color = color, modifier = Modifier.weight(1f))
            val badge = tag ?: plan.badgeText?.takeIf { it.isNotBlank() }
            if (badge != null) Badge(badge, if (tag == "Your plan") Tone.Ink else Tone.Yellow, if (tag == "Your plan") Tone.White else Tone.Ink)
        }
        val cost = plan.price(interval)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BigText(pounds(cost), style = Type.H40, color = color, modifier = Modifier.alignByBaseline())
            Text(if (cost <= 0) "for good" else (if (interval == YEARLY) "a year" else "a month") + if (plan.pricesIncludeVat) ", VAT included" else " + VAT", style = Type.Mid14, color = quiet, modifier = Modifier.alignByBaseline())
        }
        if (note != null) Text(note, style = Type.Bold15, color = if (green) Tone.Yellow else Tone.Green)
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (feature in plan.features) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Glyph(LineIcons.Check, color, size = 18.dp, weight = 2.6f)
                    Text(feature, style = Type.Mid15, color = color)
                }
            }
        }
        if (button != null) BigButton(button, onClick, look = when (look) { PlanLook.GREEN -> ButtonLook.YELLOW; PlanLook.MINT -> ButtonLook.GREEN; PlanLook.PAPER -> ButtonLook.WHITE }, enabled = enabled, busy = busy)
    }
}

@Composable
private fun InvoicesSheet(payments: List<PaymentDto>, nav: Nav, onClose: () -> Unit) = Sheet("Invoices", onClose) {
    Column(Modifier.padding(bottom = 4.dp)) {
        for (payment in payments) {
            SettingRow(
                payment.description.ifBlank { payment.number ?: "Payment" },
                detail = listOfNotNull(shortDate(payment.paidAt ?: payment.createdAt).ifEmpty { null }, paymentState(payment.status)).joinToString(", "),
                value = price(payment.total),
                divider = payment != payments.last(),
                onClick = { nav.web(payment.pdfUrl ?: payment.hostedUrl ?: "/dashboard/billing/invoices/${payment.id}") },
            )
        }
    }
}

private fun paymentState(status: String): String? = when (status) {
    "paid" -> null
    "failed" -> "not paid"
    "refunded" -> "refunded"
    "partially_refunded" -> "partly refunded"
    else -> status.replace('_', ' ').ifEmpty { null }
}
