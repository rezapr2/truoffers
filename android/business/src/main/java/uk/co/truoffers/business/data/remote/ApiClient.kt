package uk.co.truoffers.business.data.remote

import android.os.Build
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import uk.co.truoffers.business.BuildConfig
import java.io.IOException
import java.util.concurrent.TimeUnit

val AppJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    encodeDefaults = true
    // Left out of request bodies. Where the API reads null as "take it off", the body is a JsonObject with a JsonNull
    explicitNulls = false
    isLenient = true
}

/** Something the owner can be told: the API's own message, or a plain one for network trouble. */
class ApiException(
    val status: Int,
    override val message: String,
    /** The API's name for the problem, where the app has an answer to it: plan_limit, possible_duplicates, landline… */
    val code: String? = null,
    /** The rest of the error body, e.g. the possible duplicates */
    val details: JsonObject? = null,
) : Exception(message) {
    val isOffline get() = status == OFFLINE
    val isNotFound get() = status == 404

    /** Their plan doesn't include it */
    val needsPlan get() = code == "plan_limit" || code == "plan_feature"

    companion object {
        const val OFFLINE = -1
        const val UNKNOWN = -2
    }
}

/**
 * The session token for requests, kept in memory (SessionRepository loads and saves it). A 401 on a request that carried
 * it means the session has ended: [onSessionRejected] signs the owner out.
 */
class SessionTokenHolder {
    @Volatile var token: String? = null
    @Volatile var onSessionRejected: (String) -> Unit = {}
}

object ApiErrors {
    /** Nest's error bodies: { message: "…" }, { message: ["…", "…"] } or { message: { message: "…", code: "…" } }. */
    fun from(body: String?, status: Int): ApiException {
        val fallback = when (status) {
            401 -> "Please sign in again."
            403 -> "You can’t do that."
            404 -> "We couldn’t find that."
            413 -> "That file is too big."
            429 -> "Too many tries. Please wait a moment and try again."
            in 500..599 -> "TruOffers is having trouble right now. Please try again in a minute."
            else -> "Something went wrong. Please try again."
        }
        val json = body?.takeIf { it.isNotBlank() }?.let { runCatching { AppJson.parseToJsonElement(it) }.getOrNull() } as? JsonObject
            ?: return ApiException(status, fallback)
        val details = json["message"] as? JsonObject ?: json
        // Server errors may carry internals: the friendly text instead
        val message = if (status >= 500) fallback else read(json["message"]) ?: fallback
        return ApiException(status, message, (details["code"] as? JsonPrimitive)?.contentOrNull, details)
    }

    private fun read(element: JsonElement?): String? = when (element) {
        is JsonPrimitive -> element.contentOrNull?.takeIf { it.isNotBlank() }
        is JsonArray -> element.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.joinToString(", ").takeIf { it.isNotBlank() }
        is JsonObject -> read(element["message"])
        else -> null
    }

    fun from(error: Throwable): ApiException = when (error) {
        is ApiException -> error
        is HttpException -> from(runCatching { error.response()?.errorBody()?.string() }.getOrNull(), error.code())
        is IOException -> ApiException(ApiException.OFFLINE, "We can’t reach TruOffers right now. Check your connection and try again.")
        is SerializationException -> ApiException(ApiException.UNKNOWN, "Something went wrong. Please try again.")
        else -> ApiException(ApiException.UNKNOWN, "Something went wrong. Please try again.")
    }
}

/** Runs an API call, turning any failure into an [ApiException] with a message for the owner. */
suspend fun <T> apiCall(block: suspend () -> T): T = try {
    block()
} catch (e: CancellationException) {
    throw e
} catch (e: Throwable) {
    throw ApiErrors.from(e)
}

object ApiClient {
    /** "TruOffersBusiness-Android/1.0.0 (Android 16; Pixel 9)": shown as the device in the account's sign-in history. */
    val userAgent: String by lazy {
        val model = "${Build.MANUFACTURER} ${Build.MODEL}".replace(Regex("[^A-Za-z0-9 ._-]"), "").trim().take(40)
        "TruOffersBusiness-Android/${BuildConfig.VERSION_NAME} (Android ${Build.VERSION.RELEASE}; $model)"
    }

    fun okHttp(session: SessionTokenHolder): OkHttpClient {
        val headers = Interceptor { chain ->
            val token = session.token
            val original = chain.request()
            val isApi = original.url.toString().startsWith(BuildConfig.API_URL)
            // Photos come resized from /api/files as AVIF or WebP, whichever is accepted (AVIF decodes from Android 12)
            val isImage = original.url.encodedPath.contains("/files/") || original.header("Accept")?.startsWith("image/") == true
            val accept = when {
                isImage -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) "image/avif,image/webp,image/*" else "image/webp,image/*"
                else -> "application/json, text/csv"
            }
            val request = original.newBuilder()
                .header("User-Agent", userAgent)
                .header("Accept", accept)
                // The session only ever goes to the TruOffers API, and never with image requests
                .apply { if (token != null && isApi && !isImage) header("Authorization", "Bearer $token") }
                .build()
            val response = chain.proceed(request)
            // Turning off the codes by text asks for the password, and a wrong one is a 401 as well: that is no reason to sign out
            val askedForPassword = original.url.encodedPath.endsWith("/auth/sms-2fa/disable")
            if (response.code == 401 && !askedForPassword && token != null && request.header("Authorization") != null) session.onSessionRejected(token)
            response
        }
        return OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            // Photos and documents on a slow shop connection
            .writeTimeout(60, TimeUnit.SECONDS)
            .addInterceptor(headers)
            .apply {
                if (BuildConfig.DEBUG) addInterceptor(HttpLoggingInterceptor().apply { level = HttpLoggingInterceptor.Level.BASIC })
            }
            .build()
    }

    fun api(client: OkHttpClient, baseUrl: String = BuildConfig.API_URL): BusinessApi = Retrofit.Builder()
        .baseUrl(baseUrl)
        .client(client)
        .addConverterFactory(AppJson.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(BusinessApi::class.java)

    private val API_ORIGIN = BuildConfig.API_URL.trimEnd('/').removeSuffix("/api")
    private val RESIZABLE = Regex("^/api/files/public/\\d{4}/\\d{2}/[a-f0-9]{32}\\.(jpg|png|webp)$")

    /**
     * A photo or logo URL the app can load. Uploaded files come as /api/files/… paths: they get the API's origin and, for
     * the resizable ones, a width so the phone downloads a small copy (backend storage.service.ts VARIANT_WIDTHS).
     */
    fun imageUrl(path: String?, width: Int = 640): String? {
        if (path.isNullOrBlank()) return null
        if (!path.startsWith("/api/")) return path.takeIf { it.startsWith("https://") || it.startsWith("http://") }
        val widths = listOf(160, 320, 640, 960, 1280)
        val w = widths.firstOrNull { it >= width } ?: widths.last()
        return if (RESIZABLE.matches(path)) "$API_ORIGIN$path?w=$w" else "$API_ORIGIN$path"
    }

    /** A page on the website, e.g. "/offer/…" → https://truoffers.co.uk/offer/…. Links that are whole already stay. */
    fun siteUrl(path: String): String =
        if (path.startsWith("https://") || path.startsWith("http://")) path else BuildConfig.SITE_URL.trimEnd('/') + "/" + path.trimStart('/')
}
