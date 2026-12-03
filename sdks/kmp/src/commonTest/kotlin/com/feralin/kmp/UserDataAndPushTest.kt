package com.feralin.kmp

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

class UserDataAndPushTest {
    private val granted = Consent(analytics = true, advertising = true)

    private fun hashes(event: JsonObject): JsonObject? = event["properties"]?.jsonObject?.get(USER_DATA_PROPERTY)?.jsonObject

    @Test
    fun hashGoesOnlyWithAdvertisingConsentAndPlainValueNever() = runTest {
        val collector = FakeCollector()
        val client = FeralinClient(config(granted), collector)
        val data = UserData("Ayse@Example.com", "+90 555 111 22 33")
        client.identify("uye-1", data)
        client.track("sign_up", mapOf("plan" to "pro", USER_DATA_PROPERTY to mapOf("em" to "duz@example.com")))
        client.track("fr_flag_exposure", mapOf("flag_key" to "x"))
        client.track("other", userId = "baska-uye")
        client.flush()
        val events = collector.request(0).events
        assertEquals(Sha256.hex("ayse@example.com"), hashes(events[0])!!.getValue("em").jsonPrimitive.content)
        assertEquals(Sha256.hex("+905551112233"), hashes(events[0])!!.getValue("ph").jsonPrimitive.content)
        assertEquals(Sha256.hex("905551112233"), hashes(events[0])!!.getValue("ph_digits").jsonPrimitive.content)
        assertFalse("em_google" in hashes(events[0])!!)
        assertNull(hashes(events[1]))
        assertNull(hashes(events[2]))
        val dump = collector.request(0).body.toString() + data + client.status() + config(granted)
        assertFalse(Regex("ayse@|duz@|555 111|5551112233\"", RegexOption.IGNORE_CASE).containsMatchIn(dump))
        client.close()
    }

    @Test
    fun nothingIsProducedWithoutConsent() = runTest {
        val collector = FakeCollector()
        val client = FeralinClient(config(ANALYTICS), collector)
        client.identify("uye-2", UserData(email = "veli@example.com"))
        client.track("a")
        client.setConsent(granted)
        client.track("b")
        client.identify("uye-2", UserData(email = "veli@example.com"))
        client.track("c")
        client.flush()
        assertEquals(listOf(false, false, true), collector.request(0).events.map { hashes(it) != null })
        client.close()
    }

    @Test
    fun withdrawalRemovesHashFromQueueAndPinnedBatch() = runTest {
        val collector = FakeCollector(listOf(Step.Fail("ağ yok")))
        val client = FeralinClient(config(granted), collector)
        client.identify("uye-3", UserData(email = "kemal@example.com"))
        client.track("only_hash")
        client.track("with_props", mapOf("plan" to "pro", "adet" to 3, "oran" to 0.5))
        client.flush()
        assertNotNull(hashes(collector.request(0).events[0]))
        client.setConsent(ANALYTICS)
        client.setConsent(granted)
        client.track("after")
        client.flush()
        val events = collector.request(1).events
        assertEquals(3, events.size)
        assertTrue(events.all { hashes(it) == null })
        assertEquals(collector.request(0).events[1].getValue("properties").jsonObject - USER_DATA_PROPERTY, events[1].getValue("properties").jsonObject.toMap())
        client.close()
    }

    @Test
    fun userSwitchInvalidValueAndChildModeClearHash() = runTest {
        val collector = FakeCollector()
        val client = FeralinClient(config(granted), collector)
        val data = UserData(email = "deniz@example.com")
        client.identify("uye-4", data)
        client.identify("uye-4")
        client.track("same_user")
        client.identify("uye-5")
        client.track("other_user")
        client.identify("uye-5", data)
        client.identify("uye-5", UserData(email = "gecersiz"))
        client.track("invalid")
        client.identify("uye-5", data)
        client.identify(null)
        client.track("signed_out")
        client.flush()
        assertEquals(listOf(true, false, false, false), collector.request(0).events.map { hashes(it) != null })
        client.close()

        val child = FakeCollector()
        val childClient = FeralinClient(config(granted).copy(childDirected = true), child)
        childClient.identify("uye-6", data)
        childClient.track("a", mapOf(ATTRIBUTION_CLICK_PROPERTY to "c1"))
        childClient.setConsent(granted)
        childClient.identify("uye-6", data)
        childClient.track("b")
        childClient.flush()
        for (event in child.request(0).events) {
            assertNull(hashes(event))
            assertEquals("false", event.getValue("consent").jsonObject.getValue("advertising").jsonPrimitive.content)
        }
        assertFalse(child.request(0).body.toString().contains("fr_click"))
        childClient.close()
    }

    @Test
    fun pushTokenIsValidatedAndSentOnce() = runTest {
        val collector = FakeCollector()
        val client = FeralinClient(config(), collector)
        val token = "fGcm-Token_123:APA91bExample.Example="
        for (bad in listOf("", "kisa", "a".repeat(4097), "bosluk var bosluk var bosluk", "a".repeat(30) + "é")) assertNull(client.setPushToken(bad))
        assertNotNull(client.setPushToken(" $token ", anonymousId = "kurulum-1"))
        assertNull(client.setPushToken(token, anonymousId = "kurulum-1"))
        assertNotNull(client.setPushToken("ab".repeat(32)))
        client.flush()
        val events = collector.request(0).events
        assertEquals(listOf(PUSH_TOKEN_EVENT_NAME, PUSH_TOKEN_EVENT_NAME), events.map { it.getValue("event_name").jsonPrimitive.content })
        assertEquals(token, events[0].getValue("properties").jsonObject.getValue("push_token").jsonPrimitive.content)
        assertEquals("kurulum-1", events[0].getValue("anonymous_id").jsonPrimitive.content)
        client.close()

        // İzin yokken belirteç "gönderildi" sayılmaz.
        val denied = FeralinClient(config(Consent()), FakeCollector())
        assertNull(denied.setPushToken(token))
        denied.setConsent(ANALYTICS)
        assertNotNull(denied.setPushToken(token))
        denied.close()
    }

    @Test
    fun pushOpenCarriesOnlyClosedList() = runTest {
        val collector = FakeCollector()
        val client = FeralinClient(config(), collector)
        assertTrue(isUninstallCheck(mapOf(UNINSTALL_CHECK_KEY to "1")))
        assertFalse(isUninstallCheck(mapOf(UNINSTALL_CHECK_KEY to 1)))
        assertNull(client.trackPushOpen(mapOf(UNINSTALL_CHECK_KEY to "1", "utm_campaign" to "x")))
        client.trackPushOpen(mapOf("utm_campaign" to " bahar ", "fr_push_id" to "p1", "title" to "Merhaba", "utm_source" to "a".repeat(129), "utm_term" to 5))
        client.trackPushOpen(emptyMap())
        client.flush()
        val props = collector.request(0).events.map { event -> event.getValue("properties").jsonObject.mapValues { it.value.jsonPrimitive.content } }
        assertEquals(mapOf("utm_campaign" to "bahar", "push_id" to "p1", "utm_medium" to "push"), props[0])
        assertEquals(mapOf("utm_medium" to "push"), props[1])
        client.close()
    }
}
