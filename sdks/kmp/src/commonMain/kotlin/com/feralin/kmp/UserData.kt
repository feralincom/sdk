package com.feralin.kmp

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Olay özelliği: toplayıcı onu olay deposuna yazmaz, yalnız reklam ağına giden teslim gövdesine geçirir. */
const val USER_DATA_PROPERTY: String = "fr_user_data"

/**
 * Reklam ağı eşleşmesi için düz e-posta/telefon (`identify(id, UserData(...))`). Değer cihazda normalize edilip SHA-256 ile özetlenir ve
 * atılır: kuyruğa, loga ve ağa yazılmaz. Telefon ülke koduyla (`+90…`) verilmelidir.
 */
class UserData(val email: String? = null, val phone: String? = null) {
    /** Düz değer loglara ve hata dökümlerine düşmesin. */
    override fun toString(): String = "UserData"
}

/**
 * Açık izinli e-posta/telefon özeti (saas-api migrasyonu 0239). Web SDK (`packages/sdk-web/src/userdata.ts`) ve Node SDK ile aynı normalize
 * kuralı ve aynı SHA-256 özeti; ortak vektörler `packages/sdk-web/test/user-data-vectors.json`.
 *
 * - `em`: kırpılmış küçük harfli e-posta; `em_google`: gmail.com / googlemail.com'da `@` öncesi nokta ve `+` sonrası atılmış biçim
 *   (öteki alan adlarında yoktur); `ph`: E.164 (`+` ile); `ph_digits`: `+` atılmış E.164.
 */
internal object UserDataHash {
    private const val MAX_EMAIL_LENGTH = 254

    /** Geçerli değer yoksa `null`. Dönüşte düz değer yoktur. */
    fun hash(input: UserData): Map<String, String>? {
        val out = LinkedHashMap<String, String>()
        normalizeEmail(input.email)?.let { email ->
            out["em"] = Sha256.hex(email)
            googleEmail(email)?.takeIf { it != email }?.let { out["em_google"] = Sha256.hex(it) }
        }
        normalizePhone(input.phone)?.let { phone ->
            out["ph"] = Sha256.hex(phone)
            out["ph_digits"] = Sha256.hex(phone.substring(1))
        }
        return out.takeIf { it.isNotEmpty() }
    }

    /** Biçim: tek `@`, boşluk yok, yerel kısım 1-64, alan adında nokta ve son parça 2-24 karakter (Web `EMAIL_SHAPE`). */
    fun normalizeEmail(raw: String?): String? {
        val value = raw?.trim { isSpace(it) }?.lowercase() ?: return null
        if (value.length > MAX_EMAIL_LENGTH || value.any { isSpace(it) }) return null
        val at = value.indexOf('@')
        if (at !in 1..64 || value.indexOf('@', at + 1) >= 0) return null
        val domain = value.substring(at + 1)
        val dot = domain.lastIndexOf('.')
        return value.takeIf { dot >= 1 && domain.length - dot - 1 in 2..24 }
    }

    /** Google biçimi; yerel kısım boş kalırsa `null`. */
    fun googleEmail(email: String): String? {
        val at = email.lastIndexOf('@')
        val domain = email.substring(at + 1)
        if (domain != "gmail.com" && domain != "googlemail.com") return email
        val local = email.substring(0, at).substringBefore('+').replace(".", "")
        return if (local.isEmpty()) null else "$local@$domain"
    }

    /** Ülke kodsuz numara telefon sayılmaz (ülke uydurulmaz). */
    fun normalizePhone(raw: String?): String? {
        val value = raw?.filterNot { isSpace(it) || it in "().-" } ?: return null
        if (value.length !in 9..16 || value[0] != '+' || value[1] !in '1'..'9') return null
        return value.takeIf { it.drop(2).all { c -> c in '0'..'9' } }
    }

    /** Kuyruktaki olay gövdesinden özeti siler; özet yoksa aynı metin döner. */
    fun withoutUserData(raw: String): String {
        if (!raw.contains("\"$USER_DATA_PROPERTY\"")) return raw
        val event = try {
            Json.parseToJsonElement(raw) as? JsonObject
        } catch (_: SerializationException) {
            null
        } ?: return raw
        val props = event["properties"] as? JsonObject ?: return raw
        if (USER_DATA_PROPERTY !in props) return raw
        val rest = props - USER_DATA_PROPERTY
        val clean = if (rest.isEmpty()) event - "properties" else event + ("properties" to JsonObject(rest))
        return Json.encodeToString(JsonObject.serializer(), JsonObject(clean))
    }

    fun toJson(hashes: Map<String, String>): JsonObject = JsonObject(hashes.mapValues { JsonPrimitive(it.value) })

    /** JavaScript boşluk kümesi: platformların boşluk tanımı farklıdır, özet Web ile aynı kalmalıdır. */
    private fun isSpace(c: Char): Boolean =
        c in '\u0009'..'\u000d' || c == ' ' || c == '\u00a0' || c == '\u1680' || c in '\u2000'..'\u200a' ||
            c == '\u2028' || c == '\u2029' || c == '\u202f' || c == '\u205f' || c == '\u3000' || c == '\ufeff'
}

/** SHA-256 (FIPS 180-4). Ortak kodda platform özeti yoktur; yeni bağımlılık eklememek için saf Kotlin uygulamasıdır. */
internal object Sha256 {
    private val K = intArrayOf(
        0x428a2f98, 0x71374491, -0x4a3f0431, -0x164a245b, 0x3956c25b, 0x59f111f1, -0x6dc07d5c, -0x54e3a12b,
        -0x27f85568, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, -0x7f214e02, -0x6423f959, -0x3e640e8c,
        -0x1b64963f, -0x1041b87a, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        -0x67c1aeae, -0x57ce3993, -0x4ffcd838, -0x40a68039, -0x391ff40d, -0x2a586eb9, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, -0x7e3d36d2, -0x6d8dd37b,
        -0x5d40175f, -0x57e599b5, -0x3db47490, -0x3893ae5d, -0x2e6d17e7, -0x2966f9dc, -0xbf1ca7b, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, -0x7b3787ec, -0x7338fdf8, -0x6f410006, -0x5baf9315, -0x41065c09, -0x398e870e,
    )

    /** UTF-8 metnin özeti, küçük harfli onaltılı. */
    fun hex(text: String): String = digest(text.encodeToByteArray()).joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }

    fun digest(message: ByteArray): ByteArray {
        val h = intArrayOf(0x6a09e667, -0x4498517b, 0x3c6ef372, -0x5ab00ac6, 0x510e527f, -0x64fa9774, 0x1f83d9ab, 0x5be0cd19)
        val padded = ByteArray((message.size + 8) / 64 * 64 + 64)
        message.copyInto(padded)
        padded[message.size] = 0x80.toByte()
        val bits = message.size.toLong() * 8
        for (i in 0 until 8) padded[padded.size - 1 - i] = (bits ushr (8 * i)).toByte()

        val w = IntArray(64)
        for (chunk in padded.indices step 64) {
            for (i in 0 until 16) {
                val j = chunk + i * 4
                w[i] = (padded[j].toInt() and 0xff shl 24) or (padded[j + 1].toInt() and 0xff shl 16) or
                    (padded[j + 2].toInt() and 0xff shl 8) or (padded[j + 3].toInt() and 0xff)
            }
            for (i in 16 until 64) {
                val s0 = w[i - 15].rotateRight(7) xor w[i - 15].rotateRight(18) xor (w[i - 15] ushr 3)
                val s1 = w[i - 2].rotateRight(17) xor w[i - 2].rotateRight(19) xor (w[i - 2] ushr 10)
                w[i] = w[i - 16] + s0 + w[i - 7] + s1
            }
            val v = h.copyOf()
            for (i in 0 until 64) {
                val s1 = v[4].rotateRight(6) xor v[4].rotateRight(11) xor v[4].rotateRight(25)
                val ch = (v[4] and v[5]) xor (v[4].inv() and v[6])
                val t1 = v[7] + s1 + ch + K[i] + w[i]
                val s0 = v[0].rotateRight(2) xor v[0].rotateRight(13) xor v[0].rotateRight(22)
                val t2 = s0 + ((v[0] and v[1]) xor (v[0] and v[2]) xor (v[1] and v[2]))
                v.copyInto(v, 1, 0, 7)
                v[4] += t1
                v[0] = t1 + t2
            }
            for (i in 0 until 8) h[i] += v[i]
        }
        return ByteArray(32) { (h[it / 4] ushr (24 - it % 4 * 8)).toByte() }
    }
}
