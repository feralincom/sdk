package com.feralin.sdk;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;

/** E-posta/telefon özeti (saas-api 0239): özet bu süreçte üretilir, düz değer olaya, kuyruğa ve günlüğe girmez; yalnız reklam izniyle. */
class UserDataTest {
    private static final String TEST_KEY = "pk_live_0123456789abcdef0123456789abcdef";
    private static final String EMOJI = "😀";

    private final List<String> bodies = new ArrayList<>();
    private final List<FeralinClient> clients = new ArrayList<>();

    @AfterEach
    void stop() {
        for (FeralinClient client : clients) {
            client.shutdown(Duration.ofSeconds(1));
        }
    }

    private FeralinClient client(Consent consent) {
        FeralinClient client = FeralinClient.builder(TEST_KEY, "http://collector.test")
                .consent(consent)
                .flushInterval(Duration.ZERO)
                .queueLimit(4)
                .transport((url, body, headers, timeout) -> {
                    bodies.add(new String(body, StandardCharsets.UTF_8));
                    return new Transport.Response(202, "{\"accepted\":1,\"rejected\":0}".getBytes(StandardCharsets.UTF_8), null);
                })
                .build();
        clients.add(client);
        return client;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> flushed(FeralinClient client) {
        assertNull(client.flush().error());
        Map<String, Object> body = (Map<String, Object>) Json.parse(bodies.get(bodies.size() - 1));
        return (List<Map<String, Object>>) body.get("events");
    }

    private static TrackOptions with(UserData data) {
        return TrackOptions.builder().userData(data).build();
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> section(Map<String, Object> vectors, String name) {
        List<Map<String, Object>> rows = (List<Map<String, Object>>) vectors.get(name);
        assertFalse(rows.isEmpty(), name);
        return rows;
    }

    @Test
    @SuppressWarnings("unchecked")
    void sharedVectors() throws IOException {
        Path file = null;
        for (Path dir = Paths.get("").toAbsolutePath(); dir != null && file == null; dir = dir.getParent()) {
            Path candidate = dir.resolve("packages/sdk-web/test/user-data-vectors.json");
            file = Files.exists(candidate) ? candidate : null;
        }
        Assumptions.assumeTrue(file != null, "ortak vektör dosyası yok (paket depo dışında)");
        Map<String, Object> vectors = (Map<String, Object>) Json.parse(new String(Files.readAllBytes(file), StandardCharsets.UTF_8));
        for (Map<String, Object> row : section(vectors, "emails")) {
            String input = (String) row.get("input");
            String em = (String) row.get("em");
            Map<String, Object> expected = null;
            if (em != null) {
                expected = new LinkedHashMap<>();
                expected.put("em", UserData.sha256(em));
                if (row.get("em_google") != null) {
                    expected.put("em_google", UserData.sha256((String) row.get("em_google")));
                }
            }
            assertEquals(em, UserData.normalizeEmail(input), input);
            assertEquals(expected, UserData.ofEmail(input).digest(), input);
        }
        for (Map<String, Object> row : section(vectors, "phones")) {
            String input = (String) row.get("input");
            String ph = (String) row.get("ph");
            Map<String, Object> expected =
                    ph == null ? null : Map.of("ph", UserData.sha256(ph), "ph_digits", UserData.sha256(ph.substring(1)));
            assertEquals(ph, UserData.normalizePhone(input), input);
            assertEquals(expected, UserData.ofPhone(input).digest(), input);
        }
        for (Map<String, Object> row : section(vectors, "digests")) {
            assertEquals(row.get("sha256"), UserData.sha256((String) row.get("text")));
        }
    }

    // Node çıktısıyla karşılaştırılmış sınırlar: U+0085 boşluk değildir, sondaki Σ ς olur, uzunluk UTF-16 birimiyle sayılır.
    @Test
    void javaScriptEdges() {
        Map<String, String> cases = new LinkedHashMap<>();
        cases.put("\u0085a", "\u0085a");
        cases.put("ΟΔΟΣ", "οδος");
        cases.put("Σ", "σ");
        cases.put("ΑΣ.Β", "ασ.β");
        cases.put("ΑΣ.", "ας.");
        cases.put("ΑΣ1", "ας1");
        cases.put("ΑΣ­Β", "ασ­β");
        cases.put("Αʰ́Σ", "αʰ́ς");
        cases.put(EMOJI.repeat(32), EMOJI.repeat(32));
        cases.forEach((input, want) -> assertEquals(want + "@example.com", UserData.normalizeEmail(input + "@example.com")));
        assertEquals("a@σσ.ας", UserData.normalizeEmail("a@ΣΣ.ΑΣ"));
        assertEquals("a@example.com", UserData.normalizeEmail("a@example.com\n"));
        assertNull(UserData.normalizeEmail(EMOJI.repeat(33) + "@example.com"));
        assertNull(UserData.normalizeEmail("a\uD83D@example.com"));
        assertNull(UserData.of(null, null).digest());
        assertNull(UserData.of("x", "0555 111 22 33").digest());
    }

    // Türkçe yerel ayarda küçük harfe çevirme farklı özet üretmemeli.
    @Test
    void localeDoesNotChangeDigest() {
        Locale before = Locale.getDefault();
        try {
            Locale.setDefault(new Locale("tr", "TR"));
            assertEquals("info@example.com", UserData.normalizeEmail("INFO@EXAMPLE.COM"));
            assertEquals("i̇@example.com", UserData.normalizeEmail("İ@example.com"));
        } finally {
            Locale.setDefault(before);
        }
    }

    @Test
    void onlyDigestIsSent() {
        FeralinClient client = client(Consent.analyticsAndAdvertising());
        UserData data = UserData.of("Ayse@Example.com", "+90 555 111 22 33");
        UtpEvent event = client.track("sign_up", Map.of("plan", "pro"), with(data)).orElseThrow();
        client.trackRevenue(Revenue.builder("t1", 4999, "TRY").build(), with(UserData.ofEmail("ayse@example.com")));
        client.scoped(Consent.analyticsAndAdvertising()).track("login", null, with(UserData.ofEmail("ayse@example.com")));
        client.scoped(Consent.analyticsOnly()).track("login", null, with(data));
        List<Map<String, Object>> events = flushed(client);
        String em = UserData.sha256("ayse@example.com");
        assertEquals(
                Map.of("plan", "pro", "fr_user_data",
                        Map.of("em", em, "ph", UserData.sha256("+905551112233"), "ph_digits", UserData.sha256("905551112233"))),
                events.get(0).get("properties"));
        assertEquals(Map.of("em", em), ((Map<?, ?>) events.get(1).get("properties")).get("fr_user_data"));
        assertEquals(Map.of("fr_user_data", Map.of("em", em)), events.get(2).get("properties"));
        assertFalse(events.get(3).containsKey("properties"));
        String dump = (String.join("", bodies) + data + event + client.status()).toLowerCase(Locale.ROOT);
        assertFalse(dump.contains("ayse"), dump);
        assertFalse(dump.contains("555 111"), dump);
        assertFalse(dump.contains("5551112233\""), dump);
    }

    @Test
    void noAdvertisingConsentNoDigest() {
        FeralinClient client = client(Consent.analyticsOnly());
        UserData data = UserData.ofEmail("veli@example.com");
        client.track("sign_up", Map.of("plan", "pro", "fr_user_data", Map.of("em", "duz@example.com")), with(data));
        client.track("login", Map.of("fr_user_data", "duz@example.com"), with(data));
        List<Map<String, Object>> events = flushed(client);
        assertEquals(Map.of("plan", "pro"), events.get(0).get("properties"));
        assertFalse(events.get(1).containsKey("properties"));
        assertFalse(bodies.get(0).contains("example.com"));
    }

    @Test
    void callerValueSystemEventAndLimit() {
        FeralinClient client = client(Consent.analyticsAndAdvertising());
        UserData data = UserData.ofEmail("x@example.com");
        Map<String, Object> full = new LinkedHashMap<>();
        for (int i = 0; i < 100; i++) {
            full.put("k" + i, "v");
        }
        client.track("sign_up", Map.of("fr_user_data", Map.of("em", "duz@example.com")));
        client.track("fr_flag_exposure", Map.of("flag_key", "x"), with(data));
        client.track("full", full, with(data));
        client.track("only_digest", null, with(data));
        List<Map<String, Object>> events = flushed(client);
        assertFalse(events.get(0).containsKey("properties"));
        assertEquals(Map.of("flag_key", "x"), events.get(1).get("properties"));
        assertEquals(full, events.get(2).get("properties"));
        assertEquals(Map.of("fr_user_data", Map.of("em", UserData.sha256("x@example.com"))), events.get(3).get("properties"));
        assertTrue(bodies.size() == 1);
    }
}
