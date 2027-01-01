package uk.co.truoffers.business.ui.screens

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.count
import uk.co.truoffers.business.core.counted
import uk.co.truoffers.business.core.orNull
import uk.co.truoffers.business.core.parseDay
import uk.co.truoffers.business.core.pounds
import uk.co.truoffers.business.core.shortDate
import uk.co.truoffers.business.core.ukToday
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.InsightsDto
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.data.remote.number
import uk.co.truoffers.business.data.remote.text
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.PlanRoute
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Figure
import uk.co.truoffers.business.ui.components.LineIcon
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Segments
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.StatusBar
import uk.co.truoffers.business.ui.components.scrollsUnderClock
import uk.co.truoffers.business.ui.components.topSpace
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type
import java.io.IOException

/** The figures, and what the plan that has all of them costs, for an owner whose plan doesn't. */
data class Stats(val insights: InsightsDto, val upgrade: String?)

class StatsModel(private val app: AppContainer, private val id: String, private val days: Int) : LoadModel<Stats>({
    val insights = app.api.insights(id, days)
    val standard = if (insights.full || app.shops.current.value?.isOwner != true) null else orNull { app.api.billing(id).plans.firstOrNull { it.key == "standard" } }
    Stats(insights, standard?.let { "On ${it.name}, ${pounds(it.monthlyPrice)}/mo" })
}) {
    fun export(context: Context, to: Uri) = act("export") {
        val bytes = apiCall { app.api.insightsCsv(id, days) }.bytes()
        withContext(Dispatchers.IO) {
            try {
                context.contentResolver.openOutputStream(to)?.use { it.write(bytes) } ?: throw IOException()
            } catch (_: IOException) {
                throw ApiException(ApiException.UNKNOWN, "We couldn’t save the file there. Try another folder.")
            }
        }
        say("Saved")
    }
}

@Composable
fun StatsScreen(nav: Nav) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    val id = manage.business.id
    var days by rememberSaveable { mutableIntStateOf(30) }
    StatusBar(light = false)
    Column(Modifier.fillMaxSize().background(Tone.White).scrollsUnderClock().padding(start = 24.dp, end = 24.dp, top = topSpace(64.dp), bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
        BigText("Stats", style = Type.H36, modifier = Modifier.semantics { heading() })
        Segments(listOf(7 to "7 days", 30 to "30 days", 90 to "90 days"), days, { days = it })
        val model = screenModel("stats $id $days") { StatsModel(it, id, days) }
        val busy = model.listen()
        val load = model.current()
        Loaded(load, model::retry) { stats -> if (stats.insights.full) FullStats(stats.insights, busy, model) else FreeStats(stats, manage, nav) }
    }
}

@Composable
private fun ColumnScope.FreeStats(stats: Stats, manage: ManageDto, nav: Nav) {
    val insights = stats.insights
    val views = insights.total("impressions")
    Column {
        BigNumber(count(views), 88, Modifier.offset(x = (-4).dp), color = Tone.Green)
        Text(if (views == 1) "time your offers were seen" else "times your offers were seen", style = Type.Mid18)
    }
    ViewsChart(insights, 100)
    Column {
        busiest(insights)?.let { SettingRow("Busiest day", value = it, icon = LineIcons.Trend) }
        SettingRow("Shop page views", value = count(insights.total("profileViews")), icon = LineIcons.Shop, divider = false)
    }
    if (manage.isOwner) Notice("See clicks and calls", body = stats.upgrade ?: "On the Standard plan", icon = LineIcons.Lock, onClick = { nav.go(PlanRoute) })
}

@Composable
private fun ColumnScope.FullStats(insights: InsightsDto, busy: String?, model: StatsModel) {
    val context = LocalContext.current
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri -> if (uri != null) model.export(context, uri) }
    val views = insights.total("impressions")
    Column {
        BigNumber(count(views), 92, Modifier.offset(x = (-4).dp), color = Tone.Green)
        Text("${if (views == 1) "view" else "views"} in ${insights.days} days", style = Type.Mid18)
    }
    ViewsChart(insights, 110)
    Row {
        Figure(count(insights.total("orderClicks")), "Order clicks", Modifier.weight(1f))
        Figure(count(insights.total("redeemTaps")), "Redeem taps", Modifier.weight(1f))
    }
    Divider()
    if (insights.offers.isNotEmpty()) {
        Column(verticalArrangement = Arrangement.spacedBy(20.dp)) {
            Text("By offer", style = Type.Bold18, modifier = Modifier.semantics { heading() })
            val offers = insights.offers.sortedByDescending { it.number("impressions") }.take(8)
            val most = offers.maxOf { it.number("impressions") }.coerceAtLeast(1)
            for (offer in offers) {
                val seen = offer.number("impressions")
                Column(Modifier.semantics(mergeDescendants = true) { }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(offer.text("title").orEmpty(), style = Type.Mid16, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text(counted(offer.number("orderClicks"), "click"), style = Type.Text14)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        // Room is kept at the end for the longest bar's number
                        val part = (seen.toFloat() / most * 0.82f).coerceAtLeast(0.02f)
                        Box(Modifier.fillMaxWidth(part).height(14.dp).background(if (seen > 0) Tone.Green else Tone.Line, RoundedCornerShape(5.dp)))
                        Text(count(seen), style = Type.Bold14, maxLines = 1, softWrap = false)
                    }
                }
            }
        }
    }
    val more = MORE.filter { (key, _, _) -> insights.metrics.any { it.key == key } }
    Column {
        busiest(insights)?.let { SettingRow("Busiest day", value = it, icon = LineIcons.Trend, divider = more.isNotEmpty()) }
        more.forEachIndexed { i, (key, label, icon) -> SettingRow(label, value = count(insights.total(key)), icon = icon, divider = i < more.lastIndex) }
    }
    if (insights.canExport) BigButton("Export CSV", { save.launch("truoffers-stats-${ukToday()}.csv") }, look = ButtonLook.PAPER, icon = LineIcons.Download, busy = busy == "export")
    Spacer(Modifier.height(2.dp))
}

private val MORE: List<Triple<String, String, LineIcon>> = listOf(
    Triple("profileViews", "Shop page views", LineIcons.Shop),
    Triple("offerViews", "Offer page views", LineIcons.Tag),
    Triple("calls", "Calls", LineIcons.Phone),
    Triple("codeCopies", "Codes copied", LineIcons.Copy),
    Triple("directions", "Directions", LineIcons.Pin),
    Triple("newFollowers", "New followers", LineIcons.People),
    Triple("foodbellOrders", "Foodbell orders", LineIcons.Sync),
)

/** "29 Dec, 11 views". Null before anyone has seen anything. */
internal fun busiest(insights: InsightsDto): String? {
    val best = insights.series.maxByOrNull { it.number("impressions") } ?: return null
    val views = best.number("impressions")
    val day = parseDay(best.text("day")) ?: return null
    return if (views == 0) null else "${shortDate(day)}, ${counted(views, "view")}"
}

/** A bar a day, with a grey dash for a day without views. */
@Composable
private fun ViewsChart(insights: InsightsDto, height: Int) {
    val days = insights.series
    if (days.isEmpty()) return
    val most = days.maxOf { it.number("impressions") }.coerceAtLeast(1)
    val first = parseDay(days.first().text("day"))
    val last = parseDay(days.last().text("day"))
    Column(Modifier.semantics(mergeDescendants = true) { contentDescription = "Views each day from ${first?.let { shortDate(it) }} to ${last?.let { shortDate(it) }}. ${busiest(insights)?.let { "Busiest: $it." }.orEmpty()}" }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth().height(height.dp), horizontalArrangement = Arrangement.spacedBy(if (days.size <= 14) 5.dp else if (days.size <= 31) 3.dp else 1.dp), verticalAlignment = Alignment.Bottom) {
            for (day in days) {
                val views = day.number("impressions")
                if (views == 0) {
                    Box(Modifier.weight(1f).height(4.dp).background(Tone.Line, RoundedCornerShape(2.dp)))
                } else {
                    Box(Modifier.weight(1f).fillMaxHeight((views.toFloat() / most).coerceAtLeast(0.06f)).background(Tone.Green, RoundedCornerShape(if (days.size <= 14) 5.dp else 4.dp)))
                }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(first?.let { shortDate(it) }.orEmpty(), style = Type.Text13)
            Text(last?.let { shortDate(it) }.orEmpty(), style = Type.Text13)
        }
    }
}
