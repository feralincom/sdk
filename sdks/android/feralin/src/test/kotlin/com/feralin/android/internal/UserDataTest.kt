package com.feralin.android.internal

import com.feralin.android.Consent
import com.feralin.android.FeralinConfig
import com.feralin.android.UserData
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest

/** Açık izinli e-posta/telefon özeti (saas-api 0239): ortak vektörler ve izin kapısı. */
class UserDataTest {
    private val worker = ManualWorker()
    private val transport = FakeTransport()
    private val store = MemoryEventStore()
    private val granted = Consent(analytics = true, advertising = true)
    private val noAds = Consent(analytics = true, advertising = false)

    private fun engine(consent: Consent?, childDirected: Boolean = false, consentMaxAgeDays: Int? = null, queue: EventStore = store): FeralinEngine =
        FeralinEngine(
            config = FeralinConfig("pk_test_unit", "https://collect.example.com", consent, childDirected = childDirected, consentMaxAgeDays = consentMaxAgeDays),
            storeProvider = { queue },
            transport = transport,
            referrer = { it(null) },
            appContext = { AppContext(null, null, null, null) },
            state = worker,
            net = worker,
            clock = { worker.now },
            log = { line -> logs.append(line).append('\n') },
        ).also {
            it.start()
            worker.drain()
        }

    private val logs = StringBuilder()
    private fun sha(text: String): String = MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
    private fun queued(name: String): List<JSONObject> = store.peek(100).map { JSONObject(it.payload) }.filter { it.getString("event_name") == name }
    private fun hashes(event: JSONObject): JSONObject? = event.optJSONObject("properties")?.optJSONObject("fr_user_data")
    private fun text(value: JSONObject, key: String): String? = if (value.isNull(key)) null else value.getString(key)

    private fun vectors(): JSONObject {
        var dir: File? = File("").absoluteFile
        while (dir != null) {
            val file = File(dir, "packages/sdk-web/test/user-data-vectors.json")
            if (file.isFile) return JSONObject(file.readText())
            dir = dir.parentFile
        }
        error("ortak vektör dosyası bulunamadı")
    }

    private fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }

    @Test
    fun ortakVektorlerWebVeNodeIleAyniSonucuVerir() {
        val vectors = vectors()
        for (v in vectors.getJSONArray("emails").objects()) {
            val input = v.getString("input")
            val email = text(v, "em")
            assertEquals(input, email, UserDataHash.normalizeEmail(input))
            val expected = email?.let { e -> mapOf("em" to sha(e)) + (text(v, "em_google")?.let { mapOf("em_google" to sha(it)) } ?: emptyMap()) }
            assertEquals(input, expected, UserDataHash.hash(UserData(email = input)))
        }
        for (v in vectors.getJSONArray("phones").objects()) {
            val input = v.getString("input")
            val phone = text(v, "ph")
            assertEquals(input, phone, UserDataHash.normalizePhone(input))
            val expected = phone?.let { mapOf("ph" to sha(it), "ph_digits" to sha(it.substring(1))) }
            assertEquals(input, expected, UserDataHash.hash(UserData(phone = input)))
        }
        val digest = vectors.getJSONArray("digests").objects().first { it.getString("text") == "janedoe@gmail.com" }
        assertEquals(digest.getString("sha256"), UserDataHash.hash(UserData(email = "Jane.Doe+Haber@gmail.com"))!!["em_google"])
    }

    @Test
    fun ozetYalnizReklamIzniyleGiderVeDuzDegerHicbirYerdeYok() {
        val engine = engine(granted)
        engine.identify("uye-1", UserData("Ayse@Example.com", "+90 555 111 22 33"))
        engine.track("sign_up", mapOf("plan" to "pro"))
        engine.track("fr_flag_exposure", mapOf("flag_key" to "x"))
        worker.drain()
        val event = queued("sign_up").single()
        assertEquals(sha("ayse@example.com"), hashes(event)!!.getString("em"))
        assertFalse(hashes(event)!!.has("em_google"))
        assertEquals(sha("+905551112233"), hashes(event)!!.getString("ph"))
        assertEquals(sha("905551112233"), hashes(event)!!.getString("ph_digits"))
        assertEquals("uye-1", event.getString("user_id"))
        // `fr_` sistem olaylarına eklenmez.
        assertNull(hashes(queued("fr_flag_exposure").single()))
        engine.flush(null)
        worker.drain()
        val everything = transport.requests.joinToString { it.body } + store.peek(100).joinToString { it.payload } + logs + UserData("Ayse@Example.com", "+905551112233")
        assertTrue(everything.contains(sha("ayse@example.com")))
        assertFalse(Regex("ayse@|5551112233\"|555 111", RegexOption.IGNORE_CASE).containsMatchIn(everything))
    }

    @Test
    fun izinYokkenHicbirSeyUretilmezSonradanGelenIzindeYenidenCagrilir() {
        val engine = engine(noAds)
        engine.identify("uye-2", UserData(email = "veli@example.com"))
        engine.track("sign_up", null)
        engine.setConsent(granted)
        engine.track("login", null)
        worker.drain()
        assertNull(hashes(queued("sign_up").single()))
        // İzin yokken özet hiç üretilmedi: izin gelince kendiliğinden ortaya çıkmaz.
        assertNull(hashes(queued("login").single()))
        engine.identify("uye-2", UserData(email = "veli@example.com"))
        engine.track("purchase_intent", null)
        worker.drain()
        assertEquals(sha("veli@example.com"), hashes(queued("purchase_intent").single())!!.getString("em"))
    }

    @Test
    fun izinGeriCekilinceBekleyenOlaydanVeBellektenSilinir() {
        val engine = engine(granted)
        engine.identify("uye-3", UserData(email = "kemal@example.com"))
        engine.track("sign_up", mapOf("plan" to "pro"))
        worker.drain()
        assertTrue(hashes(queued("sign_up").single()) != null)
        engine.setConsent(noAds)
        worker.drain()
        val event = queued("sign_up").single()
        assertNull(hashes(event))
        assertEquals("pro", event.getJSONObject("properties").getString("plan"))
        engine.setConsent(granted)
        engine.track("login", null)
        worker.drain()
        assertNull(hashes(queued("login").single()))
    }

    @Test
    fun kullaniciDegisinceVeCikistaOzetSilinirAyniKullanicidaKalir() {
        val engine = engine(granted)
        engine.identify("uye-4", UserData(email = "deniz@example.com"))
        engine.identify("uye-4")
        engine.track("same_user", null)
        engine.identify("uye-5")
        engine.track("other_user", null)
        worker.drain()
        assertTrue(hashes(queued("same_user").single()) != null)
        assertNull(hashes(queued("other_user").single()))
        engine.identify("uye-5", UserData(email = "deniz@example.com"))
        engine.identify("uye-5", UserData(email = "gecersiz"))
        engine.track("invalid_value", null)
        engine.identify("uye-5", UserData(email = "deniz@example.com"))
        engine.reset()
        engine.track("after_reset", null)
        worker.drain()
        assertNull(hashes(queued("after_reset").single()))
        assertFalse(store.peek(100).any { it.payload.contains("fr_user_data") })
    }

    @Test
    fun cocukKipindeVeSuresiDolmusIzindeUretilmez() {
        val child = engine(granted, childDirected = true)
        child.identify("uye-6", UserData(email = "cocuk@example.com"))
        child.track("child_event", null)
        worker.drain()
        assertNull(hashes(queued("child_event").single()))

        val queue = MemoryEventStore()
        engine(granted, consentMaxAgeDays = 1, queue = queue)
        worker.now += 2 * 86_400_000L
        val expired = engine(granted, consentMaxAgeDays = 1, queue = queue)
        expired.identify("uye-7", UserData(email = "suresi@example.com"))
        expired.track("expired_event", null)
        worker.drain()
        assertFalse(queue.peek(100).any { it.payload.contains("fr_user_data") })
    }

    @Test
    fun uygulamaninAyniAdlaVerdigiDegerDuser() {
        val engine = engine(granted)
        engine.setGlobalProperties(mapOf("fr_user_data" to "duz@example.com"))
        engine.track("sign_up", mapOf("fr_user_data" to mapOf("em" to "duz@example.com")))
        worker.drain()
        assertFalse(store.peek(100).any { it.payload.contains("duz@example.com") || it.payload.contains("fr_user_data") })
    }
}
