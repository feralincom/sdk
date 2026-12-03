package com.feralin.flutter

import android.content.Context

/**
 * İsteğe bağlı Google reklam kimliği (GAID); kurallar sdks/android `AdvertisingIdSource` ile aynıdır. Eklenti Google Play Services
 * kütüphanesine bağımlı değildir: `com.google.android.gms:play-services-ads-identifier` uygulamada varsa yansımayla çağrılır. AD_ID iznini
 * uygulama ekler. Kullanıcı reklam kişiselleştirmeyi kapattıysa kimlik verilmez. Dart yalnız `collectAdvertisingId` ve reklam izni açıkken çağırır.
 */
internal object AdvertisingId {
    private const val CLIENT = "com.google.android.gms.ads.identifier.AdvertisingIdClient"
    private const val ZERO = "00000000-0000-0000-0000-000000000000"
    private val PATTERN = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

    /** Google'ın çağrısı engelleyicidir: ana iş parçacığında çağrılmaz. */
    fun read(context: Context): String? = try {
        val info = Class.forName(CLIENT).getMethod("getAdvertisingIdInfo", Context::class.java).invoke(null, context)
        val limited = info?.javaClass?.getMethod("isLimitAdTrackingEnabled")?.invoke(info) as? Boolean
        normalize(info?.javaClass?.getMethod("getId")?.invoke(info) as? String, limited)
    } catch (_: Throwable) {
        // Kütüphane yok, Play Services yok ya da izin eksik: kimlik okunmaz.
        null
    }

    /** Kişiselleştirme kapalıysa, kimlik boşsa, sıfırlanmışsa ya da UUID biçiminde değilse `null`. */
    fun normalize(id: String?, limitAdTracking: Boolean?): String? {
        if (limitAdTracking != false || id == null) return null
        val value = id.trim().lowercase()
        return if (PATTERN.matches(value) && value != ZERO) value else null
    }
}
