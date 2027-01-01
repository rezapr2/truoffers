package uk.co.truoffers.business.core

import kotlin.coroutines.cancellation.CancellationException

/**
 * Runs [block] for its side effect, ignoring any failure: for best-effort work such as analytics, a background refresh
 * or a courtesy call to the API. Unlike runCatching it never swallows coroutine cancellation.
 */
inline fun bestEffort(block: () -> Unit) {
    try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        // Ignored on purpose: the caller doesn't depend on this succeeding
    }
}

/** The value of [block], or null if it failed (cancellation still propagates). */
inline fun <T> orNull(block: () -> T): T? = try {
    block()
} catch (e: CancellationException) {
    throw e
} catch (_: Exception) {
    null
}
