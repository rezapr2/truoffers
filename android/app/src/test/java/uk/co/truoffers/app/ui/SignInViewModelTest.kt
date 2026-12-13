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
import uk.co.truoffers.app.data.remote.SessionDto
import uk.co.truoffers.app.data.remote.SessionTokenHolder
import uk.co.truoffers.app.data.remote.StartLoginBody
import uk.co.truoffers.app.data.remote.StartLoginDto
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
}
