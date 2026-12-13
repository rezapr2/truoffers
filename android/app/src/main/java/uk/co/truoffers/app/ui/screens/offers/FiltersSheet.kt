package uk.co.truoffers.app.ui.screens.offers

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Slider
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.material3.rememberSliderState
import uk.co.truoffers.app.ui.components.SettingToggleRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import uk.co.truoffers.app.data.SearchPreferences
import uk.co.truoffers.app.data.SortOption
import kotlin.math.roundToInt

/** Sort, distance, delivery or collection, verified only. Nothing changes until "Show offers". */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun FiltersSheet(current: SearchPreferences, onDismiss: () -> Unit, onApply: (SearchPreferences) -> Unit) {
    var draft by remember { mutableStateOf(current) }
    val distance = rememberSliderState(value = current.radiusMiles.toFloat(), steps = 13, trackRange = 1f..15f)
    val sheet = rememberBottomSheetState(initialValue = SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet, containerColor = MaterialTheme.colorScheme.surfaceContainerLowest) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 24.dp).navigationBarsPadding()) {
            Text("Filters", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(20.dp))

            Text("Sort by", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SortOption.entries.forEach { option ->
                    FilterChip(
                        selected = draft.sort == option,
                        onClick = { draft = draft.copy(sort = option) },
                        label = { Text(option.label) },
                        leadingIcon = if (draft.sort == option) ({ Icon(Icons.Rounded.Check, null) }) else null,
                    )
                }
            }

            Spacer(Modifier.height(24.dp))
            Row {
                Text("Distance", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                Text("Up to ${draft.radiusMiles} ${if (draft.radiusMiles == 1) "mile" else "miles"}", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            }
            Slider(
                state = distance,
                onValueChange = {
                    distance.value = it
                    draft = draft.copy(radiusMiles = it.roundToInt().coerceIn(1, 15))
                },
                modifier = Modifier.semantics { stateDescription = "${draft.radiusMiles} miles" },
            )

            Spacer(Modifier.height(16.dp))
            Text("How you'll get it", style = MaterialTheme.typography.titleMedium)
            SettingToggleRow("Delivery", draft.delivery, { draft = draft.copy(delivery = it) }, subtitle = "Offers that work for delivery")
            SettingToggleRow("Collection", draft.collection, { draft = draft.copy(collection = it) }, subtitle = "Offers that work when you collect")

            Spacer(Modifier.height(8.dp))
            Text("Trust", style = MaterialTheme.typography.titleMedium)
            SettingToggleRow("Verified takeaways only", draft.verifiedOnly, { draft = draft.copy(verifiedOnly = it) }, subtitle = "Businesses TruOffers has checked")

            Spacer(Modifier.height(24.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(
                    onClick = {
                        draft = SearchPreferences(cuisines = draft.cuisines)
                        distance.value = draft.radiusMiles.toFloat()
                    },
                    modifier = Modifier.weight(1f).height(52.dp),
                ) { Text("Reset") }
                Button(onClick = { onApply(draft) }, modifier = Modifier.weight(1f).height(52.dp)) { Text("Show offers") }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

