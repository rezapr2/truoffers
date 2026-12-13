package uk.co.truoffers.app.ui.screens.onboarding

import uk.co.truoffers.app.ui.components.CategoryTile
import android.Manifest
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.runtime.remember
import kotlinx.coroutines.flow.map
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberSliderState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import uk.co.truoffers.app.R
import uk.co.truoffers.app.ui.appViewModel
import uk.co.truoffers.app.ui.components.CuisineArt
import uk.co.truoffers.app.ui.screens.location.LocationSearch
import uk.co.truoffers.app.ui.screens.location.LocationViewModel
import uk.co.truoffers.app.ui.theme.LocalTruColors
import kotlin.math.roundToInt

private const val STEPS = 3

@Composable
fun OnboardingScreen(onFinished: () -> Unit) {
    val vm = appViewModel { OnboardingViewModel(it.offers, it.preferences) }
    val locationVm = appViewModel { LocationViewModel(it.location, it.preferences, it.analytics) }
    val state by vm.state.collectAsStateWithLifecycle()
    val pager = rememberPagerState { STEPS }
    val scope = rememberCoroutineScope()
    val goTo: (Int) -> Unit = { page -> scope.launch { pager.animateScrollToPage(page) } }

    LaunchedEffect(vm) { vm.finished.collect { onFinished() } }
    BackHandler(enabled = pager.currentPage > 0) { goTo(pager.currentPage - 1) }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        Progress(pager.currentPage, Modifier.statusBarsPadding().padding(horizontal = 24.dp, vertical = 16.dp))
        HorizontalPager(state = pager, userScrollEnabled = false, modifier = Modifier.weight(1f)) { page ->
            when (page) {
                0 -> LocationStep(locationVm, onChosen = { vm.locationChosen(it.area); goTo(1) }, onSkip = { goTo(1) })
                1 -> TastesStep(state, vm, onNext = { goTo(2) })
                else -> NotificationsStep(onDone = vm::finish)
            }
        }
    }
}

@Composable
private fun Progress(page: Int, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().semantics { stateDescription = "Step ${page + 1} of $STEPS" }, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        repeat(STEPS) { index ->
            val color by animateColorAsState(if (index <= page) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHighest, label = "step")
            Box(Modifier.weight(1f).height(6.dp).clip(RoundedCornerShape(3.dp)).background(color))
        }
    }
}

/** A step's title with one word in green, as in the home screen's greeting. */
@Composable
private fun GreenHeader(before: String, green: String, after: String, body: String) {
    val color = MaterialTheme.colorScheme.primary
    Column(Modifier.padding(horizontal = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            androidx.compose.ui.text.buildAnnotatedString {
                append(before)
                pushStyle(androidx.compose.ui.text.SpanStyle(color = color))
                append(green)
                pop()
                append(after)
            },
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.semantics { heading() },
        )
        Text(body, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun LocationStep(vm: LocationViewModel, onChosen: (uk.co.truoffers.app.data.UserLocation) -> Unit, onSkip: () -> Unit) {
    val tru = LocalTruColors.current
    val query by remember(vm) { vm.state.map { it.query } }.collectAsStateWithLifecycle(initialValue = "")
    Column(Modifier.fillMaxSize()) {
        AnimatedVisibility(visible = query.isEmpty()) {
        Column {
        Box(
            Modifier.padding(horizontal = 24.dp).fillMaxWidth().height(170.dp).clip(RoundedCornerShape(28.dp)).background(tru.tint),
            contentAlignment = Alignment.Center,
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy((-14).dp)) {
                listOf(R.drawable.cuisine_pizza, R.drawable.cuisine_burger, R.drawable.cuisine_curry, R.drawable.cuisine_noodles).forEach { art ->
                    Surface(shape = CircleShape, color = Color.White, shadowElevation = 4.dp, modifier = Modifier.size(76.dp)) {
                        Image(painterResource(art), null, Modifier.padding(10.dp))
                    }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
        GreenHeader("The best takeaway ", "offers", " near you", "Tell us where you are and we'll show live deals from takeaways around you.")
        }
        }
        Spacer(Modifier.height(16.dp))
        LocationSearch(vm, onChosen = onChosen, modifier = Modifier.weight(1f))
        TextButton(onClick = onSkip, modifier = Modifier.align(Alignment.CenterHorizontally).navigationBarsPadding().padding(bottom = 8.dp)) { Text("Not now") }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TastesStep(state: OnboardingState, vm: OnboardingViewModel, onNext: () -> Unit) {
    val distance = rememberSliderState(value = state.radiusMiles.toFloat(), steps = 13, trackRange = 1f..15f)
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            GreenHeader("What do you ", "fancy", "?", "Pick your favourites to see them first and hear about new offers for them. Leave them all off for everything.")
            Spacer(Modifier.height(20.dp))
            FlowRow(Modifier.padding(horizontal = 24.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                state.cuisines.forEach { cuisine ->
                    CategoryTile(cuisine.name, cuisine.slug in state.selected, { vm.toggleCuisine(cuisine.slug) }) {
                        CuisineArt(cuisine, Modifier.size(40.dp))
                    }
                }
                if (state.cuisines.isEmpty()) Text("Loading cuisines…", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Spacer(Modifier.height(28.dp))
            Column(Modifier.padding(horizontal = 24.dp)) {
                Row {
                    Text("How far will you go?", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Text("${state.radiusMiles} ${if (state.radiusMiles == 1) "mile" else "miles"}", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                }
                Slider(
                    state = distance,
                    onValueChange = { distance.value = it; vm.setRadius(it.roundToInt()) },
                    modifier = Modifier.semantics { stateDescription = "${state.radiusMiles} miles" },
                )
                Spacer(Modifier.height(12.dp))
                Text("How do you usually order?", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    FilterChip(selected = state.delivery, onClick = { vm.setDelivery(!state.delivery) }, label = { Text("Delivery") }, leadingIcon = if (state.delivery) ({ Icon(Icons.Rounded.Check, null) }) else null)
                    FilterChip(selected = state.collection, onClick = { vm.setCollection(!state.collection) }, label = { Text("Collection") }, leadingIcon = if (state.collection) ({ Icon(Icons.Rounded.Check, null) }) else null)
                }
                Text("Leave both off to see every offer.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
            }
            Spacer(Modifier.height(24.dp))
        }
        Button(onClick = { vm.savePreferences(); onNext() }, modifier = Modifier.fillMaxWidth().navigationBarsPadding().padding(24.dp).height(56.dp)) {
            Text(if (state.selected.isEmpty()) "Continue with every cuisine" else "Continue", style = MaterialTheme.typography.titleMedium)
        }
    }
}

@Composable
private fun NotificationsStep(onDone: (Boolean) -> Unit) {
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> onDone(granted) }
    Column(Modifier.fillMaxSize().navigationBarsPadding().padding(24.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            // A preview of what they'd get
            Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainerLowest, shadowElevation = 6.dp, modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(44.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
                        Icon(painterResource(R.drawable.ic_stat_truoffers), null, tint = Color.White, modifier = Modifier.size(24.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Text("20% off at a pizzeria near you", style = MaterialTheme.typography.titleSmall)
                        Text("Any large pizza tonight · 0.6 miles away", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            Spacer(Modifier.height(40.dp))
            Icon(Icons.Rounded.NotificationsActive, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(48.dp))
            Spacer(Modifier.height(16.dp))
            Text("Never miss a deal", style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(8.dp))
            Text(
                "We'll tell you about new offers near you (a few a day at most, never late at night) and from takeaways you follow. You can change this any time.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }
        Button(
            onClick = {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) permission.launch(Manifest.permission.POST_NOTIFICATIONS) else onDone(true)
            },
            modifier = Modifier.fillMaxWidth().height(56.dp),
        ) {
            Text("Turn on notifications", style = MaterialTheme.typography.titleMedium)
        }
        TextButton(onClick = { onDone(false) }, modifier = Modifier.fillMaxWidth().padding(top = 8.dp).height(48.dp)) { Text("Not now") }
    }
}
