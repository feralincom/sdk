package com.feralin.android.internal

import com.feralin.android.UserData
import java.security.MessageDigest
import java.util.Locale

/**
 * Açık izinli e-posta/telefon özeti (saas-api migrasyonu 0239). Web SDK (`packages/sdk-web/src/userdata.ts`) ve Node SDK ile aynı normalize
 * kuralı ve aynı SHA-256 özeti; ortak vektörler `packages/sdk-web/test/user-data-vectors.json`. Düz değer yalnız bu çağrının yerel
 * değişkenlerindedir: alana, kuyruğa, diske ve loga yazılmaz.
 *
 * - `em`: kırpılmış küçük harfli e-posta; `em_google`: gmail.com / googlemail.com'da `@` öncesi nokta ve `+` sonrası atılmış biçim
 *   (öteki alan adlarında yoktur); `ph`: E.164 (`+` ile); `ph_digits`: `+` atılmış E.164.
 */
internal object UserDataHash {
    /** Olay özelliği: toplayıcı onu olay deposuna yazmaz, yalnız reklam ağına giden teslim gövdesine geçirir. */
    const val PROPERTY = "fr_user_data"
    private const val MAX_EMAIL_LENGTH = 254

    /** Geçerli değer yoksa `null`. Dönüşte düz değer yoktur. */
    fun hash(input: UserData): Map<String, String>? {
        val out = LinkedHashMap<String, String>()
        normalizeEmail(input.email)?.let { email ->
            out["em"] = sha256(email)
            googleEmail(email)?.takeIf { it != email }?.let { out["em_google"] = sha256(it) }
        }
        normalizePhone(input.phone)?.let { phone ->
            out["ph"] = sha256(phone)
            out["ph_digits"] = sha256(phone.substring(1))
        }
        return out.takeIf { it.isNotEmpty() }
    }

    /** Biçim: tek `@`, boşluk yok, yerel kısım 1-64, alan adında nokta ve son parça 2-24 karakter (Web `EMAIL_SHAPE`). */
    fun normalizeEmail(raw: String?): String? {
        val value = raw?.trim { isSpace(it) }?.lowercase(Locale.ROOT) ?: return null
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

    /** JavaScript boşluk kümesi: platformların boşluk tanımı farklıdır, özet Web ile aynı kalmalıdır. */
    private fun isSpace(c: Char): Boolean =
        c in '\u0009'..'\u000d' || c == ' ' || c == '\u00a0' || c == '\u1680' || c in '\u2000'..'\u200a' ||
            c == '\u2028' || c == '\u2029' || c == '\u202f' || c == '\u205f' || c == '\u3000' || c == '\ufeff'

    private fun sha256(text: String): String {
        val out = StringBuilder(64)
        for (byte in MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))) {
            out.append(Character.forDigit((byte.toInt() shr 4) and 0xf, 16)).append(Character.forDigit(byte.toInt() and 0xf, 16))
        }
        return out.toString()
    }
}
