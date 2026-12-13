package uk.co.truoffers.app.ui.screens.account

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import uk.co.truoffers.app.BuildConfig
import uk.co.truoffers.app.data.remote.ApiException
import uk.co.truoffers.app.data.repository.AccountRepository

data class SignInState(
    val step: Step = Step.EMAIL,
    val email: String = "",
    val marketing: Boolean = false,
    val code: String = "",
    val busy: Boolean = false,
    val error: String? = null,
    val resendIn: Int = 0,
    /** Debug builds against a development API: the code the API returned, so testers needn't read the email log. */
    val devCode: String? = null,
) {
    enum class Step { EMAIL, CODE }
}

class SignInViewModel(private val account: AccountRepository) : ViewModel() {
    private val _state = MutableStateFlow(SignInState())
    val state: StateFlow<SignInState> = _state.asStateFlow()
    private val _done = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val done: SharedFlow<Unit> = _done.asSharedFlow()
    private var countdown: Job? = null

    fun onEmail(value: String) = _state.update { it.copy(email = value.trim(), error = null) }
    fun onMarketing(value: Boolean) = _state.update { it.copy(marketing = value) }

    fun sendCode() {
        val s = _state.value
        if (!EMAIL.matches(s.email)) {
            _state.update { it.copy(error = "Enter your email address, like name@example.com") }
            return
        }
        if (s.busy) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                val sent = account.startSignIn(s.email, s.marketing)
                _state.update {
                    it.copy(
                        step = SignInState.Step.CODE,
                        busy = false,
                        code = "",
                        devCode = sent.devCode.takeIf { BuildConfig.DEBUG },
                    )
                }
                startCountdown(sent.resendAfterSeconds)
            } catch (e: ApiException) {
                _state.update { it.copy(busy = false, error = e.message) }
            }
        }
    }

    fun onCode(value: String) {
        val digits = value.filter { it.isDigit() }.take(6)
        _state.update { it.copy(code = digits, error = null) }
        if (digits.length == 6) verify(digits)
    }

    private fun verify(code: String) {
        if (_state.value.busy) return
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            try {
                account.verifyCode(_state.value.email, code)
                _state.update { it.copy(busy = false) }
                _done.tryEmit(Unit)
            } catch (e: ApiException) {
                _state.update { it.copy(busy = false, code = "", error = e.message) }
            }
        }
    }

    fun resend() {
        if (_state.value.resendIn > 0) return
        sendCode()
    }

    fun changeEmail() {
        countdown?.cancel()
        _state.update { it.copy(step = SignInState.Step.EMAIL, code = "", error = null, devCode = null, resendIn = 0) }
    }

    private fun startCountdown(seconds: Int) {
        countdown?.cancel()
        countdown = viewModelScope.launch {
            for (left in seconds downTo 0) {
                _state.update { it.copy(resendIn = left) }
                if (left > 0) delay(1000)
            }
        }
    }

    companion object {
        val EMAIL = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$")
    }
}
