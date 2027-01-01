package uk.co.truoffers.business.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.DayHours
import uk.co.truoffers.business.core.Sitting
import uk.co.truoffers.business.core.WEEK
import uk.co.truoffers.business.core.comingHolidays
import uk.co.truoffers.business.core.holidayNotice
import uk.co.truoffers.business.core.parseDay
import uk.co.truoffers.business.core.parseTime
import uk.co.truoffers.business.core.ukToday
import uk.co.truoffers.business.core.weekdayDate
import uk.co.truoffers.business.data.remote.HolidayHoursDto
import uk.co.truoffers.business.ui.HolidaysRoute
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.ScreenModel
import uk.co.truoffers.business.ui.components.AskSheet
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.DaySheet
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Panel
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.Switch
import uk.co.truoffers.business.ui.components.TextLink
import uk.co.truoffers.business.ui.components.TimeSheet
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type
import java.time.LocalTime

class HoursModel(private val app: AppContainer) : ScreenModel() {
    fun save(week: Map<String, DayHours>, nav: Nav) = act("save") {
        app.shops.update(buildJsonObject {
            putJsonObject("openingHours") { for ((day, hours) in week) if (hours.known) put(day, hours.text()) }
        })
        say("Saved")
        nav.back()
    }

    fun saveHolidays(list: List<HolidayHoursDto>) = act("save") {
        app.shops.update(buildJsonObject {
            putJsonArray("holidayHours") { for (day in list) add(buildJsonObject { put("date", JsonPrimitive(day.date)); put("hours", JsonPrimitive(day.hours)) }) }
        })
        say("Saved")
    }
}

private fun dayName(day: String) = day.replaceFirstChar { it.uppercase() }

/** Two sittings on two lines: "12:00 – 14:00" over "17:00 – 23:00". */
private fun DayHours.lines() = shown().replace(", ", "\n")

/** Keeps hours that aren’t saved yet while another screen is open. */
private val WeekSaver = Saver<Map<String, DayHours>, ArrayList<String>>(
    save = { week -> ArrayList(WEEK.map { week.getValue(it).text() }) },
    restore = { texts -> WEEK.zip(texts).associate { (day, text) -> day to DayHours.parse(text) } },
)

@Composable
fun HoursScreen(nav: Nav) {
    val shop = LocalApp.current.shops.current.collectAsStateWithLifecycle().value?.business ?: return
    val model = screenModel("hours ${shop.id}") { HoursModel(it) }
    val busy = model.listen()
    val saved = remember(shop.openingHours) { WEEK.associateWith { DayHours.parse(shop.openingHours[it]) } }
    var week by rememberSaveable(shop.openingHours, stateSaver = WeekSaver) { mutableStateOf(saved) }
    var leaving by rememberSaveable { mutableStateOf(false) }
    val leave = { if (week == saved) nav.back() else leaving = true }
    BackHandler(enabled = week != saved) { leave() }
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    val today = ukToday()
    val holiday = comingHolidays(shop.postcode, today, within = 21).firstOrNull { h -> shop.holidayHours.none { it.date == h.date.toString() } }

    Page("Opening hours", leave, gap = 24.dp, bottom = { BigButton("Save hours", { model.save(week, nav) }, enabled = week != saved, busy = busy == "save") }) {
        if (shop.openingHoursSource == "google") Notice("From your Google listing", body = "Check them, then save to make them yours.", background = Tone.Mint)
        Column {
            for (day in WEEK) {
                val hours = week.getValue(day)
                Row(Modifier.fillMaxWidth().heightIn(min = 60.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Row(Modifier.weight(1f).heightIn(min = 60.dp).clickable(role = Role.Button, onClickLabel = "Change the times") { editing = day }, verticalAlignment = Alignment.CenterVertically) {
                        Text(dayName(day), style = Type.Mid16, modifier = Modifier.weight(1f))
                        Text(hours.lines(), style = Type.Bold16, color = if (hours.open) Tone.Ink else Tone.Quiet, textAlign = TextAlign.End)
                    }
                    Switch(hours.open, "${dayName(day)}, open", { on ->
                        // Opening a day copies the hours of the day before it, as most shops keep the same ones
                        week = week + (day to if (!on) DayHours(closed = true) else saved.getValue(day).takeIf { it.open } ?: week.values.firstOrNull { it.open && it.sittings.isNotEmpty() } ?: DayHours.EVENING)
                    })
                }
                if (day != WEEK.last()) Divider()
            }
        }
        if (holiday != null) {
            Notice(holidayNotice(holiday, today), body = "Set your holiday hours", icon = LineIcons.Calendar, onClick = { nav.go(HolidaysRoute) })
        } else {
            SettingRow("Holiday hours", value = if (shop.holidayHours.isEmpty()) "None" else "${shop.holidayHours.size} set", icon = LineIcons.Calendar, divider = false, onClick = { nav.go(HolidaysRoute) })
        }
    }
    if (leaving) AskSheet("Leave without saving?", "Your new hours won’t be kept.", "Leave", nav::back, { leaving = false }, no = "Keep editing", danger = true)
    editing?.let { day ->
        DayHoursSheet(dayName(day), week.getValue(day), { week = week + (day to it) }, { editing = null }, onEveryDay = { hours -> week = WEEK.associateWith { hours } })
    }
}

/** One day's hours: closed, one sitting, or two with a break between. */
@Composable
private fun DayHoursSheet(title: String, start: DayHours, onSave: (DayHours) -> Unit, onClose: () -> Unit, onEveryDay: ((DayHours) -> Unit)? = null, clear: Pair<String, () -> Unit>? = null) {
    var sittings by remember { mutableStateOf(start.sittings.ifEmpty { DayHours.EVENING.sittings }) }
    // Which time is being picked: the sitting, and whether it is when it opens
    var picking by remember { mutableStateOf<Pair<Int, Boolean>?>(null) }
    Sheet(title, onClose) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            sittings.forEachIndexed { i, sitting ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    HourCard("Open", sitting.open, Modifier.weight(1f)) { picking = i to true }
                    HourCard("Close", sitting.close, Modifier.weight(1f)) { picking = i to false }
                }
            }
            if (sittings.size == 1) TextLink("Add a second sitting", { sittings = listOf(Sitting("12:00", "14:00")) + sittings })
            else TextLink("One sitting only", { sittings = sittings.takeLast(1) })
        }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            BigButton("Done", { onSave(DayHours(sittings)); onClose() })
            if (onEveryDay != null) BigButton("Use these every day", { onEveryDay(DayHours(sittings)); onClose() }, look = ButtonLook.PAPER, height = 48.dp)
            BigButton("Closed all day", { onSave(DayHours(closed = true)); onClose() }, look = ButtonLook.PAPER, height = 48.dp)
            if (clear != null) BigButton(clear.first, { clear.second(); onClose() }, look = ButtonLook.PAPER, height = 48.dp)
        }
    }
    picking?.let { (i, opens) ->
        val sitting = sittings[i]
        TimeSheet(if (opens) "Opens at" else "Closes at", if (opens) sitting.open else sitting.close, { time ->
            sittings = sittings.mapIndexed { n, s -> if (n != i) s else if (opens) s.copy(open = time) else s.copy(close = time) }.sortedBy { parseTime(it.open) ?: LocalTime.MIN }
        }, { picking = null })
    }
}

@Composable
private fun HourCard(label: String, time: String, modifier: Modifier, onClick: () -> Unit) {
    Panel(modifier, gap = 0.dp, padding = PaddingValues(horizontal = 20.dp, vertical = 14.dp), onClick = onClick) {
        Text(label, style = Type.Mid14, color = Tone.Quiet)
        BigText(time, style = Type.H28)
    }
}

// ---- Bank holidays and days off ----

@Composable
fun HolidaysScreen(nav: Nav) {
    val shop = LocalApp.current.shops.current.collectAsStateWithLifecycle().value?.business ?: return
    val model = screenModel("holidays ${shop.id}") { HoursModel(it) }
    val busy = model.listen()
    val today = ukToday()
    val holidays = comingHolidays(shop.postcode, today, within = 180)
    // Days that have gone don't matter any more, and go the next time the list is saved
    val set = shop.holidayHours.filter { h -> parseDay(h.date)?.isBefore(today) == false }
    val days = (holidays.map { it.date } + set.mapNotNull { parseDay(it.date) }).distinct().sorted()
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    var adding by rememberSaveable { mutableStateOf(false) }

    Page("Holiday hours", nav::back, subtitle = "For bank holidays, and any other day that isn’t as usual.", bottom = { BigButton("Add another day", { adding = true }, look = ButtonLook.PAPER, busy = busy == "save") }) {
        Column {
            days.forEachIndexed { i, day ->
                val mine = set.firstOrNull { it.date == day.toString() }
                SettingRow(
                    holidays.firstOrNull { it.date == day }?.name ?: weekdayDate(day),
                    detail = if (holidays.any { it.date == day }) weekdayDate(day) else null,
                    value = mine?.let { DayHours.parse(it.hours).lines() } ?: "As usual",
                    divider = i < days.lastIndex,
                    enabled = busy == null,
                    onClick = { editing = day.toString() },
                )
            }
        }
    }
    editing?.let { day ->
        val mine = set.firstOrNull { it.date == day }
        val usual = parseDay(day)?.let { DayHours.parse(shop.openingHours[it.dayOfWeek.name.lowercase()]) }
        val others = set.filter { it.date != day }
        DayHoursSheet(
            parseDay(day)?.let { date -> holidays.firstOrNull { it.date == date }?.name ?: weekdayDate(date) }.orEmpty(),
            mine?.let { DayHours.parse(it.hours) } ?: usual ?: DayHours.EVENING,
            { model.saveHolidays((others + HolidayHoursDto(day, it.text())).sortedBy { h -> h.date }) },
            { editing = null },
            clear = if (mine != null) "Open as usual" to { model.saveHolidays(others) } else null,
        )
    }
    if (adding) DaySheet(null, { editing = it.toString() }, { adding = false }, from = today)
}
