package uk.co.truoffers.app.ui.screens.location

import uk.co.truoffers.app.ui.theme.LocalTruColors
import uk.co.truoffers.app.ui.components.TintIcon
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.BorderStroke
import uk.co.truoffers.app.ui.components.ScreenHeader
import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Clear
import androidx.compose.material.icons.rounded.LocationCity
import androidx.compose.material.icons.rounded.MyLocation
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import uk.co.truoffers.app.data.UserLocation
import uk.co.truoffers.app.ui.appViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChooseLocationScreen(onDone: () -> Unit, onBack: () -> Unit) {
    val vm = appViewModel { LocationViewModel(it.location, it.preferences, it.analytics) }
    Scaffold(
        topBar = { ScreenHeader("Your area", onBack = onBack) },
        containerColor = MaterialTheme.colorScheme.surface,
    ) { padding ->
        LocationSearch(vm, onChosen = { onDone() }, modifier = Modifier.padding(padding).fillMaxSize(), autoFocus = true)
    }
}

/** Postcode or town search with suggestions, and "Use my current location". Shared with onboarding. */
@Composable
fun LocationSearch(vm: LocationViewModel, onChosen: (UserLocation) -> Unit, modifier: Modifier = Modifier, autoFocus: Boolean = false) {
    val state by vm.state.collectAsStateWithLifecycle()
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = remember { FocusRequester() }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) vm.useDevice() else vm.permissionDenied()
    }
    LaunchedEffect(vm) { vm.done.collect { keyboard?.hide(); onChosen(it) } }
    LaunchedEffect(autoFocus) { if (autoFocus) focus.requestFocus() }

    Column(modifier.verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedTextField(
            value = state.query,
            onValueChange = vm::onQuery,
            modifier = Modifier.fillMaxWidth().focusRequester(focus),
            placeholder = { Text("Postcode or town, e.g. LS6 1AA") },
            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
            trailingIcon = {
                when {
                    state.busy != null && state.busy != "device" -> CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
                    state.query.isNotEmpty() -> IconButton(onClick = { vm.onQuery("") }) { Icon(Icons.Rounded.Clear, contentDescription = "Clear") }
                }
            },
            singleLine = true,
            shape = RoundedCornerShape(18.dp),
            colors = OutlinedTextFieldDefaults.colors(
                unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerLowest,
                unfocusedBorderColor = MaterialTheme.colorScheme.surfaceContainer,
            ),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { vm.submit() }),
            isError = state.error != null,
        )
        AnimatedVisibility(state.error != null) {
            Text(
                state.error.orEmpty(),
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }

        Surface(
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surfaceContainerLowest,
            border = BorderStroke(1.dp, LocalTruColors.current.line),
        ) {
            Column {
                SuggestionRow(
                    icon = Icons.Rounded.MyLocation,
                    title = "Use my current location",
                    subtitle = "Approximate is enough",
                    busy = state.busy == "device",
                    highlight = true,
                ) {
                    if (vm.hasPermission()) vm.useDevice() else permission.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
                }
                state.suggestions.postcodes.take(5).forEach { postcode ->
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    SuggestionRow(Icons.Rounded.Place, postcode, "Postcode", busy = state.busy == postcode) { vm.choosePostcode(postcode) }
                }
                state.suggestions.towns.forEach { town ->
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    SuggestionRow(Icons.Rounded.LocationCity, town.name, town.area?.let { "Town · $it" } ?: "Town", busy = state.busy == town.name) { vm.chooseTown(town) }
                }
            }
        }
        state.current?.let {
            Text("Now showing offers near ${it.label}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 4.dp))
        }
    }
}

@Composable
private fun SuggestionRow(icon: ImageVector, title: String, subtitle: String?, busy: Boolean, highlight: Boolean = false, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(enabled = !busy, onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
            if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
            else TintIcon(icon, tint = if (highlight) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = if (highlight) FontWeight.SemiBold else FontWeight.Normal, color = if (highlight) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
            if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
