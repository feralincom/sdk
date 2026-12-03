//! Açık izinli e-posta/telefon özeti (reklam ağı sunucu dönüşümü, saas-api migrasyonu 0239). Kurallar Web, Node ve Go SDK ile aynıdır
//! (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`).

use std::fmt;

use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

/// Açık izinli e-posta/telefon özetinin olay özelliği.
pub const USER_DATA_PROPERTY: &str = "fr_user_data";

const MAX_EMAIL_LENGTH: usize = 254;

/// Reklam ağı eşleşmesi için düz e-posta/telefon. Değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya, kuyruğa, günlüğe ve
/// ağa düz değer girmez. Telefon ülke koduyla (`+90…`) verilir. `Debug` çıktısı değerleri göstermez.
#[derive(Clone, Default, PartialEq, Eq)]
pub struct UserData {
    email: Option<String>,
    phone: Option<String>,
}

impl UserData {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn email(mut self, value: impl Into<String>) -> Self {
        self.email = Some(value.into());
        self
    }

    pub fn phone(mut self, value: impl Into<String>) -> Self {
        self.phone = Some(value.into());
        self
    }

    /// `{ email, phone }` nesnesinden okur (Tauri eklentisi); dizge olmayan alan yok sayılır, olay düşmez.
    pub fn from_json(value: &Value) -> Self {
        let text = |key: &str| value.get(key).and_then(Value::as_str).map(str::to_string);
        Self { email: text("email"), phone: text("phone") }
    }
}

// Düz değer `{:?}` ile günlüğe düşmesin diye türetilmez, elle yazılır.
impl fmt::Debug for UserData {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("UserData")
    }
}

/// Normalize eder ve özetler; geçerli değer yoksa `None`. Dönüşte düz değer yoktur: `em` kırpılmış küçük harfli e-posta, `em_google`
/// gmail.com ve googlemail.com'da nokta ve `+` sonrası atılmış biçim, `ph` E.164, `ph_digits` `+` atılmış E.164.
pub fn hash_user_data(data: &UserData) -> Option<Map<String, Value>> {
    let mut out = Map::new();
    if let Some(email) = data.email.as_deref().and_then(normalize_email) {
        out.insert("em".to_string(), Value::from(sha256_hex(&email)));
        if let Some(google) = google_email(&email).filter(|google| *google != email) {
            out.insert("em_google".to_string(), Value::from(sha256_hex(&google)));
        }
    }
    if let Some(phone) = data.phone.as_deref().and_then(normalize_phone) {
        out.insert("ph".to_string(), Value::from(sha256_hex(&phone)));
        out.insert("ph_digits".to_string(), Value::from(sha256_hex(&phone[1..])));
    }
    (!out.is_empty()).then_some(out)
}

/// Kırpılmış küçük harfli e-posta; biçime uymayan değerde `None`.
pub fn normalize_email(raw: &str) -> Option<String> {
    // `str::to_lowercase` JavaScript `toLowerCase` ile aynıdır: İ, i ve birleşen noktaya açılır; sözcük sonundaki Σ, ς olur.
    let value = raw.trim_matches(is_javascript_space).to_lowercase();
    if utf16_length(&value) > MAX_EMAIL_LENGTH || value.contains(is_javascript_space) {
        return None;
    }
    let (local, domain) = value.split_once('@')?;
    if local.is_empty() || utf16_length(local) > 64 || domain.contains('@') {
        return None;
    }
    let (host, tail) = domain.rsplit_once('.')?;
    let valid = !host.is_empty() && (2..=24).contains(&utf16_length(tail));
    valid.then_some(value)
}

/// Google biçimi; yerel kısım boş kalırsa `None`, öteki alan adlarında değer aynen döner.
pub fn google_email(email: &str) -> Option<String> {
    let Some((local, domain)) = email.rsplit_once('@').filter(|(_, domain)| matches!(*domain, "gmail.com" | "googlemail.com")) else {
        return Some(email.to_string());
    };
    let local = local.split('+').next().unwrap_or("").replace('.', "");
    (!local.is_empty()).then(|| format!("{local}@{domain}"))
}

/// E.164 telefon; ülke kodsuz değer telefon sayılmaz.
pub fn normalize_phone(raw: &str) -> Option<String> {
    let stripped: String = raw.chars().filter(|c| !is_javascript_space(*c) && !matches!(c, '(' | ')' | '.' | '-')).collect();
    let digits = stripped.strip_prefix('+')?.as_bytes();
    let valid = (8..=15).contains(&digits.len()) && digits[0] != b'0' && digits.iter().all(u8::is_ascii_digit);
    valid.then_some(stripped)
}

fn sha256_hex(value: &str) -> String {
    Sha256::digest(value.as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// JavaScript `\s` kümesi; `char::is_whitespace` U+0085'i fazladan sayar, U+FEFF'i saymaz.
fn is_javascript_space(c: char) -> bool {
    matches!(c, '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}')
        || matches!(c, '\u{205f}' | '\u{3000}' | '\u{feff}')
}

fn utf16_length(value: &str) -> usize {
    value.encode_utf16().count()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn shared_vectors() {
        // Yayımlanan crate depo dışında derlenir; vektör dosyası yoksa sınanacak bir şey yoktur.
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../packages/sdk-web/test/user-data-vectors.json");
        let Ok(raw) = std::fs::read_to_string(path) else { return };
        let vectors: Value = serde_json::from_str(&raw).unwrap();
        let list = |key: &str| {
            let items = vectors[key].as_array().unwrap().clone();
            assert!(!items.is_empty(), "{key} boş");
            items
        };
        for v in list("emails") {
            let input = v["input"].as_str().unwrap();
            let mut want = Map::new();
            if let Some(em) = v["em"].as_str() {
                want.insert("em".to_string(), Value::from(sha256_hex(em)));
            }
            if let Some(google) = v["em_google"].as_str() {
                want.insert("em_google".to_string(), Value::from(sha256_hex(google)));
            }
            assert_eq!(normalize_email(input).as_deref(), v["em"].as_str(), "{input:?}");
            assert_eq!(hash_user_data(&UserData::new().email(input)), (!want.is_empty()).then_some(want), "{input:?}");
        }
        for v in list("phones") {
            let input = v["input"].as_str().unwrap();
            let mut want = Map::new();
            if let Some(ph) = v["ph"].as_str() {
                want.insert("ph".to_string(), Value::from(sha256_hex(ph)));
                want.insert("ph_digits".to_string(), Value::from(sha256_hex(&ph[1..])));
            }
            assert_eq!(normalize_phone(input).as_deref(), v["ph"].as_str(), "{input:?}");
            assert_eq!(hash_user_data(&UserData::new().phone(input)), (!want.is_empty()).then_some(want), "{input:?}");
        }
        for v in list("digests") {
            assert_eq!(sha256_hex(v["text"].as_str().unwrap()), v["sha256"].as_str().unwrap());
        }
    }

    // Vektör dosyası olmadan da koşan sabit özetler (yayımlanan crate).
    #[test]
    fn fixed_digests() {
        let hashed = hash_user_data(&UserData::new().email(" Jane.Doe+Haber@GMail.com ").phone("+90 (555) 111-22.33")).unwrap();
        assert_eq!(hashed["em_google"], "d6117306485ed0e50afab3ac871e98f81699151f30281527d63ff5f233656c69");
        assert_eq!(hashed["ph"], "4ffa56f176c1c6f35e8c9ffdcdb59257fd98dd60efd5fae92c427915c45a47af");
        assert_eq!(hashed.keys().collect::<Vec<_>>(), ["em", "em_google", "ph", "ph_digits"]);
    }

    // Node çıktısıyla karşılaştırılmış sınırlar: U+0085 boşluk değildir, sondaki Σ ς olur, uzunluk UTF-16 birimiyle sayılır.
    #[test]
    fn javascript_edges() {
        let emoji = format!("{}@example.com", "😀".repeat(32));
        for (input, want) in [
            ("\u{85}a@example.com", "\u{85}a@example.com"),
            ("a@example.com\n", "a@example.com"),
            ("ΟΔΟΣ@example.com", "οδος@example.com"),
            ("Σ@example.com", "σ@example.com"),
            ("ΑΣ.Β@example.com", "ασ.β@example.com"),
            ("ΑΣ.@example.com", "ας.@example.com"),
            ("ΑΣ1@example.com", "ας1@example.com"),
            ("ΑΣ\u{ad}Β@example.com", "ασ\u{ad}β@example.com"),
            ("Αʰ\u{301}Σ@example.com", "αʰ\u{301}ς@example.com"),
            ("a@ΣΣ.ΑΣ", "a@σσ.ας"),
            (emoji.as_str(), emoji.as_str()),
        ] {
            assert_eq!(normalize_email(input).as_deref(), Some(want), "{input:?}");
        }
        for input in
            [format!("{}@example.com", "😀".repeat(33)), "@example.com".to_string(), "a@.com".to_string(), "a@example.".to_string()]
        {
            assert_eq!(normalize_email(&input), None, "{input:?}");
        }
    }

    #[test]
    fn from_json_ignores_non_text_fields() {
        let full = UserData::from_json(&json!({ "email": "a@example.com", "phone": "+905551112233", "diger": 1 }));
        assert_eq!(full, UserData::new().email("a@example.com").phone("+905551112233"));
        for value in [json!(null), json!("a@example.com"), json!([1]), json!({ "email": 1, "phone": null })] {
            assert_eq!(UserData::from_json(&value), UserData::new(), "{value}");
        }
    }

    #[test]
    fn debug_hides_plain_values() {
        let data = UserData::new().email("ayse@example.com").phone("+905551112233");
        let event = crate::event::Event::new("sign_up").user_data(data.clone());
        let revenue = crate::revenue::Revenue::new("t1", 1, "TRY").user_data(data.clone());
        let dump = format!("{data:?} {data:#?} {event:?} {revenue:?}");
        assert!(!dump.contains("ayse") && !dump.contains("555"), "{dump}");
    }
}
