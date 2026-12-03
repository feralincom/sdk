package com.feralin.kmp

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** Ortak vektör dosyası (Web ve Node SDK ile aynı); dosya okuma yalnız JVM'de vardır, sınanan kod commonMain içindedir. */
class UserDataVectorsTest {
    private val vectors: JsonObject = run {
        var dir: File? = File("").absoluteFile
        var found: File? = null
        while (dir != null && found == null) {
            found = File(dir, "packages/sdk-web/test/user-data-vectors.json").takeIf { it.isFile }
            dir = dir.parentFile
        }
        Json.parseToJsonElement(checkNotNull(found) { "ortak vektör dosyası bulunamadı" }.readText()).jsonObject
    }

    private fun rows(name: String) = vectors.getValue(name).jsonArray.map { it.jsonObject }
    private fun JsonObject.text(key: String): String? = getValue(key).jsonPrimitive.contentOrNull

    @Test
    fun digestsMatch() {
        for (row in rows("digests")) assertEquals(row.text("sha256"), Sha256.hex(row.text("text")!!))
    }

    @Test
    fun emailsMatch() {
        for (row in rows("emails")) {
            val input = row.text("input")!!
            val email = row.text("em")
            assertEquals(email, UserDataHash.normalizeEmail(input), input)
            val expected = email?.let { e -> mapOf("em" to Sha256.hex(e)) + (row.text("em_google")?.let { mapOf("em_google" to Sha256.hex(it)) } ?: emptyMap()) }
            assertEquals(expected, UserDataHash.hash(UserData(email = input)), input)
        }
    }

    @Test
    fun phonesMatch() {
        for (row in rows("phones")) {
            val input = row.text("input")!!
            val phone = row.text("ph")
            assertEquals(phone, UserDataHash.normalizePhone(input), input)
            assertEquals(phone?.let { mapOf("ph" to Sha256.hex(it), "ph_digits" to Sha256.hex(it.substring(1))) }, UserDataHash.hash(UserData(phone = input)), input)
        }
    }
}
