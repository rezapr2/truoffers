package uk.co.truoffers.app.ui

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.JsonElement
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import uk.co.truoffers.app.data.FakeApi
import uk.co.truoffers.app.data.FakeSessionStore
import uk.co.truoffers.app.data.remote.DealsQuestionDto
import uk.co.truoffers.app.data.remote.SessionDto
import uk.co.truoffers.app.data.remote.SessionTokenHolder
import uk.co.truoffers.app.data.remote.StartLoginBody
import uk.co.truoffers.app.data.remote.StartLoginDto
import uk.co.truoffers.app.data.remote.UpdateMeBody
import uk.co.truoffers.app.data.remote.UserDto
import uk.co.truoffers.app.data.remote.VerifyLoginBody
import uk.co.truoffers.app.data.repository.AccountRepository
import uk.co.truoffers.app.ui.screens.account.SignInState
import uk.co.truoffers.app.ui.screens.account.SignInViewModel

@OptIn(ExperimentalCoroutinesApi::class)
class SignInViewModelTest {
    private val dispatcher = StandardTestDispatcher()

    @Before fun setUp() = Dispatchers.setMain(dispatcher)

    @After fun tearDown() = Dispatchers.resetMain()

    private val api = object : FakeApi() {
        var started = 0
        var refuseDeals = false
        val updates = mutableListOf<UpdateMeBody>()
        override suspend fun dealsQuestion() = DealsQuestionDto("Want alerts?", "Up to 2 a week.", 2, "Want alerts? Up to 2 a week.")
        override suspend fun me() = UserDto(id = "u1", name = "Cara", email = "cara@example.com", localDeals = updates.isNotEmpty() && !refuseDeals)
        override suspend fun updateMe(body: UpdateMeBody): JsonElement {
            updates += body
            if (refuseDeals) throw HttpException(Response.error<Any>(400, """{"message":"We couldn’t find that postcode."}""".toResponseBody()))
            return EMPTY
        }
        override suspend fun startLogin(body: StartLoginBody): StartLoginDto {
            started++
            return StartLoginDto(sent = true, resendAfterSeconds = 30, devCode = "246810")
        }
        override suspend fun verifyLogin(body: VerifyLoginBody): SessionDto {
            if (body.code != "246810") {
                throw HttpException(Response.error<Any>(400, """{"message":"That code is not right. Check the email and try again."}""".toResponseBody()))
            }
            return SessionDto("a.eyJpYXQiOjB9.c", UserDto(id = "u1", name = "Cara", email = body.email))
        }
    }

    @Test fun `asks for a real email before sending anything`() = runTest(dispatcher) {
        val vm = SignInViewModel(AccountRepository(api, FakeSessionStore(), SessionTokenHolder(), backgroundScope))
        vm.onEmail("not-an-email")
        vm.sendCode()
        advanceUntilIdle()
        assertEquals(SignInState.Step.EMAIL, vm.state.value.step)
        assertNotNull(vm.state.value.error)
        assertEquals(0, api.started)
    }

    @Test fun `email then code signs in and a wrong code is cleared with the API message`() = runTest(dispatcher) {
        val account = AccountRepository(api, FakeSessionStore(), SessionTokenHolder(), backgroundScope)
        val vm = SignInViewModel(account)
        var done = false
        backgroundScope.launch { vm.done.collect { done = true } }

        vm.onEmail("cara@example.com")
        vm.sendCode()
        advanceTimeBy(100)
        assertEquals(SignInState.Step.CODE, vm.state.value.step)
        assertEquals("246810", vm.state.value.devCode) // debug builds show the development code
        assertEquals(30, vm.state.value.resendIn)

        // Can't ask again during the countdown
        vm.resend()
        advanceTimeBy(100)
        assertEquals(1, api.started)

        vm.onCode("12-34 56")
        advanceTimeBy(100)
        assertEquals("That code is not right. Check the email and try again.", vm.state.value.error)
        assertEquals("", vm.state.value.code)
        assertTrue(!done)

        vm.onCode("246810")
        advanceUntilIdle()
        assertTrue(done)
        assertEquals("Cara", account.account.value?.name)
        assertNull(vm.state.value.error)
        assertEquals(0, vm.state.value.resendIn)
    }

    /** Signs in through the screen's own steps; gives back what the person is told at the end. */
    private fun signIn(choose: (SignInViewModel) -> Unit): List<String?> {
        val told = mutableListOf<String?>()
        runTest(dispatcher) {
            val vm = SignInViewModel(AccountRepository(api, FakeSessionStore(), SessionTokenHolder(), backgroundScope)) { "LS6" }
            backgroundScope.launch { vm.done.collect { told += it } }
            advanceTimeBy(100)
            assertTrue(!vm.state.value.deals) // off until ticked
            vm.onEmail("cara@example.com")
            choose(vm)
            vm.sendCode()
            advanceTimeBy(100)
            vm.onCode("246810")
            advanceUntilIdle()
        }
        return told
    }

    @Test fun `deal alerts stay off for someone who doesn't tick them`() {
        assertEquals(listOf<String?>(null), signIn {})
        assertTrue(api.updates.isEmpty())
    }

    @Test fun `ticked deal alerts are saved after signing in, with the wording and the place`() {
        assertEquals(listOf<String?>(null), signIn { it.onDeals(true) })
        assertEquals(listOf(UpdateMeBody(localDeals = true, localDealsWording = "Want alerts? Up to 2 a week.", postcode = "LS6")), api.updates)
    }

    @Test fun `someone is signed in, and told, when their deal alerts can't be turned on`() {
        api.refuseDeals = true
        assertEquals(listOf<String?>("You’re signed in, but deal alerts aren’t on. We couldn’t find that postcode."), signIn { it.onDeals(true); it.onPostcode("LS99") })
    }
}
