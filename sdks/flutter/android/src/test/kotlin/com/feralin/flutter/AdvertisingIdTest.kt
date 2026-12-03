package com.feralin.flutter

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AdvertisingIdTest {
    private val id = "38400000-8CF0-11BD-B23E-10B96E40000D"

    @Test
    fun gecerliKimlikKucukHarfeCevrilir() {
        assertEquals(id.lowercase(), AdvertisingId.normalize(" $id ", false))
    }

    @Test
    fun kapaliSifirVeBicimsizKimlikGitmez() {
        assertNull(AdvertisingId.normalize(id, true))
        assertNull(AdvertisingId.normalize(id, null))
        assertNull(AdvertisingId.normalize(null, false))
        assertNull(AdvertisingId.normalize("00000000-0000-0000-0000-000000000000", false))
        assertNull(AdvertisingId.normalize("cihaz-kimligi", false))
    }
}
