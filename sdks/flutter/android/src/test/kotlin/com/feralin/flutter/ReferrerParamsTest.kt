package com.feralin.flutter

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ReferrerParamsTest {
    @Test
    fun yalnizIzinListesiGecer() {
        val params = ReferrerParams.parse("fr_click=c1&utm_source=ads&gclid=x&email=a%40b.c&utm_foo=y")
        assertEquals(mapOf("fr_click" to "c1", "utm_source" to "ads"), params)
    }

    @Test
    fun cifteKodlamaVeBozukGirdi() {
        assertEquals(mapOf("fr_click" to "c1"), ReferrerParams.parse("fr_click%3Dc1"))
        assertTrue(ReferrerParams.parse(null).isEmpty())
        assertTrue(ReferrerParams.parse("").isEmpty())
        assertTrue(ReferrerParams.parse("fr_click=%ZZ&=x&utm_source=").isEmpty())
    }

    @Test
    fun ertelenmisYolDartaGecer() {
        // Yerel süzgeç atarsa Flutter'da teslim hiç çalışmaz: değer doğrulaması Dart'tadır.
        assertEquals(mapOf("fr_click" to "c1", "fr_dl" to "/urun/42"), ReferrerParams.parse("fr_click=c1&fr_dl=%2Furun%2F42"))
    }

    @Test
    fun googleTiklamaKimlikleriYalnizPlayOkumasindaGecer() {
        val raw = "gclid=Cj0K_abc-1&utm_source=google&gbraid=x&gbraid=0AAAA_gb&wbraid=" + "w".repeat(513) + "&gclid=ikinci_1"
        assertEquals(mapOf("utm_source" to "google"), ReferrerParams.parse(raw))
        assertEquals(mapOf("gclid" to "Cj0K_abc-1", "utm_source" to "google"), ReferrerParams.parse(raw, googleClickIds = true))
    }

    @Test
    fun installReferrerZamanlariYalnizGoogleKimligiyleEklenir() {
        val google = ReferrerParams.parse("gclid=Cj0K_abc-1", googleClickIds = true)
        assertEquals(
            mapOf("gclid" to "Cj0K_abc-1", "referrer_click_ts" to "1762160000", "install_begin_ts" to "1762160100"),
            ReferrerParams.withReferrerTimestamps(google, 1_762_160_000L, 1_762_160_100L),
        )
        // Bilinmeyen zaman (0) yazılmaz; Google kimliği yoksa hiçbir zaman eklenmez.
        assertEquals(mapOf("gclid" to "Cj0K_abc-1"), ReferrerParams.withReferrerTimestamps(google, 0L, -1L))
        val plain = ReferrerParams.parse("fr_click=c1")
        assertEquals(plain, ReferrerParams.withReferrerTimestamps(plain, 1_762_160_000L, 1_762_160_100L))
    }

    @Test
    fun ilkDegerGecerli() {
        assertEquals(mapOf("utm_source" to "a"), ReferrerParams.parse("utm_source=a&utm_source=b"))
    }
}
