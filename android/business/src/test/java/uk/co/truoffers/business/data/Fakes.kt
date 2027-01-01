package uk.co.truoffers.business.data

import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import uk.co.truoffers.business.data.local.LocalStore
import uk.co.truoffers.business.data.remote.ApiClient
import uk.co.truoffers.business.data.remote.BusinessApi
import uk.co.truoffers.business.data.remote.SessionTokenHolder

class FakeStore : LocalStore {
    var token: String? = null
    var user: String? = null
    var shop: String? = null
    var claim: String? = null
    override suspend fun sessionToken() = token
    override suspend fun sessionUser() = user
    override suspend fun setSession(token: String?, userJson: String?) {
        this.token = token
        user = userJson
    }
    override suspend fun shopId() = shop
    override suspend fun setShopId(id: String?) { shop = id }
    override suspend fun pendingClaim() = claim
    override suspend fun setPendingClaim(json: String?) { claim = json }
}

data class Asked(val call: String, val body: String, val token: String?)

/** The app's real client and JSON, with the answers written here: "GET auth/me" to 200 {…}. */
class FakeServer {
    val asked = mutableListOf<Asked>()
    private val answers = mutableMapOf<String, Pair<Int, String>>()
    val tokens = SessionTokenHolder()

    fun on(call: String, body: String, status: Int = 200) = apply { answers[call] = status to body }

    private val network = Interceptor { chain ->
        val request = chain.request()
        val call = "${request.method} ${request.url.encodedPath.substringAfter("/api/")}"
        asked += Asked(call, request.body?.let { body -> Buffer().also(body::writeTo).readUtf8() }.orEmpty(), request.header("Authorization")?.removePrefix("Bearer "))
        val (status, body) = answers[call] ?: (404 to """{"message":"No answer for $call"}""")
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("").body(body.toResponseBody("application/json".toMediaType())).build()
    }

    // After the app's own interceptor, so what it adds and watches for is part of the test
    val api: BusinessApi = ApiClient.api(ApiClient.okHttp(tokens).newBuilder().addInterceptor(network).build())
}
