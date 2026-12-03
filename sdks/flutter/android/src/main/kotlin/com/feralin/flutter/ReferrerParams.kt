package com.feralin.flutter

import java.net.URLDecoder

/**
 * Play Install Referrer dizgisini izin listesiyle süzer; ham dizgi Dart'a geçmez, saklanmaz ve loglanmaz.
 * Bilinmeyen parametre okunmaz. Değer doğrulaması Dart tarafında aynı kurallarla yinelenir.
 */
internal object ReferrerParams {
    private val ALLOWED = setOf("fr_click", "fr_dl", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content")

    /** Google Ads tıklama kimlikleri; yalnız Play Install Referrer'da anlamlıdır, AppGallery okumasında süzülür. */
    private val GOOGLE_CLICK_IDS = setOf("gclid", "gbraid", "wbraid")
    private val GOOGLE_CLICK_ID_PATTERN = Regex("^[A-Za-z0-9._~-]{4,512}$")

    /**
     * Install Referrer API'nin tıklama ve kurulum başlangıcı zamanlarını (saniye) yalnız Google tıklama kimliği bulunduysa ekler; 0 ya da
     * negatif değer (API bilmiyor) yazılmaz. Dart tarafı değeri rakam dizgisi olarak doğrular.
     */
    fun withReferrerTimestamps(params: Map<String, String>, clickSeconds: Long, installBeginSeconds: Long): Map<String, String> {
        if (GOOGLE_CLICK_IDS.none { it in params }) return params
        val out = LinkedHashMap(params)
        if (clickSeconds > 0) out["referrer_click_ts"] = clickSeconds.toString()
        if (installBeginSeconds > 0) out["install_begin_ts"] = installBeginSeconds.toString()
        return out
    }

    fun parse(raw: String?, googleClickIds: Boolean = false): Map<String, String> {
        if (raw.isNullOrBlank()) return emptyMap()
        val text = if (!raw.contains('=') && raw.contains("%3D", ignoreCase = true)) decode(raw) ?: raw else raw
        val out = LinkedHashMap<String, String>()
        val seenGoogle = HashSet<String>()
        for (pair in text.split('&')) {
            val eq = pair.indexOf('=')
            if (eq <= 0) continue
            val key = decode(pair.substring(0, eq)) ?: continue
            if (googleClickIds && key in GOOGLE_CLICK_IDS) {
                // Aynı anahtarın ilk değeri geçerlidir; boş ya da desene uymayan ilk değer düşer.
                val value = decode(pair.substring(eq + 1))?.trim().orEmpty()
                if (seenGoogle.add(key) && GOOGLE_CLICK_ID_PATTERN.matches(value)) out[key] = value
                continue
            }
            if (key !in ALLOWED || key in out) continue
            val value = decode(pair.substring(eq + 1))?.trim().orEmpty()
            if (value.isNotEmpty()) out[key] = value
        }
        return out
    }

    private fun decode(text: String): String? = try {
        URLDecoder.decode(text, "UTF-8")
    } catch (_: IllegalArgumentException) {
        null
    }
}
