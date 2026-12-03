package com.feralin.android.internal

import java.net.URI
import java.net.URLDecoder

/** Sözleşmedeki `properties.attribution_source` değerleri. */
internal object AttributionSource {
    const val PLAY_INSTALL_REFERRER = "play_install_referrer"
    const val HUAWEI_INSTALL_REFERRER = "huawei_install_referrer"
    const val SAMSUNG_INSTALL_REFERRER = "samsung_install_referrer"
    const val APP_LINK = "app_link"
    const val NONE = "none"
}

/**
 * Referrer veya URL'den alınmasına izin verilen tek veri: `fr_click`, standart `utm_*` ve yalnız Play Install Referrer'dan
 * Google Ads tıklama kimlikleri (`gclid`, `gbraid`, `wbraid`).
 */
internal data class AttributionParams(
    val frClick: String?,
    val utm: Map<String, String>,
    val deepLinkPath: String? = null,
    /** Yönlendiricinin okunduğu mağaza; olayın `attribution_source` değeri olur. */
    val source: String = AttributionSource.PLAY_INSTALL_REFERRER,
    /** Google Ads uygulama kampanyasının referrer'a koyduğu tıklama kimlikleri; yalnız Play bağlamında dolar. */
    val googleClickIds: Map<String, String> = emptyMap(),
    /**
     * Install Referrer API'nin tıklama ve kurulum başlangıcı zamanları (saniye, cihaz saati; `referrer_click_ts`, `install_begin_ts`).
     * Yalnız Google tıklama kimliğiyle birlikte yazılır: sunucu tıklama zamanını ve tıklama-kurulum süresini bu kanıtta bunlarla bilir.
     */
    val referrerTimestamps: Map<String, Long> = emptyMap(),
) {
    val isEmpty: Boolean get() = frClick == null && utm.isEmpty() && googleClickIds.isEmpty()

    /** Play'in tıklama yokken döndürdüğü varsayılan (`organic` / `(not set)`) kanıt sayılmaz; Google tıklama kimliği kanıttır. */
    val isPlayOrganicDefault: Boolean
        get() = frClick == null && googleClickIds.isEmpty() &&
            (utm["utm_medium"].equals("organic", ignoreCase = true) || utm["utm_source"] == "(not set)")

    fun writeTo(target: MutableMap<String, Any?>) {
        frClick?.let { target["fr_click"] = it }
        target.putAll(utm)
        target.putAll(googleClickIds)
        if (googleClickIds.isNotEmpty()) target.putAll(referrerTimestamps)
    }

    /** Play Install Referrer API'nin zamanlarını ekler; 0 ya da negatif değer (API bilmiyor) yazılmaz, kimlik yoksa hiçbiri eklenmez. */
    fun withReferrerTimestamps(clickSeconds: Long, installBeginSeconds: Long): AttributionParams {
        if (googleClickIds.isEmpty()) return this
        val stamps = LinkedHashMap<String, Long>()
        if (clickSeconds > 0) stamps[REFERRER_CLICK_TS] = clickSeconds
        if (installBeginSeconds > 0) stamps[INSTALL_BEGIN_TS] = installBeginSeconds
        return if (stamps.isEmpty()) this else copy(referrerTimestamps = stamps)
    }

    companion object {
        val EMPTY = AttributionParams(null, emptyMap())
        private const val FR_CLICK = "fr_click"
        private const val FR_DEEP_LINK = "fr_dl"
        private const val MAX_DEEP_LINK_LENGTH = 200
        // Link-router ve saas-api ile aynı kural: şema ve host taşıyamaz, yalnız uygulama içi yol.
        private val DEEP_LINK_PATTERN = Regex("^/[A-Za-z0-9._~!$'()*+,;=:@%/?&-]*$")

        // Kodlanmış nokta, bölü, ters bölü, kontrol karakteri ya da bozuk kaçış: `%2e%2e` URL birleştirmede üst dizine çıkar.
        private val DEEP_LINK_UNSAFE_ESCAPE = Regex("%(?:2e|2f|5c|0[0-9a-f]|1[0-9a-f]|7f|[^0-9a-f]|[0-9a-f](?:[^0-9a-f]|$)|$)", RegexOption.IGNORE_CASE)
        private const val MAX_VALUE_LENGTH = 256
        private val UTM_KEYS = setOf("utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content")
        private val FR_CLICK_PATTERN = Regex("^[A-Za-z0-9._~-]{1,256}$")

        /** Google Ads tıklama kimlikleri; ad ve desen toplayıcıdaki reklam ağı eşleştirme kimlikleriyle aynıdır. */
        val GOOGLE_CLICK_ID_KEYS = setOf("gclid", "gbraid", "wbraid")
        const val REFERRER_CLICK_TS = "referrer_click_ts"
        const val INSTALL_BEGIN_TS = "install_begin_ts"
        /** Reklam izni yokken atıf olayından düşen Play referrer Google özellikleri: kimlikler ve onlara bağlı zamanlar. */
        val GOOGLE_REFERRER_KEYS = GOOGLE_CLICK_ID_KEYS + setOf(REFERRER_CLICK_TS, INSTALL_BEGIN_TS)
        private val GOOGLE_CLICK_ID_PATTERN = Regex("^[A-Za-z0-9._~-]{4,512}$")

        /**
         * `a=b&c=d` dizgisini izin listesiyle ayrıştırır. Bilinmeyen parametre okunmaz ve hiçbir yerde saklanmaz.
         * Bozuk kodlanmış parça yok sayılır; aynı anahtarın ilk değeri geçerlidir.
         * [googleClickIds] yalnız Play Install Referrer için açılır: Google Ads kimliği yalnız Play'in referrer'ında anlamlıdır;
         * Galaxy Store, AppGallery ve derin bağlantı adresinde (web SDK okur) okunmaz.
         */
        fun parseQuery(raw: String?, googleClickIds: Boolean = false): AttributionParams {
            if (raw.isNullOrBlank()) return EMPTY
            // Bazı kampanya araçları referrer'ın tamamını bir kez daha kodlar.
            val text = if (!raw.contains('=') && raw.contains("%3D", ignoreCase = true)) decode(raw) ?: raw else raw
            var frClick: String? = null
            var deepLinkPath: String? = null
            val utm = LinkedHashMap<String, String>()
            val google = LinkedHashMap<String, String>()
            val seenGoogle = HashSet<String>()
            for (pair in text.split('&')) {
                val eq = pair.indexOf('=')
                if (eq <= 0) continue
                val key = decode(pair.substring(0, eq)) ?: continue
                val isGoogle = googleClickIds && key in GOOGLE_CLICK_ID_KEYS
                if (key != FR_CLICK && key != FR_DEEP_LINK && key !in UTM_KEYS && !isGoogle) continue
                val value = decode(pair.substring(eq + 1))?.trim().orEmpty()
                if (isGoogle) {
                    // Web SDK ile aynı: aynı anahtarın ilk değeri geçerlidir; boş ya da desene uymayan ilk değer düşer, sonraki tekrar onun yerine geçmez.
                    if (seenGoogle.add(key) && GOOGLE_CLICK_ID_PATTERN.matches(value)) google[key] = value
                    continue
                }
                if (value.isEmpty()) continue
                if (key == FR_CLICK) {
                    if (frClick == null && FR_CLICK_PATTERN.matches(value)) frClick = value
                } else if (key == FR_DEEP_LINK) {
                    if (deepLinkPath == null && isValidDeepLinkPath(value)) deepLinkPath = value
                } else if (key !in utm) {
                    utm[key] = value.take(MAX_VALUE_LENGTH)
                }
            }
            // Yol tıklama kimliğiyle birlikte gelir; kimliksiz değer Feralin linkinden gelmemiştir.
            return AttributionParams(frClick, utm, if (frClick != null) deepLinkPath else null, googleClickIds = google)
        }

        private fun isValidDeepLinkPath(path: String): Boolean =
            path.length <= MAX_DEEP_LINK_LENGTH &&
                DEEP_LINK_PATTERN.matches(path) &&
                !path.startsWith("//") &&
                !DEEP_LINK_UNSAFE_ESCAPE.containsMatchIn(path) &&
                ".." !in path.substringBefore('?').split('/')

        private fun decode(text: String): String? = try {
            URLDecoder.decode(text, "UTF-8")
        } catch (_: IllegalArgumentException) {
            null
        }
    }
}

/** Temizlenmiş derin bağlantı: yalnız scheme+host+path ile izin listesindeki parametreler kalır. */
internal data class DeepLink(val cleanUrl: String, val params: AttributionParams) {
    companion object {
        private const val MAX_URL_LENGTH = 2048

        /** Yalnız http(s) kabul edilir; App Link tanımı gereği özel şemalar kanıt sayılmaz. */
        fun parse(raw: String?): DeepLink? {
            if (raw.isNullOrBlank()) return null
            val uri = try {
                URI(raw)
            } catch (_: Exception) {
                return null
            }
            val scheme = uri.scheme?.lowercase() ?: return null
            if (scheme != "https" && scheme != "http") return null
            val host = uri.host ?: return null
            val port = if (uri.port != -1) ":${uri.port}" else ""
            val clean = "$scheme://$host$port${uri.rawPath.orEmpty()}"
            if (clean.length > MAX_URL_LENGTH) return null
            return DeepLink(clean, AttributionParams.parseQuery(uri.rawQuery))
        }
    }
}
