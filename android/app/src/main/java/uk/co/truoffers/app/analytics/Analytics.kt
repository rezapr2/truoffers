package uk.co.truoffers.app.analytics

import uk.co.truoffers.app.core.bestEffort
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import uk.co.truoffers.app.data.remote.EventBatchBody
import uk.co.truoffers.app.data.remote.EventBody
import uk.co.truoffers.app.data.remote.TruOffersApi

/**
 * The website's funnel events (blueprint §16.2), so takeaways' Insights count visits from the app: offer views, order
 * clicks, calls, code copies and so on. Anonymous: no visit id or device id is sent, only `app: android`.
 * Events are batched and sent every few seconds; failures are dropped, never retried or shown.
 */
class Analytics(private val api: TruOffersApi, scope: CoroutineScope) {
    private val queue = Channel<EventBody>(capacity = 200, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private val seenImpressions = mutableSetOf<String>()
    @Volatile private var alertVisit: AlertVisit? = null

    init {
        scope.launch {
            while (true) {
                val batch = mutableListOf(queue.receive())
                withTimeoutOrNull(3_000) {
                    while (batch.size < 20) batch += queue.receive()
                }
                bestEffort { api.trackBatch(EventBatchBody(batch)) }
            }
        }
    }

    fun track(
        event: String,
        offerId: String? = null,
        takeawayId: String? = null,
        area: String? = null,
        extra: Map<String, String> = emptyMap(),
    ) {
        queue.trySend(
            EventBody(
                eventName = event,
                offerId = offerId,
                businessId = takeawayId,
                postcodeArea = area?.take(10),
                metadata = buildJsonObject {
                    put("app", JsonPrimitive("android"))
                    alertVisit?.takeIf { event in ALERT_CLICKS && it.takeawayId == takeawayId }?.let { put("alertId", JsonPrimitive(it.alertId)) }
                    extra.forEach { (k, v) -> put(k, JsonPrimitive(v)) }
                },
            ),
        )
    }

    /**
     * A deal opened from an alert the takeaway paid for. Its order and call taps from here on carry the alert's id, which
     * is how the takeaway sees what the alert did. The id says which alert, never who opened it.
     */
    fun alertOpened(alertId: String, offerId: String, takeawayId: String, area: String?) {
        alertVisit = AlertVisit(alertId, takeawayId)
        track("alert_open", offerId, takeawayId, area, mapOf("alertId" to alertId))
    }

    /** One impression per offer per app session, as the website counts a card shown once per visit. */
    fun impression(offerId: String, takeawayId: String?, area: String?) {
        val first = synchronized(seenImpressions) { seenImpressions.add(offerId) }
        if (first) track("offer_impression", offerId, takeawayId, area)
    }

    /** Kept in memory only, so it is gone when the app closes. */
    private class AlertVisit(val alertId: String, val takeawayId: String)

    private companion object {
        val ALERT_CLICKS = setOf("order_click", "call_click")
    }
}
