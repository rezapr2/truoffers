package uk.co.truoffers.business.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import uk.co.truoffers.business.data.remote.ApiClient
import uk.co.truoffers.business.data.remote.ApiErrors
import java.io.IOException

class ApiErrorsTest {
    @Test fun `reads each shape the API sends`() {
        assertEquals("No", ApiErrors.from("""{"message":"No"}""", 400).message)
        assertEquals("One, Two", ApiErrors.from("""{"message":["One","Two"]}""", 400).message)
        val limit = ApiErrors.from("""{"statusCode":403,"message":{"message":"Free has 2 live offers","code":"plan_limit"}}""", 403)
        assertEquals("Free has 2 live offers", limit.message)
        assertTrue(limit.needsPlan)
        // Nest puts an exception's own object at the top when it has a message
        assertEquals("possible_duplicates", ApiErrors.from("""{"message":"Is it one of these?","code":"possible_duplicates","duplicates":[]}""", 409).code)
    }

    @Test fun `never shows a server's own words when it broke`() {
        assertTrue("trouble" in ApiErrors.from("""{"message":"E11000 duplicate key"}""", 500).message)
        assertTrue("trouble" in ApiErrors.from("<html>Bad gateway</html>", 502).message)
        assertTrue(ApiErrors.from(IOException("Unable to resolve host")).isOffline)
    }

    @Test fun `photos come from the API, and nothing else does`() {
        assertNull(ApiClient.imageUrl(" "))
        assertNull(ApiClient.imageUrl("javascript:alert(1)"))
        assertEquals("https://x.test/a.png", ApiClient.imageUrl("https://x.test/a.png"))
        assertTrue(ApiClient.imageUrl("/api/files/public/2026/12/0123456789abcdef0123456789abcdef.jpg", 320)!!.endsWith(".jpg?w=320"))
    }
}
