package uk.co.truoffers.business.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import uk.co.truoffers.business.data.remote.ApiException
import uk.co.truoffers.business.data.remote.PasswordBody
import uk.co.truoffers.business.data.remote.apiCall
import java.util.Base64

class SessionRepositoryTest {
    private val server = FakeServer()
    private val store = FakeStore()
    private val abdi = """{"id":"u1","name":"Abdi Yusuf","email":"abdi@shop.test","role":"business_owner","emailVerified":true}"""

    private fun TestScope.session() = SessionRepository(server.api, store, server.tokens, CoroutineScope(UnconfinedTestDispatcher(testScheduler)))
    private fun token(until: Long) = "x." + Base64.getUrlEncoder().withoutPadding().encodeToString("""{"sub":"u1","exp":$until}""".toByteArray()) + ".y"

    @Test fun `signs in and keeps the session`() = runTest {
        server.on("POST auth/login", """{"accessToken":"t1","user":$abdi}""")
        val session = session()
        assertEquals(SignInStep.Done, session.signIn(" abdi@shop.test ", "secret"))
        assertEquals("""{"email":"abdi@shop.test","password":"secret"}""", server.asked.single().body)
        assertEquals("Abdi", session.user.value?.firstName)
        assertEquals("t1", store.token)
        assertEquals("t1", server.tokens.token)
    }

    @Test fun `a texted code comes before the session`() = runTest {
        server.on("POST auth/login", """{"twoFactorRequired":true,"method":"sms","challengeToken":"c1","phoneHint":"•••• 123"}""")
            .on("POST auth/2fa/sms/verify", """{"accessToken":"t2","user":$abdi}""")
        val session = session()
        assertEquals(SignInStep.TextedCode("c1", "•••• 123", null), session.signIn("abdi@shop.test", "secret"))
        assertNull(session.user.value)
        assertEquals(SignInStep.Done, session.verifyCode("c1", "123456"))
        assertEquals("t2", store.token)
    }

    @Test fun `our own staff can't use this app`() = runTest {
        server.on("POST auth/login", """{"twoFactorRequired":true,"method":"totp","challengeToken":"c1"}""")
        try {
            session().signIn("admin@truoffers.test", "secret")
            fail("Signed in")
        } catch (e: ApiException) {
            assertTrue(e.message, "website" in e.message)
        }
    }

    @Test fun `opens with the saved session while it lasts`() = runTest {
        val now = 1_800_000_000_000
        store.token = token(1_800_000_000 + 60)
        store.user = abdi
        server.on("GET auth/me", abdi.replace("Abdi Yusuf", "Abdi Y"))
        val session = session()
        session.restore(now)
        assertEquals("u1", session.user.value?.id)

        store.token = token(1_800_000_000 - 1)
        session().let { late ->
            late.restore(now)
            assertNull(late.user.value)
            assertNull(store.token)
        }
    }

    @Test fun `a refused session signs out, and says so`() = runTest {
        server.on("POST auth/login", """{"accessToken":"t1","user":$abdi}""").on("GET auth/me", """{"message":"Unauthorized"}""", 401)
        val session = session()
        session.signIn("abdi@shop.test", "secret")
        runCatching { session.refresh() }
        testScheduler.advanceUntilIdle()
        assertNull(session.user.value)
        assertNull(store.token)
    }

    @Test fun `a wrong password when turning off codes doesn't sign out`() = runTest {
        server.on("POST auth/login", """{"accessToken":"t1","user":$abdi}""").on("POST auth/sms-2fa/disable", """{"message":"That password is not right"}""", 401)
        val session = session()
        session.signIn("abdi@shop.test", "secret")
        val problem = runCatching { apiCall { server.api.disableSmsCodes(PasswordBody("wrong")) } }.exceptionOrNull()
        testScheduler.advanceUntilIdle()
        assertEquals("That password is not right", problem?.message)
        assertEquals("u1", session.user.value?.id)
    }
}
