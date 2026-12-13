package uk.co.truoffers.app.data.repository

import uk.co.truoffers.app.core.orNull
import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import android.location.Location
import android.location.LocationManager
import androidx.core.location.LocationManagerCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import uk.co.truoffers.app.core.Postcodes
import uk.co.truoffers.app.data.UserLocation
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.remote.SuggestDto
import uk.co.truoffers.app.data.remote.TruOffersApi
import uk.co.truoffers.app.data.remote.apiCall

/** Where the visitor wants offers: their phone's (approximate) position, or a postcode or town they pick. */
class LocationRepository(private val context: Context, private val api: TruOffersApi) {

    fun hasLocationPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    suspend fun suggest(query: String): SuggestDto =
        if (query.trim().length < 2) SuggestDto() else apiCall { api.suggest(query.trim()) }

    /** A postcode ("LS6 1AA") or district ("LS6"). */
    suspend fun fromPostcode(text: String): UserLocation {
        val postcode = Postcodes.normalise(text)
        if (!Postcodes.isPostcodeOrDistrict(postcode)) throw ApiException(400, "Enter a UK postcode, like LS6 1AA or LS6")
        val place = apiCall { api.locate(postcode = postcode, lat = null, lng = null) }
        return UserLocation(label = place.label.ifBlank { postcode }, area = place.area.ifBlank { null }, lat = place.lat, lng = place.lng, postcode = place.postcode)
    }

    /** A town from the suggestions: searched from its main district, labelled with the town's name. */
    suspend fun fromTown(name: String, district: String): UserLocation {
        val place = apiCall { api.locate(postcode = district, lat = null, lng = null) }
        return UserLocation(label = "$name ${place.area}".trim(), area = place.area.ifBlank { district }, lat = place.lat, lng = place.lng)
    }

    /**
     * The phone's approximate position (the coarse permission is enough for "near you"), named after its postcode
     * district: "Leeds LS6". Offers are measured from where the phone is.
     */
    @SuppressLint("MissingPermission")
    private suspend fun current(client: FusedLocationProviderClient, priority: Int, timeoutMs: Long): Location? {
        val tokenSource = CancellationTokenSource()
        return try {
            orNull { withTimeoutOrNull(timeoutMs) { client.getCurrentLocation(priority, tokenSource.token).await() } }
        } finally {
            tokenSource.cancel()
        }
    }

    @SuppressLint("MissingPermission")
    suspend fun fromDevice(): UserLocation {
        if (!hasLocationPermission()) throw ApiException(403, "Allow location access, or enter a postcode instead.")
        val manager = context.getSystemService(LocationManager::class.java)
        if (manager != null && !LocationManagerCompat.isLocationEnabled(manager)) {
            throw ApiException(ApiException.UNKNOWN, "Location is turned off on your phone. Turn it on in Settings, or enter a postcode.")
        }
        val client = LocationServices.getFusedLocationProviderClient(context)
        // Wi-Fi and mobile networks first (quick, light on battery); then satellites, for phones without network
        // location. With the approximate permission Android blurs either to about 2 km.
        val position = current(client, Priority.PRIORITY_BALANCED_POWER_ACCURACY, 8_000)
            ?: current(client, Priority.PRIORITY_HIGH_ACCURACY, 15_000)
            ?: orNull { client.lastLocation.await() }
            ?: throw ApiException(ApiException.UNKNOWN, "We couldn't get your location. Check location is on, or enter a postcode.")
        val place = try {
            apiCall { api.locate(postcode = null, lat = position.latitude, lng = position.longitude) }
        } catch (e: ApiException) {
            if (e.isNotFound) throw ApiException(404, "We couldn't find a UK postcode near you. Enter one instead.")
            throw e
        }
        return UserLocation(
            label = place.label.ifBlank { place.area },
            area = place.area.ifBlank { null },
            lat = position.latitude,
            lng = position.longitude,
            postcode = place.postcode,
            fromDevice = true,
        )
    }
}
