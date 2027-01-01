package uk.co.truoffers.business.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import uk.co.truoffers.business.core.amountOf
import uk.co.truoffers.business.core.parseTime
import uk.co.truoffers.business.core.plainNumber
import uk.co.truoffers.business.core.timeText
import uk.co.truoffers.business.core.ukToday
import uk.co.truoffers.business.ui.LocalMessages
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

/** What slides up when a row is tapped: one question, answered, and gone. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(title: String, onClose: () -> Unit, subtitle: String? = null, content: @Composable ColumnScope.() -> Unit) {
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Tone.White, contentColor = Tone.Ink) {
        Column(Modifier.fillMaxWidth().imePadding()) {
            Column(
                Modifier.fillMaxWidth().weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(title, style = Type.Bold22, modifier = Modifier.semantics { heading() })
                    if (subtitle != null) Text(subtitle, style = Type.Text15)
                }
                content()
            }
            LocalMessages.current.currentSnackbarData?.let { said ->
                Text(
                    said.visuals.message,
                    style = Type.Mid15,
                    color = Tone.White,
                    modifier = Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, bottom = 20.dp).background(Tone.Ink, RoundedCornerShape(16.dp)).padding(16.dp).semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
        }
    }
}

/** Typing some words. [check] says what is wrong with them, or null. */
@Composable
fun TextSheet(
    title: String,
    value: String,
    onSave: (String) -> Unit,
    onClose: () -> Unit,
    subtitle: String? = null,
    placeholder: String = "",
    max: Int = 200,
    lines: Int = 1,
    keyboard: KeyboardType = KeyboardType.Text,
    capitals: KeyboardCapitalization = KeyboardCapitalization.Sentences,
    saveLabel: String = "Save",
    clearLabel: String? = null,
    check: (String) -> String? = { null },
) {
    var text by rememberSaveable { mutableStateOf(value) }
    var problem by remember { mutableStateOf<String?>(null) }
    val focus = remember { FocusRequester() }
    fun save() {
        problem = check(text.trim())
        if (problem == null) {
            onSave(text.trim())
            onClose()
        }
    }
    Sheet(title, onClose, subtitle) {
        Field(
            text,
            { text = it.take(max); problem = null },
            placeholder = placeholder,
            lines = lines,
            error = problem,
            hint = if (max <= 600) "Up to $max characters" else null,
            keyboard = KeyboardOptions(capitalization = capitals, keyboardType = keyboard, imeAction = if (lines == 1) ImeAction.Done else ImeAction.Default),
            actions = KeyboardActions(onDone = { save() }),
            modifier = Modifier.focusRequester(focus),
        )
        BigButton(saveLabel, ::save)
        if (clearLabel != null && value.isNotBlank()) BigButton(clearLabel, { onSave(""); onClose() }, look = ButtonLook.PAPER, height = 48.dp)
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
}

/** An amount of money, or none. */
@Composable
fun AmountSheet(
    title: String,
    value: Double?,
    onSave: (Double?) -> Unit,
    onClose: () -> Unit,
    subtitle: String? = null,
    picks: List<Int> = emptyList(),
    noneLabel: String? = null,
    max: Double = 10_000.0,
    unit: String = "£",
) {
    var text by rememberSaveable { mutableStateOf(value?.takeIf { it > 0 }?.let(::plainNumber).orEmpty()) }
    var problem by remember { mutableStateOf<String?>(null) }
    val focus = remember { FocusRequester() }
    fun save() {
        val amount = amountOf(text)
        when {
            text.isBlank() && noneLabel != null -> { onSave(null); onClose() }
            amount == null || amount <= 0 -> problem = "Type a number, like 15"
            amount > max -> problem = "That’s more than ${plainNumber(max)}"
            else -> { onSave(Math.round(amount * 100) / 100.0); onClose() }
        }
    }
    Sheet(title, onClose, subtitle) {
        Field(
            text,
            { typed -> text = typed.filter { it.isDigit() || it == '.' }.take(8); problem = null },
            error = problem,
            placeholder = "0",
            style = Type.H28,
            leading = if (unit == "£") ({ Text("£", style = Type.H28) }) else null,
            trailing = if (unit != "£") ({ Text(unit, style = Type.Bold18, color = Tone.Quiet) }) else null,
            keyboard = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
            actions = KeyboardActions(onDone = { save() }),
            modifier = Modifier.focusRequester(focus),
        )
        if (picks.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (pick in picks) Chip(if (unit == "£") "£$pick" else "$pick", on = text == "$pick", onClick = { text = "$pick"; problem = null })
            }
        }
        BigButton("Save", ::save)
        if (noneLabel != null) BigButton(noneLabel, { onSave(null); onClose() }, look = ButtonLook.PAPER, height = 48.dp)
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
}

data class Choice<T>(val value: T, val label: String, val detail: String? = null)

/** One from a list; picking it is the answer. */
@Composable
fun <T> ChoiceSheet(title: String, choices: List<Choice<T>>, selected: T?, onPick: (T) -> Unit, onClose: () -> Unit, subtitle: String? = null) {
    Sheet(title, onClose, subtitle) {
        Column {
            choices.forEachIndexed { i, choice ->
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp).selectable(selected = choice.value == selected, role = Role.RadioButton) { onPick(choice.value); onClose() }.padding(vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(choice.label, style = Type.Mid16)
                        if (choice.detail != null) Text(choice.detail, style = Type.Text13)
                    }
                    if (choice.value == selected) Glyph(LineIcons.Check, Tone.Green, weight = 3f)
                }
                if (i < choices.lastIndex) Divider()
            }
        }
    }
}

/** Several from a list. */
@Composable
fun <T> SeveralSheet(title: String, choices: List<Choice<T>>, selected: Set<T>, max: Int, onSave: (Set<T>) -> Unit, onClose: () -> Unit, subtitle: String? = null) {
    var picked by remember { mutableStateOf(selected) }
    Sheet(title, onClose, subtitle) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (choice in choices) {
                val on = choice.value in picked
                Chip(choice.label, on, onClick = { if (on) picked = picked - choice.value else if (picked.size < max) picked = picked + choice.value })
            }
        }
        BigButton("Save", { onSave(picked); onClose() })
    }
}

/** Asks before something that can't be undone, or that costs. */
@Composable
fun AskSheet(title: String, body: String?, yes: String, onYes: () -> Unit, onClose: () -> Unit, no: String = "Not now", danger: Boolean = false) {
    Sheet(title, onClose, body) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            BigButton(yes, { onYes(); onClose() }, look = if (danger) ButtonLook.DANGER else ButtonLook.GREEN)
            BigButton(no, onClose, look = if (danger) ButtonLook.GREEN else ButtonLook.PAPER)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DaySheet(value: LocalDate?, onPick: (LocalDate) -> Unit, onClose: () -> Unit, from: LocalDate = ukToday(), until: LocalDate? = null) {
    val state = rememberDatePickerState(
        initialSelectedDateMillis = (value ?: from).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
        yearRange = from.year..(until ?: from.plusYears(1)).year,
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long): Boolean {
                val day = Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneOffset.UTC).toLocalDate()
                return !day.isBefore(from) && (until == null || !day.isAfter(until))
            }
        },
    )
    DatePickerDialog(
        onDismissRequest = onClose,
        colors = DatePickerDefaults.colors(containerColor = Tone.White),
        confirmButton = {
            TextLink("Done", {
                state.selectedDateMillis?.let { onPick(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) }
                onClose()
            }, Modifier.padding(horizontal = 16.dp))
        },
        dismissButton = { TextLink("Cancel", onClose, Modifier.padding(horizontal = 8.dp), color = Tone.Quiet) },
    ) { DatePicker(state, showModeToggle = false, title = null, headline = null, colors = DatePickerDefaults.colors(containerColor = Tone.White)) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TimeSheet(title: String, value: String?, onPick: (String) -> Unit, onClose: () -> Unit, clearLabel: String? = null, onClear: () -> Unit = {}, startAt: LocalTime = LocalTime.of(17, 0)) {
    val start = parseTime(value) ?: startAt
    val state = rememberTimePickerState(initialHour = start.hour, initialMinute = start.minute, is24Hour = true)
    Sheet(title, onClose) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            TimePicker(
                state,
                colors = TimePickerDefaults.colors(
                    clockDialColor = Tone.Paper,
                    selectorColor = Tone.Green,
                    timeSelectorSelectedContainerColor = Tone.Mint,
                    timeSelectorSelectedContentColor = Tone.Green,
                    timeSelectorContainerColor = Tone.Paper,
                ),
            )
        }
        BigButton("Done", { onPick(timeText(LocalTime.of(state.hour, state.minute))); onClose() })
        if (clearLabel != null) BigButton(clearLabel, { onClear(); onClose() }, look = ButtonLook.PAPER, height = 48.dp)
    }
}

/** A tick box with a sentence to agree to. */
@Composable
fun TickRow(text: String, on: Boolean, onChange: (Boolean) -> Unit, color: Color = Tone.Ink, box: Color = Tone.Paper) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(value = on, role = Role.Checkbox, onValueChange = onChange).padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(28.dp).background(if (on) Tone.Yellow else box, RoundedCornerShape(8.dp)), contentAlignment = Alignment.Center) {
            if (on) Glyph(LineIcons.Check, Tone.Ink, size = 18.dp, weight = 3f)
        }
        Text(text, style = Type.Mid14, color = color, modifier = Modifier.weight(1f))
    }
}
