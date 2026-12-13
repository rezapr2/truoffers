package uk.co.truoffers.app.core

import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.SecureRandom

/**
 * Order links say where the visitor came from, as on the website (frontend/lib/order-link.ts): Foodbell sites remember
 * the click id and report the order back for the takeaway's insights; any other site sees TruOffers in its analytics.
 * Nothing about the visitor is passed on.
 */
object ReferralLinks {
    private val SAFE = Regex("^[A-Za-z0-9_-]{1,64}$")
    private val random = SecureRandom()

    /** A fresh click id, "c" + 20 hex characters, like the website's. */
    fun newClickId(): String {
        val bytes = ByteArray(10).also(random::nextBytes)
        return "c" + bytes.joinToString("") { "%02x".format(it) }
    }

    /** The order link with TruOffers' referral parameters; [campaign] is the offer id, or "listing". */
    fun referralUrl(url: String, campaign: String, clickId: String?): String {
        val uri = runCatching { URI(url.trim()) }.getOrNull() ?: return url
        val scheme = uri.scheme?.lowercase()
        if ((scheme != "https" && scheme != "http") || uri.rawAuthority.isNullOrEmpty()) return url
        val params = linkedMapOf<String, String>()
        uri.rawQuery?.split('&')?.filter { it.isNotEmpty() }?.forEach { pair ->
            val key = pair.substringBefore('=')
            params[decode(key)] = decode(pair.substringAfter('=', ""))
        }
        params["utm_source"] = "truoffers"
        params["utm_medium"] = "referral"
        params["utm_campaign"] = if (SAFE.matches(campaign)) campaign else "listing"
        if (clickId != null) params["tro"] = clickId
        val query = params.entries.joinToString("&") { (k, v) -> "${encode(k)}=${encode(v)}" }
        return buildString {
            append(scheme).append("://").append(uri.rawAuthority)
            append(uri.rawPath ?: "")
            append('?').append(query)
            uri.rawFragment?.let { append('#').append(it) }
        }
    }

    // The charset-name overloads: the Charset ones need Android 13
    private fun decode(s: String): String = runCatching { URLDecoder.decode(s, "UTF-8") }.getOrDefault(s)
    private fun encode(s: String): String = URLEncoder.encode(s, "UTF-8")
}

object Postcodes {
    // Full postcode ("LS6 1AA") or district ("LS6"), as the API accepts
    private val POSTCODE_OR_DISTRICT = Regex("^[A-Z]{1,2}\\d[A-Z\\d]?(\\s*\\d[A-Z]{2})?$", RegexOption.IGNORE_CASE)
    private val DISTRICT = Regex("^[A-Z]{1,2}\\d[A-Z\\d]?$")

    fun isPostcodeOrDistrict(text: String): Boolean = POSTCODE_OR_DISTRICT.matches(text.trim())

    /** "ls61aa" → "LS6 1AA", "ls6" → "LS6". */
    fun normalise(text: String): String {
        val compact = text.trim().uppercase().replace(Regex("\\s+"), "")
        return if (compact.length > 4 && !DISTRICT.matches(compact)) compact.dropLast(3) + " " + compact.takeLast(3) else compact
    }

    fun isDistrict(text: String): Boolean = DISTRICT.matches(text.trim().uppercase())
}
