package uk.co.truoffers.app.data

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonElement
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.remote.AppJson
import uk.co.truoffers.app.data.remote.SaveOfferBody
import uk.co.truoffers.app.data.remote.SaveResultDto
import uk.co.truoffers.app.data.remote.SessionDto
import uk.co.truoffers.app.data.remote.SessionTokenHolder
import uk.co.truoffers.app.data.remote.UpdateMeBody
import uk.co.truoffers.app.data.remote.UserDto
import uk.co.truoffers.app.data.remote.VerifyLoginBody
import uk.co.truoffers.app.data.repository.AccountEvent
import uk.co.truoffers.app.data.repository.AccountRepository
import java.util.Base64

@OptIn(ExperimentalCoroutinesApi::class)
class AccountRepositoryTest {
    private val user = UserDto(id = "u1", name = "Cara", email = "cara@example.com", savedOffers = listOf("o1"), followedBusinesses = listOf("b1"))

    /** A JWT-shaped token (the app only reads iat and exp; the API checks the signature). */
    private fun jwt(iat: Long, exp: Long) =
        "eyJhbGciOiJIUzI1NiJ9." + Base64.getUrlEncoder().withoutPadding().encodeToString("""{"sub":"u1","iat":$iat,"exp":$exp}""".toByteArray()) + ".sig"

    private val now get() = System.currentTimeMillis() / 1000

    // The test's own scope (not backgroundScope), so advanceUntilIdle runs the repository's background work
    private fun TestScope.repo(api: FakeApi, store: FakeSessionStore = FakeSessionStore(), tokens: SessionTokenHolder = SessionTokenHolder()) =
        AccountRepository(api, store, tokens, this)

    @Test fun `a verified code signs in and keeps the session`() = runTest {
        val token = jwt(now, now + 7 * 86400)
        val api = object : FakeApi() {
            override suspend fun verifyLogin(body: VerifyLoginBody): SessionDto {
                assertEquals(VerifyLoginBody("cara@example.com", "123456"), body)
                return SessionDto(token, user)
            }
        }
        val store = FakeSessionStore()
        val tokens = SessionTokenHolder()
        val repo = repo(api, store, tokens)
        repo.verifyCode(" cara@example.com ", "123456 ")
        assertEquals("Cara", repo.account.value?.name)
        assertEquals(setOf("o1"), repo.savedOfferIds.value)
        assertEquals(setOf("b1"), repo.followedIds.value)
        assertEquals(token, tokens.token)
        assertEquals(token, store.token)
        assertEquals("u1", AppJson.decodeFromString(UserDto.serializer(), store.account!!).id)
    }

    @Test fun `saving shows at once, and is undone if the server refuses`() = runTest {
        var fail = false
        val api = object : FakeApi() {
            override suspend fun verifyLogin(body: VerifyLoginBody) = SessionDto(jwt(now, now + 86400), user)
            override suspend fun toggleSave(body: SaveOfferBody): SaveResultDto {
                if (fail) throw HttpException(Response.error<Any>(500, "".toResponseBody()))
                return SaveResultDto(saved = true, savedOffers = listOf("o1", body.offerId))
            }
        }
        val repo = repo(api)
        repo.verifyCode("cara@example.com", "123456")
        assertTrue(repo.toggleSave("o2"))
        assertEquals(setOf("o1", "o2"), repo.savedOfferIds.value)

        fail = true
        try {
            repo.toggleSave("o3")
            fail("Expected the failure to be reported")
        } catch (e: ApiException) {
            assertEquals(500, e.status)
        }
        assertEquals(setOf("o1", "o2"), repo.savedOfferIds.value)
    }

    @Test fun `deal alerts are off until the person says yes, and the yes carries the wording they saw`() = runTest {
        var stored = user
        val sent = mutableListOf<UpdateMeBody>()
        val api = object : FakeApi() {
            override suspend fun verifyLogin(body: VerifyLoginBody) = SessionDto(jwt(now, now + 86400), user)
            override suspend fun me() = stored
            override suspend fun updateMe(body: UpdateMeBody): JsonElement {
                sent += body
                if (body.localDealsWording == "Old words") throw HttpException(Response.error<Any>(400, """{"message":"Read it again and choose.","code":"wording_changed"}""".toResponseBody()))
                stored = stored.copy(localDeals = body.localDeals ?: stored.localDeals, postcode = body.postcode ?: stored.postcode)
                return EMPTY
            }
        }
        val repo = repo(api)
        repo.verifyCode("cara@example.com", "123456")
        assertFalse(repo.account.value!!.localDeals)

        try {
            repo.turnOnDeals("Old words", "ls6 1aa")
            fail("Expected the old wording to be refused")
        } catch (e: ApiException) {
            assertEquals("Read it again and choose.", e.message)
        }
        assertFalse(repo.account.value!!.localDeals)

        repo.turnOnDeals("The words", " ls6 1aa ")
        assertEquals(UpdateMeBody(localDeals = true, localDealsWording = "The words", postcode = "LS6 1AA"), sent.last())
        assertTrue(repo.account.value!!.localDeals)
        assertEquals("LS6 1AA", repo.account.value!!.postcode)

        repo.turnOffDeals()
        assertEquals(UpdateMeBody(localDeals = false), sent.last())
        assertFalse(repo.account.value!!.localDeals)
    }

    @Test fun `a session the API refuses signs the person out, once, and says so`() = runTest {
        val api = object : FakeApi() {
            override suspend fun verifyLogin(body: VerifyLoginBody) = SessionDto(jwt(now, now + 86400), user)
        }
        val store = FakeSessionStore()
        val tokens = SessionTokenHolder()
        val repo = repo(api, store, tokens)
        val events = mutableListOf<AccountEvent>()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { repo.events.collect { events += it } }
        repo.verifyCode("cara@example.com", "123456")

        tokens.onSessionRejected(tokens.token!!)
        advanceUntilIdle()
        assertNull(repo.account.value)
        assertNull(tokens.token)
        assertNull(store.token)
        assertTrue(repo.savedOfferIds.value.isEmpty())
        assertEquals(listOf(AccountEvent.SessionExpired), events)

        // A late 401 for an old token does nothing more
        tokens.onSessionRejected("old")
        advanceUntilIdle()
        assertEquals(1, events.size)
    }

    @Test fun `an expired saved session is dropped at start-up`() = runTest {
        val store = FakeSessionStore(jwt(now - 8 * 86400, now - 86400), AppJson.encodeToString(UserDto.serializer(), user))
        val repo = repo(FakeApi(), store)
        repo.restore()
        assertNull(repo.account.value)
        assertNull(store.token)
    }

    @Test fun `a day-old session is swapped for a fresh one, and the account refreshed`() = runTest {
        val old = jwt(now - 2 * 86400, now + 5 * 86400)
        val fresh = jwt(now, now + 7 * 86400)
        val api = object : FakeApi() {
            override suspend fun renewSession() = SessionDto(fresh, user)
            override suspend fun me() = user.copy(name = "Cara B")
        }
        val store = FakeSessionStore(old, AppJson.encodeToString(UserDto.serializer(), user))
        val tokens = SessionTokenHolder()
        val repo = repo(api, store, tokens)
        repo.restore()
        assertEquals("Cara", repo.account.value?.name)
        advanceUntilIdle()
        assertEquals(fresh, tokens.token)
        assertEquals(fresh, store.token)
        assertEquals("Cara B", repo.account.first()?.name)
    }

    @Test fun `a fresh session is kept as it is`() = runTest {
        val token = jwt(now - 3600, now + 7 * 86400)
        var renewed = false
        val api = object : FakeApi() {
            override suspend fun me() = user
            override suspend fun renewSession(): SessionDto {
                renewed = true
                return SessionDto(jwt(now, now + 86400), user)
            }
        }
        val store = FakeSessionStore(token, AppJson.encodeToString(UserDto.serializer(), user))
        val tokens = SessionTokenHolder()
        repo(api, store, tokens).restore()
        advanceUntilIdle()
        assertEquals(token, tokens.token)
        assertFalse(renewed)
    }
}
