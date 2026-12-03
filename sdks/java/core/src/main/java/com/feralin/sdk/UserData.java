package com.feralin.sdk;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reklam ağı eşleşmesi için açık izinli e-posta ve telefon. Değerler bu süreçte normalize edilip SHA-256 ile özetlenir; olaya,
 * kuyruğa, günlüğe ve ağa yalnız özet ({@code fr_user_data}) girer ve yalnız {@link Consent#advertising()} açıkken.
 */
public final class UserData {
    // Web ve Node SDK ile aynı kurallar; ortak vektörler packages/sdk-web/test/user-data-vectors.json (saas-api migrasyonu 0239).
    static final String PROPERTY = "fr_user_data";
    private static final int MAX_EMAIL_LENGTH = 254;
    private static final int MAX_LOCAL_LENGTH = 64;

    // JavaScript \s kümesi; Java'nın \s sınıfı yalnız ASCII boşlukları sayar. Kaçışları Java derleyicisi değil regex çözer.
    private static final String SPACE =
            "\\t\\n\\x0B\\f\\r \\xA0\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}";
    private static final Pattern TRIM = Pattern.compile("\\A[" + SPACE + "]+|[" + SPACE + "]+\\z");
    private static final Pattern EMAIL = Pattern.compile("([^" + SPACE + "@]+)@[^" + SPACE + "@]+\\.([^" + SPACE + "@.]+)");
    private static final Pattern PHONE_NOISE = Pattern.compile("[" + SPACE + "().\\-]");
    private static final Pattern PHONE = Pattern.compile("\\+[1-9][0-9]{7,14}");
    private static final char[] HEX = "0123456789abcdef".toCharArray();

    private final String email;
    private final String phone;

    private UserData(String email, String phone) {
        this.email = email;
        this.phone = phone;
    }

    /**
     * E-posta ve telefon. Geçersiz değer fırlatmaz, yalnız özeti üretilmez.
     *
     * @param email e-posta ya da null
     * @param phone ülke kodlu telefon ({@code +90…}) ya da null; ülke kodsuz numara telefon sayılmaz
     * @return değişmez değer
     */
    public static UserData of(String email, String phone) {
        return new UserData(email, phone);
    }

    /**
     * Yalnız e-posta.
     *
     * @param email e-posta
     * @return değişmez değer
     */
    public static UserData ofEmail(String email) {
        return new UserData(email, null);
    }

    /**
     * Yalnız telefon.
     *
     * @param phone ülke kodlu telefon ({@code +90…})
     * @return değişmez değer
     */
    public static UserData ofPhone(String phone) {
        return new UserData(null, phone);
    }

    /** Düz değer günlüğe ya da hata iletisine yazılmasın. */
    @Override
    public String toString() {
        return "UserData[gizli]";
    }

    /** Özetler (em, em_google, ph, ph_digits); geçerli değer yoksa null. Dönüşte düz değer yoktur, fırlatmaz. */
    Map<String, Object> digest() {
        Map<String, Object> out = new LinkedHashMap<>();
        String normalizedEmail = normalizeEmail(email);
        if (normalizedEmail != null) {
            out.put("em", sha256(normalizedEmail));
            String google = googleEmail(normalizedEmail);
            if (google != null && !google.equals(normalizedEmail)) {
                out.put("em_google", sha256(google));
            }
        }
        String normalizedPhone = normalizePhone(phone);
        if (normalizedPhone != null) {
            out.put("ph", sha256(normalizedPhone));
            out.put("ph_digits", sha256(normalizedPhone.substring(1)));
        }
        return out.isEmpty() ? null : out;
    }

    static String normalizeEmail(String raw) {
        // Eşsiz vekil (surrogate) UTF-8'e çevrilemez; '?' ile değiştirip yanlış özet üretmek yerine geçersiz sayılır.
        if (raw == null || !StandardCharsets.UTF_8.newEncoder().canEncode(raw)) {
            return null;
        }
        // Locale.ROOT: Türkçe yerel ayarda I harfi ı olmasın; İ ve sözcük sonundaki Σ JavaScript ile aynı çevrilir.
        String value = TRIM.matcher(raw).replaceAll("").toLowerCase(Locale.ROOT);
        if (value.length() > MAX_EMAIL_LENGTH) {
            return null;
        }
        Matcher match = EMAIL.matcher(value);
        if (!match.matches() || match.group(1).length() > MAX_LOCAL_LENGTH) {
            return null;
        }
        int topLevel = match.group(2).length();
        return topLevel >= 2 && topLevel <= 24 ? value : null;
    }

    /** gmail.com ve googlemail.com: yerel kısımda nokta ve {@code +} sonrası atılır; boş kalırsa null, öteki alan adında aynen döner. */
    static String googleEmail(String normalized) {
        int at = normalized.lastIndexOf('@');
        String domain = normalized.substring(at + 1);
        if (!domain.equals("gmail.com") && !domain.equals("googlemail.com")) {
            return normalized;
        }
        String local = normalized.substring(0, at);
        int plus = local.indexOf('+');
        local = (plus < 0 ? local : local.substring(0, plus)).replace(".", "");
        return local.isEmpty() ? null : local + "@" + domain;
    }

    static String normalizePhone(String raw) {
        if (raw == null) {
            return null;
        }
        String stripped = PHONE_NOISE.matcher(raw).replaceAll("");
        return PHONE.matcher(stripped).matches() ? stripped : null;
    }

    static String sha256(String value) {
        byte[] hash;
        try {
            hash = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException exc) {
            // SHA-256 her Java platformunda zorunludur.
            throw new IllegalStateException(exc);
        }
        StringBuilder out = new StringBuilder(hash.length * 2);
        for (byte b : hash) {
            out.append(HEX[(b >> 4) & 0xF]).append(HEX[b & 0xF]);
        }
        return out.toString();
    }
}
