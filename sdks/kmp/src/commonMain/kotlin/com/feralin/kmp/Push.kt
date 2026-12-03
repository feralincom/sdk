package com.feralin.kmp

/** Push belirteci olayı (kaldırma ölçümü, saas-api 0180); Android ve Swift çekirdekleriyle aynı sözleşme. */
const val PUSH_TOKEN_EVENT_NAME: String = "fr_push_token"
const val PUSH_OPEN_EVENT_NAME: String = "fr_push_open"

/** Sunucunun kaldırma ölçümü için gönderdiği içeriksiz bildirimin tek alanı. */
const val UNINSTALL_CHECK_KEY: String = "fr_uninstall_check"

internal object PushRules {
    const val TOKEN_PROPERTY = "push_token"
    private const val MAX_VALUE_LENGTH = 128
    private val OPEN_KEYS = listOf("utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fr_push_id")

    /** FCM kayıt belirteci ya da onaltılı APNs cihaz belirteci; kırpılır. Biçimi bozuksa `null`. */
    fun token(raw: String): String? {
        val value = raw.trim()
        if (value.length !in 20..4096) return null
        return value.takeIf { it.all { c -> c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9' || c in ":_-.=" } }
    }

    /** Yalnız kapalı listedeki alanlar taşınır; kaldırma ölçümü bildirimi açılış sayılmaz (`null`). */
    fun openProperties(data: Map<String, Any?>): Map<String, Any?>? {
        if (data[UNINSTALL_CHECK_KEY] == "1") return null
        val out = LinkedHashMap<String, Any?>()
        for (key in OPEN_KEYS) {
            val value = (data[key] as? String)?.trim() ?: continue
            if (value.isEmpty() || value.length > MAX_VALUE_LENGTH || value.any { it.isISOControl() }) continue
            out[if (key == "fr_push_id") "push_id" else key] = value
        }
        // Kampanya bilgisi olmayan bildirim de açılış olarak sayılır; ortam "push" olur.
        if ("utm_medium" !in out) out["utm_medium"] = "push"
        return out
    }
}

/** Gelen bildirim Feralin'in kaldırma ölçümü bildirimi mi? `true` ise uygulama iletiyi yok saymalıdır (içeriksizdir). */
fun isUninstallCheck(data: Map<String, Any?>): Boolean = data[UNINSTALL_CHECK_KEY] == "1"
