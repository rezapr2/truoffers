package uk.co.truoffers.app.ui.screens.account

import uk.co.truoffers.app.ui.components.CategoryTile
import uk.co.truoffers.app.ui.components.ScreenHeader
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberSliderState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import uk.co.truoffers.app.core.orNull
import uk.co.truoffers.app.data.Cuisine
import uk.co.truoffers.app.data.SearchPreferences
import uk.co.truoffers.app.ui.LocalAppContainer
import uk.co.truoffers.app.ui.components.CuisineArt
import uk.co.truoffers.app.ui.components.SettingToggleRow
import uk.co.truoffers.app.ui.components.SettingsGroup
import kotlin.math.roundToInt

/** Favourite cuisines, distance, delivery or collection and verified only. Changes save as you make them. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun PreferencesScreen(onBack: () -> Unit) {
    val container = LocalAppContainer.current
    val prefs by container.preferences.searchPreferences.collectAsStateWithLifecycle(initialValue = null)
    val scope = rememberCoroutineScope()
    var cuisines by remember { mutableStateOf<List<Cuisine>>(emptyList()) }
    LaunchedEffect(Unit) {
        val area = orNull { container.preferences.location.first()?.area }
        cuisines = orNull { container.offers.cuisines(area) }.orEmpty().sortedBy { it.name }
    }
    val update: (SearchPreferences) -> Unit = { next -> scope.launch { container.preferences.setSearchPreferences(next) } }

    Scaffold(
        topBar = { ScreenHeader("Tastes and distance", onBack = onBack) },
        containerColor = MaterialTheme.colorScheme.surface,
    ) { padding ->
        val current = prefs ?: return@Scaffold
        val distance = rememberSliderState(value = current.radiusMiles.toFloat(), steps = 13, trackRange = 1f..15f)
        Column(Modifier.padding(padding).fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            SettingsGroup("Favourite cuisines") {
                Column(Modifier.padding(16.dp)) {
                    Text(
                        "Shown first on your offers, and the ones \"new offers near you\" alerts are about. None picked means every cuisine.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(12.dp))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        cuisines.forEach { cuisine ->
                            val selected = cuisine.slug in current.cuisines
                            CategoryTile(cuisine.name, selected, { update(current.copy(cuisines = if (selected) current.cuisines - cuisine.slug else current.cuisines + cuisine.slug)) }) {
                                CuisineArt(cuisine, Modifier.size(40.dp))
                            }
                        }
                    }
                }
            }
            SettingsGroup("Distance") {
                Column(Modifier.padding(16.dp)) {
                    Row {
                        Text("Show offers up to", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        Text("${current.radiusMiles} ${if (current.radiusMiles == 1) "mile" else "miles"}", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                    }
                    Slider(
                        state = distance,
                        onValueChange = { distance.value = it },
                        onValueChangeFinished = { update(current.copy(radiusMiles = distance.value.roundToInt().coerceIn(1, 15))) },
                        modifier = Modifier.semantics { stateDescription = "${distance.value.roundToInt()} miles" },
                    )
                }
            }
            SettingsGroup("Offers to show") {
                SettingToggleRow("Delivery", current.delivery, { update(current.copy(delivery = it)) }, subtitle = "Offers that work for delivery")
                SettingToggleRow("Collection", current.collection, { update(current.copy(collection = it)) }, subtitle = "Offers that work when you collect")
                SettingToggleRow("Verified takeaways only", current.verifiedOnly, { update(current.copy(verifiedOnly = it)) }, subtitle = "Businesses TruOffers has checked")
            }
        }
    }
}
