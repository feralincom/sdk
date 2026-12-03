import Foundation
#if canImport(CryptoKit)
import CryptoKit
#endif

/// Reklam ağı eşleşmesi için düz e-posta/telefon (`FeralinClient.identify(_:userData:)`). Değer cihazda normalize edilip SHA-256 ile
/// özetlenir ve atılır: kuyruğa, diske, loga ve ağa yazılmaz. Telefon ülke koduyla (`+90…`) verilmelidir.
public struct UserData: Sendable, CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    let email: String?
    let phone: String?

    public init(email: String? = nil, phone: String? = nil) {
        self.email = email
        self.phone = phone
    }

    /// Düz değer loglara ve hata dökümlerine düşmesin.
    public var description: String { "UserData" }
    public var debugDescription: String { "UserData" }
    public var customMirror: Mirror { Mirror(self, children: []) }
}

/// Açık izinli e-posta/telefon özeti (saas-api migrasyonu 0239). Web SDK (`packages/sdk-web/src/userdata.ts`) ve Node SDK ile aynı normalize
/// kuralı ve aynı SHA-256 özeti; ortak vektörler `packages/sdk-web/test/user-data-vectors.json`.
///
/// - `em`: kırpılmış küçük harfli e-posta; `em_google`: gmail.com / googlemail.com'da `@` öncesi nokta ve `+` sonrası atılmış biçim
///   (öteki alan adlarında yoktur); `ph`: E.164 (`+` ile); `ph_digits`: `+` atılmış E.164.
enum UserDataHash {
    /// Olay özelliği: toplayıcı onu olay deposuna yazmaz, yalnız reklam ağına giden teslim gövdesine geçirir.
    static let property = "fr_user_data"
    private static let maxEmailLength = 254
    private static let at = UInt16(UInt8(ascii: "@"))
    private static let dot = UInt16(UInt8(ascii: "."))
    private static let plus = UInt16(UInt8(ascii: "+"))

    /// Geçerli değer yoksa nil. Dönüşte düz değer yoktur.
    static func hash(_ input: UserData) -> [String: String]? {
        var out: [String: String] = [:]
        if let email = normalizeEmail(input.email) {
            out["em"] = sha256(email)
            if let google = googleEmail(email), google != email { out["em_google"] = sha256(google) }
        }
        if let phone = normalizePhone(input.phone) {
            out["ph"] = sha256(phone)
            out["ph_digits"] = sha256(String(phone.dropFirst()))
        }
        return out.isEmpty ? nil : out
    }

    /// Biçim: tek `@`, boşluk yok, yerel kısım 1-64, alan adında nokta ve son parça 2-24 karakter (Web `EMAIL_SHAPE`). Uzunluklar Web ile
    /// aynı birimle (UTF-16) sayılır.
    static func normalizeEmail(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let units = Array(raw.utf16)
        guard let start = units.firstIndex(where: { !isSpace($0) }), let end = units.lastIndex(where: { !isSpace($0) }) else { return nil }
        let text = String(decoding: units[start...end], as: UTF16.self).lowercased()
        let value = Array(text.utf16)
        guard value.count <= maxEmailLength, !value.contains(where: isSpace) else { return nil }
        guard let atIndex = value.firstIndex(of: at), (1...64).contains(atIndex), value.lastIndex(of: at) == atIndex else { return nil }
        let domain = Array(value[(atIndex + 1)...])
        guard let dotIndex = domain.lastIndex(of: dot), dotIndex >= 1, (2...24).contains(domain.count - dotIndex - 1) else { return nil }
        return text
    }

    /// Google biçimi; yerel kısım boş kalırsa nil.
    static func googleEmail(_ email: String) -> String? {
        let units = Array(email.utf16)
        guard let atIndex = units.lastIndex(of: at) else { return email }
        let domain = String(decoding: units[(atIndex + 1)...], as: UTF16.self)
        guard domain == "gmail.com" || domain == "googlemail.com" else { return email }
        let local = units[..<atIndex].prefix(while: { $0 != plus }).filter { $0 != dot }
        return local.isEmpty ? nil : String(decoding: local, as: UTF16.self) + "@" + domain
    }

    /// Ülke kodsuz numara telefon sayılmaz (ülke uydurulmaz).
    static func normalizePhone(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let separators = Set("().-".utf16)
        let units = raw.utf16.filter { !isSpace($0) && !separators.contains($0) }
        guard (9...16).contains(units.count), units[0] == plus, (0x31...0x39).contains(units[1]) else { return nil }
        guard units.dropFirst(2).allSatisfy({ (0x30...0x39).contains($0) }) else { return nil }
        return String(decoding: units, as: UTF16.self)
    }

    /// JavaScript boşluk kümesi: platformların boşluk tanımı farklıdır, özet Web ile aynı kalmalıdır.
    private static func isSpace(_ unit: UInt16) -> Bool {
        switch unit {
        case 0x09...0x0D, 0x20, 0xA0, 0x1680, 0x2000...0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF: return true
        default: return false
        }
    }

    /// Apple platformlarında CryptoKit, Linux'ta SDK'nın kendi SHA-256 uygulaması (`Integrity.swift`).
    static func sha256(_ text: String) -> String {
        #if canImport(CryptoKit)
        return SHA256.hex(Array(CryptoKit.SHA256.hash(data: Data(text.utf8))))
        #else
        return SHA256.hex(SHA256.digest(Array(text.utf8)))
        #endif
    }

    private static let encoded = "\"fr_user_data\":\\{(?:\"(?:em|em_google|ph|ph_digits)\":\"[0-9a-f]{64}\",?)+\\}"

    /// Kuyruktaki olay gövdesinden özeti siler; olayın geri kalanı bayt bayt aynı kalır. Özet yoksa nil döner.
    static func removing(from raw: Data) -> Data? {
        let text = String(decoding: raw, as: UTF8.self)
        guard text.contains("\"fr_user_data\":") else { return nil }
        var clean = text.replacingOccurrences(of: encoded + ",", with: "", options: .regularExpression)
        clean = clean.replacingOccurrences(of: ",?" + encoded, with: "", options: .regularExpression)
        return clean == text ? nil : Data(clean.utf8)
    }
}
