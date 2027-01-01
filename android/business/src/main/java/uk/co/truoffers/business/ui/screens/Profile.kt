package uk.co.truoffers.business.ui.screens

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.MultipartBody
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.counted
import uk.co.truoffers.business.core.listed
import uk.co.truoffers.business.core.plainNumber
import uk.co.truoffers.business.core.pounds
import uk.co.truoffers.business.core.siteName
import uk.co.truoffers.business.data.remote.ApiClient
import uk.co.truoffers.business.data.remote.BusinessDto
import uk.co.truoffers.business.data.remote.CategoryDto
import uk.co.truoffers.business.data.remote.ManageDto
import uk.co.truoffers.business.data.remote.UploadedDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.Files
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.PhotosRoute
import uk.co.truoffers.business.ui.PlanRoute
import uk.co.truoffers.business.ui.components.AmountSheet
import uk.co.truoffers.business.ui.components.BackButton
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.BigText
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Choice
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Glyph
import uk.co.truoffers.business.ui.components.LineIcons
import uk.co.truoffers.business.ui.components.Notice
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.SeveralSheet
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.components.ShopLogo
import uk.co.truoffers.business.ui.components.StatusBar
import uk.co.truoffers.business.ui.components.SwitchRow
import uk.co.truoffers.business.ui.components.TextSheet
import uk.co.truoffers.business.ui.components.Waiting
import uk.co.truoffers.business.ui.components.bottomSpace
import uk.co.truoffers.business.ui.components.scrollsUnderClock
import uk.co.truoffers.business.ui.components.topSpace
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.rememberFilePicker
import uk.co.truoffers.business.ui.rememberPhotoPicker
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

private val FIELD_WORDS = mapOf("name" to "name", "address" to "address", "postcode" to "postcode", "town" to "town", "phone" to "phone number", "orderUrl" to "order link")

/** "Saved", or which parts our team looks at before customers see them. */
internal fun savedWords(held: List<String>): String =
    if (held.isEmpty()) "Saved" else "Saved. We’ll check your new ${listed(held.map { FIELD_WORDS[it] ?: it })} before it shows."

/** The takeaway's own page on TruOffers. Each line saves as soon as it is changed. */
class ProfileModel(private val app: AppContainer) : LoadModel<List<CategoryDto>>({
    app.shops.refresh()
    app.api.categories()
}) {
    fun save(name: String = "save", fields: JsonObjectBuilder.() -> Unit) = act(name) { say(savedWords(app.shops.update(buildJsonObject(fields)))) }

    fun upload(name: String, field: String, context: Context, uri: Uri) = act(name) {
        val url = store(Files.photo(context, uri)).url
        say(savedWords(app.shops.update(buildJsonObject { put(field, url) })))
    }

    fun uploadMenu(context: Context, uri: Uri) = act("menu") {
        val part = Files.pdf(context, uri)
        val url = apiCall { app.api.uploadMenu(part) }.url
        say(savedWords(app.shops.update(buildJsonObject { put("menuPdfUrl", url) })))
    }

    fun addPhoto(context: Context, uri: Uri) = act("photos") {
        val url = store(Files.photo(context, uri)).url
        app.shops.update(photos(app.shops.current.value?.business?.photos.orEmpty() + url))
    }

    fun setPhotos(urls: List<String>) = act("photos") { app.shops.update(photos(urls)) }

    private fun photos(urls: List<String>): JsonObject = buildJsonObject { put("photos", JsonArray(urls.map(::JsonPrimitive))) }

    private suspend fun store(part: MultipartBody.Part): UploadedDto = apiCall { app.api.uploadImage(part) }
}

private enum class Part { NAME, CUISINES, ABOUT, ADDRESS, PHONE, ORDER_LINK, AREA, MIN_ORDER, MENU, SOCIAL, LOGO, COVER }

@Composable
fun ProfileScreen(nav: Nav) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    val shop = manage.business
    val context = LocalContext.current
    val model = screenModel("profile ${shop.id}") { ProfileModel(it) }
    val busy = model.listen()
    val cuisines = model.current().value.orEmpty()
    var part by rememberSaveable { mutableStateOf<Part?>(null) }
    val close = { part = null }
    val pickLogo = rememberPhotoPicker { model.upload("logo", "logoUrl", context, it) }
    val pickCover = rememberPhotoPicker { model.upload("cover", "coverUrl", context, it) }
    val pickMenu = rememberFilePicker("application/pdf") { model.uploadMenu(context, it) }
    val waiting = manage.pendingChanges.flatMap { request -> request.changes.map { it.field } }.toSet()
    fun checking(vararg fields: String) = if (fields.any { it in waiting }) "We’re checking your change" else null
    StatusBar(light = false)

    Column(Modifier.fillMaxSize().background(Tone.White).scrollsUnderClock(after = 160.dp)) {
        Box(Modifier.fillMaxWidth().height(topSpace() + 144.dp).background(Tone.Mint)) {
            ApiClient.imageUrl(shop.coverUrl, 1280)?.let { AsyncImage(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
            Box(Modifier.padding(start = 24.dp, top = topSpace())) { BackButton(nav::back, Tone.White) }
            Row(
                Modifier.align(Alignment.Center).padding(top = 34.dp).heightIn(min = 46.dp).clip(RoundedCornerShape(14.dp)).background(Tone.White)
                    .clickable(enabled = busy == null, role = Role.Button) { if (shop.coverUrl.isNullOrBlank()) pickCover() else part = Part.COVER }.padding(horizontal = 18.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Glyph(LineIcons.Camera, Tone.Green, size = 20.dp)
                Text(if (busy == "cover") "Adding it…" else if (shop.coverUrl.isNullOrBlank()) "Add cover" else "Change cover", style = Type.Bold15, color = Tone.Green)
            }
        }
        Column(Modifier.padding(start = 24.dp, end = 24.dp, bottom = bottomSpace()).offset(y = (-42).dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            Box(Modifier.clip(RoundedCornerShape(26.dp)).border(5.dp, Tone.White, RoundedCornerShape(26.dp)).clickable(enabled = busy == null, role = Role.Button, onClickLabel = "Change the logo") { if (shop.logoUrl.isNullOrBlank()) pickLogo() else part = Part.LOGO }) {
                ShopLogo(shop.logoUrl, shop.initial, size = 84.dp, corner = 26.dp)
            }
            BigText(shop.name, style = Type.H32, modifier = Modifier.clickable(role = Role.Button, onClickLabel = "Change the name") { part = Part.NAME }.semantics { heading() })
            checking("name")?.let { Text(it, style = Type.Text14) }
            Column {
                SettingRow("Cuisines", value = shop.cuisines.joinToString(", ") { it.name }.ifEmpty { "Add" }, onClick = { part = Part.CUISINES })
                SettingRow("About us", value = shop.description?.takeIf { it.isNotBlank() } ?: "Add", onClick = { part = Part.ABOUT })
                SettingRow("Address", value = listOfNotNull(shop.address, shop.postcode).filter { it.isNotBlank() }.joinToString(", ").ifEmpty { "Add" }, detail = checking("address", "postcode", "town"), onClick = { part = Part.ADDRESS })
                SettingRow("Phone", value = shop.phone?.takeIf { it.isNotBlank() } ?: "Add", detail = checking("phone"), onClick = { part = Part.PHONE })
                SettingRow("Order link", value = siteName(shop.orderUrl) ?: "Add", detail = checking("orderUrl") ?: linkWords(manage.orderLinkCheck), onClick = { part = Part.ORDER_LINK })
                SwitchRow("Delivery", shop.delivery == true, { on -> model.save { put("delivery", on) } }, enabled = busy == null)
                if (shop.delivery == true) {
                    SettingRow("Delivery area", value = areaWords(shop), onClick = { part = Part.AREA })
                    SettingRow("Minimum order", value = shop.minOrder?.takeIf { it > 0 }?.let(::pounds) ?: "None", onClick = { part = Part.MIN_ORDER })
                }
                SwitchRow("Collection", shop.collection == true, { on -> model.save { put("collection", on) } }, enabled = busy == null)
                SettingRow("Menu", value = if (busy == "menu") "Adding it…" else if (shop.menuPdfUrl.isNullOrBlank()) "Upload PDF" else "PDF added", onClick = { if (shop.menuPdfUrl.isNullOrBlank()) pickMenu() else part = Part.MENU })
                SettingRow("Photos", value = photoCount(manage), onClick = { nav.go(PhotosRoute) })
                SettingRow("Social links", value = shop.socialLinks?.all?.filter { !it.second.isNullOrBlank() }?.joinToString(", ") { it.first }?.ifEmpty { null } ?: "Add", divider = false, onClick = { part = Part.SOCIAL })
            }
            Text("We check changes to your name, address, phone and order link before they show.", style = Type.Text13)
        }
    }

    when (part) {
        null -> Unit
        Part.NAME -> TextSheet("Takeaway name", shop.name, { v -> model.save { put("name", v) } }, close, max = 120, capitals = KeyboardCapitalization.Words, check = { if (it.length < 2) "Add the name" else null })
        Part.CUISINES -> SeveralSheet("Cuisines", cuisines.map { Choice(it.id, it.name) }, shop.cuisines.map { it.id }.toSet(), 5, { ids -> model.save { put("categories", JsonArray(ids.map(::JsonPrimitive))) } }, close, subtitle = "Pick up to 5.")
        Part.ABOUT -> TextSheet("About us", shop.description.orEmpty(), { v -> model.save { put("description", v) } }, close, subtitle = "What you’re known for, in a few sentences.", max = 1500, lines = 6)
        Part.ADDRESS -> AddressSheet(shop, model, close)
        Part.PHONE -> TextSheet("Shop phone", shop.phone.orEmpty(), { v -> model.save { put("phone", v) } }, close, placeholder = "0121 496 0123", max = 20, keyboard = KeyboardType.Phone, check = { if (looksLikePhone(it)) null else "Check the number" })
        Part.ORDER_LINK -> TextSheet("Order link", shop.orderUrl.orEmpty(), { v -> model.save { put("orderUrl", if (v.isBlank()) "" else withScheme(v)) } }, close, subtitle = "The page where customers order from you.", placeholder = "yourtakeaway.co.uk/order", max = 500, keyboard = KeyboardType.Uri, capitals = KeyboardCapitalization.None, clearLabel = "Take it off", check = { if (it.contains('.') && !it.contains(' ')) null else "Type the page’s address" })
        Part.AREA -> AreaSheet(shop, model, close)
        Part.MIN_ORDER -> AmountSheet("Minimum order", shop.minOrder, { v -> model.save { put("minOrder", v ?: 0.0) } }, close, subtitle = "For delivery.", picks = listOf(10, 12, 15, 20), noneLabel = "No minimum", max = 200.0)
        Part.MENU -> Sheet("Your menu", close) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                BigButton("See it", { nav.web(ApiClient.imageUrl(shop.menuPdfUrl).orEmpty()); close() })
                BigButton("Upload a new one", { pickMenu(); close() }, look = ButtonLook.PAPER)
                BigButton("Take it off", { model.save { put("menuPdfUrl", "") }; close() }, look = ButtonLook.DANGER)
            }
        }
        Part.SOCIAL -> SocialSheet(shop, model, close)
        Part.LOGO, Part.COVER -> Sheet(if (part == Part.LOGO) "Your logo" else "Your cover", close) {
            val logo = part == Part.LOGO
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                BigButton("Choose another photo", { if (logo) pickLogo() else pickCover(); close() })
                BigButton("Take it off", { model.save { put(if (logo) "logoUrl" else "coverUrl", "") }; close() }, look = ButtonLook.DANGER)
            }
        }
    }
}

private fun linkWords(check: String): String? = when (check) {
    "broken" -> "It didn’t open when we checked"
    "invalid" -> "That isn’t a web address"
    "mismatch" -> "Not your own site, or an ordering site we know"
    else -> null
}

internal fun areaWords(shop: BusinessDto): String = when {
    shop.deliveryAreas.isNotEmpty() -> shop.deliveryAreas.joinToString(", ")
    (shop.deliveryRadiusMiles ?: 0.0) > 0 -> "${plainNumber(shop.deliveryRadiusMiles!!)} miles"
    else -> "Set miles"
}

private fun photoCount(manage: ManageDto): String {
    val max = manage.plan.limits.maxPhotos
    val n = manage.business.photos.size
    return if (max > 0) "$n of $max" else if (n == 0) "Add" else "$n"
}

@Composable
private fun AddressSheet(shop: BusinessDto, model: ProfileModel, onClose: () -> Unit) {
    var address by rememberSaveable { mutableStateOf(shop.address.orEmpty()) }
    var town by rememberSaveable { mutableStateOf(shop.town.orEmpty()) }
    var postcode by rememberSaveable { mutableStateOf(shop.postcode.orEmpty()) }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    Sheet("Address", onClose) {
        val words = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next)
        Field(address, { address = it.take(200) }, label = "Street and number", keyboard = words)
        Field(town, { town = it.take(80) }, label = "Town or city", keyboard = words)
        Field(postcode, { postcode = it.uppercase().take(8); problem = null }, label = "Postcode", error = problem, keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done))
        BigButton("Save", {
            val code = tidyPostcode(postcode)
            if (code == null) {
                problem = "Check the postcode, like B24 9EP"
            } else {
                model.save {
                    if (address.trim() != shop.address.orEmpty()) put("address", address.trim())
                    if (town.trim() != shop.town.orEmpty()) put("town", town.trim())
                    if (code != shop.postcode) put("postcode", code)
                }
                onClose()
            }
        })
    }
}

@Composable
private fun AreaSheet(shop: BusinessDto, model: ProfileModel, onClose: () -> Unit) {
    var miles by rememberSaveable { mutableStateOf(shop.deliveryRadiusMiles?.takeIf { it > 0 }?.let(::plainNumber).orEmpty()) }
    var areas by rememberSaveable { mutableStateOf(shop.deliveryAreas.joinToString(", ")) }
    Sheet("Where do you deliver?", onClose, subtitle = "How far from the shop, or the exact postcode areas.") {
        Field(miles, { typed -> miles = typed.filter { it.isDigit() || it == '.' }.take(4) }, label = "Miles from the shop", placeholder = "3", keyboard = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Next))
        Field(areas, { areas = it.uppercase().take(200) }, label = "Or these postcode areas", placeholder = "B23, B24, B72", hint = "If you fill this in, customers see these instead of miles.", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done))
        BigButton("Save", {
            model.save {
                put("deliveryRadiusMiles", (miles.toDoubleOrNull() ?: 0.0).coerceIn(0.0, 50.0))
                put("deliveryAreas", JsonArray(areas.split(',', ' ', '\n').map { it.trim().take(8) }.filter { it.isNotEmpty() }.distinct().take(30).map(::JsonPrimitive)))
            }
            onClose()
        })
    }
}

@Composable
private fun SocialSheet(shop: BusinessDto, model: ProfileModel, onClose: () -> Unit) {
    val now = shop.socialLinks
    var facebook by rememberSaveable { mutableStateOf(now?.facebook.orEmpty()) }
    var instagram by rememberSaveable { mutableStateOf(now?.instagram.orEmpty()) }
    var tiktok by rememberSaveable { mutableStateOf(now?.tiktok.orEmpty()) }
    var x by rememberSaveable { mutableStateOf(now?.x.orEmpty()) }
    Sheet("Social links", onClose) {
        val web = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next)
        Field(facebook, { facebook = it.trim().take(300) }, label = "Facebook", placeholder = "facebook.com/yourtakeaway", keyboard = web)
        Field(instagram, { instagram = it.trim().take(300) }, label = "Instagram", placeholder = "instagram.com/yourtakeaway", keyboard = web)
        Field(tiktok, { tiktok = it.trim().take(300) }, label = "TikTok", placeholder = "tiktok.com/@yourtakeaway", keyboard = web)
        Field(x, { x = it.trim().take(300) }, label = "X", placeholder = "x.com/yourtakeaway", keyboard = web)
        BigButton("Save", {
            model.save {
                putJsonObject("socialLinks") {
                    for ((key, value) in listOf("facebook" to facebook, "instagram" to instagram, "tiktok" to tiktok, "x" to x)) put(key, if (value.isBlank()) "" else withScheme(value))
                }
            }
            onClose()
        })
    }
}

// ---- Photos ----

@Composable
fun PhotosScreen(nav: Nav) {
    val manage = LocalApp.current.shops.current.collectAsStateWithLifecycle().value ?: return
    val photos = manage.business.photos
    val max = manage.plan.limits.maxPhotos
    val context = LocalContext.current
    val model = screenModel("photos ${manage.business.id}") { ProfileModel(it) }
    val busy = model.listen()
    val pick = rememberPhotoPicker { model.addPhoto(context, it) }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    val full = max in 1..photos.size
    Page(
        "Photos",
        nav::back,
        subtitle = if (max > 0) "${photos.size} of ${counted(max, "photo")}. The first one shows biggest." else "The first one shows biggest.",
        bottom = {
            when {
                !full -> BigButton("Add a photo", pick, icon = LineIcons.Camera, busy = busy == "photos")
                manage.isOwner -> BigButton("Get room for more", { nav.go(PlanRoute) })
            }
        },
    ) {
        if (photos.isEmpty()) {
            if (busy == "photos") Waiting() else Notice("No photos yet", body = "Pages with photos of the food get more taps.", background = Tone.Mint, icon = LineIcons.Camera)
        }
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            for (pair in photos.chunked(2)) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    for (url in pair) {
                        AsyncImage(ApiClient.imageUrl(url, 640), "Photo ${photos.indexOf(url) + 1}", Modifier.weight(1f).aspectRatio(1f).clip(RoundedCornerShape(18.dp)).background(Tone.Mint).clickable(role = Role.Button) { opened = url }, contentScale = ContentScale.Crop)
                    }
                    if (pair.size == 1) Box(Modifier.weight(1f).size(1.dp))
                }
            }
        }
    }
    opened?.let { url ->
        Sheet("Photo ${photos.indexOf(url) + 1}", { opened = null }) {
            AsyncImage(ApiClient.imageUrl(url, 1280), null, Modifier.fillMaxWidth().heightIn(max = 320.dp).clip(RoundedCornerShape(18.dp)), contentScale = ContentScale.Fit)
            if (photos.firstOrNull() != url) BigButton("Show it first", { model.setPhotos(listOf(url) + (photos - url)); opened = null }, look = ButtonLook.PAPER)
            BigButton("Remove", { model.setPhotos(photos - url); opened = null }, look = ButtonLook.DANGER)
        }
    }
}
