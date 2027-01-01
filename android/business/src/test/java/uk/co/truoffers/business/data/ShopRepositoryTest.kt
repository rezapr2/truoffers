package uk.co.truoffers.business.data

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ShopRepositoryTest {
    private val server = FakeServer()
    private val store = FakeStore()
    private val shops = ShopRepository(server.api, store)

    private fun shop(id: String, name: String) = """{"_id":"$id","name":"$name","slug":"$id","status":"active"}"""
    private fun manage(id: String, name: String) = """{"business":${shop(id, name)},"myRole":"owner","plan":{"key":"free","name":"Free","limits":{"maxLiveOffers":2,"maxPhotos":5}}}"""

    private fun two() = server.on("GET businesses/mine", "[${shop("a", "Dial A Curry")},${shop("b", "Dial A Pizza")}]").on("GET businesses/a/manage", manage("a", "Dial A Curry")).on("GET businesses/b/manage", manage("b", "Dial A Pizza"))

    @Test fun `opens the one they last looked at, or the first`() = runTest {
        two()
        shops.load()
        assertEquals("Dial A Curry", shops.current.value?.business?.name)
        store.shop = "b"
        ShopRepository(server.api, store).let { again ->
            again.load()
            assertEquals("Dial A Pizza", again.current.value?.business?.name)
        }
        store.shop = "gone"
        ShopRepository(server.api, store).let { again ->
            again.load()
            assertEquals("Dial A Curry", again.current.value?.business?.name)
        }
    }

    @Test fun `remembers a switch`() = runTest {
        two()
        shops.load()
        shops.select("b")
        assertEquals("b", shops.id)
        assertEquals("b", store.shop)
    }

    @Test fun `someone without a takeaway has none`() = runTest {
        server.on("GET businesses/mine", "[]")
        shops.load()
        assertEquals(emptyList<Any>(), shops.shops.value)
        assertNull(shops.current.value)
    }

    @Test fun `says which changes are checked first`() = runTest {
        two().on("PATCH businesses/a", """{"heldFields":["phone"],"name":"Dial A Curry"}""")
        shops.load()
        assertEquals(listOf("phone"), shops.update(buildJsonObject { put("phone", "0121 496 0123") }))
        assertEquals("""{"phone":"0121 496 0123"}""", server.asked.first { it.call.startsWith("PATCH") }.body)
    }

    @Test fun `keeps the takeaway they chose until the claim has started`() = runTest {
        val chosen = PendingClaim(businessId = "a", name = "Dial A Curry")
        shops.setPendingClaim(chosen)
        server.on("POST claims", """{"message":"Something went wrong"}""", 500)
        assertTrue(runCatching { shops.startClaim(chosen) }.isFailure)
        assertEquals(chosen, shops.pendingClaim())
        server.on("POST claims", """{"_id":"c1","status":"draft","business":${shop("a", "Dial A Curry")}}""", 201)
        assertNotNull(shops.startClaim(chosen))
        assertNull(shops.pendingClaim())
    }
}
