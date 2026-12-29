package uk.co.truoffers.app.core

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Test
import uk.co.truoffers.app.analytics.Analytics
import uk.co.truoffers.app.data.FakeApi
import uk.co.truoffers.app.data.remote.EventBatchBody
import uk.co.truoffers.app.data.remote.EventBody

@OptIn(ExperimentalCoroutinesApi::class)
class AlertVisitTest {
    @Test fun `taps on the takeaway that paid carry its alert, and nobody else's do`() = runTest {
        val sent = mutableListOf<EventBody>()
        val api = object : FakeApi() {
            override suspend fun trackBatch(body: EventBatchBody): ResponseBody {
                sent += body.events
                return "".toResponseBody()
            }
        }
        val analytics = Analytics(api, backgroundScope)
        analytics.track("order_click", "o1", "b1")
        analytics.alertOpened("a1", "o1", "b1", "LS6")
        analytics.track("order_click", "o1", "b1", extra = mapOf("clickId" to "c1"))
        analytics.track("call_click", takeawayId = "b1")
        analytics.track("order_click", "o2", "b2")
        analytics.track("offer_detail_view", "o1", "b1")
        advanceTimeBy(5_000)
        assertEquals(
            listOf("order_click" to null, "alert_open" to "a1", "order_click" to "a1", "call_click" to "a1", "order_click" to null, "offer_detail_view" to null),
            sent.map { it.eventName to it.metadata?.get("alertId")?.jsonPrimitive?.content },
        )
    }
}
