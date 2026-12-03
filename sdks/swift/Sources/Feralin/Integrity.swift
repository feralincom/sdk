import Foundation
#if canImport(MarketplaceKit)
import MarketplaceKit
#endif

/// SDK imza anahtarı (panel: Atıf > Dolandırıcılık kuralları). `id` panelde görünen kimliktir (`sgn_…`), `secret` üretildiği anda bir kez
/// gösterilen değerdir (`fsk_…`). Verilirse ilk açılış ve link açılışı olayları imzalanır; sunucu imzasız ya da bozuk imzalı kurulumu
/// projenin kuralına göre işaretler ya da reddeder. Anahtar uygulamaya gömülüdür: sürüm başına ayrı anahtar üretip eskisini iptal edebilirsiniz.
public struct SigningKey: Sendable, Equatable, CustomStringConvertible {
    public let id: String
    public let secret: String

    public init(id: String, secret: String) {
        self.id = id
        self.secret = secret
    }

    /// Anahtar değeri loglara ve hata dökümlerine düşmesin.
    public var description: String { "SigningKey(id: \(id))" }

    var isValid: Bool {
        let allowed = "abcdefghijklmnopqrstuvwxyz0123456789"
        guard id.hasPrefix("sgn_") else { return false }
        let tail = id.dropFirst(4)
        return (12...40).contains(tail.count) && tail.allSatisfy({ allowed.contains($0) }) && (16...200).contains(secret.utf8.count)
    }
}

/// Atıf olayı imzası. Biçim: `v1.<anahtar kimliği>.<unix saniye>.<hex hmac-sha256>`; imzalanan dizgi
/// `v1\n<saniye>\n<event_id>\n<event_name>\n<anonymous_id>`. İmza olayın kimliğine bağlıdır: başka olaya taşınamaz.
enum EventSigner {
    static let property = "fr_sig"
    static let signedEvents: Set<String> = ["app_first_open", "deep_link_opened"]

    static func sign(key: SigningKey, atSeconds: Int64, eventID: String, eventName: String, anonymousID: String) -> String {
        let payload = "v1\n\(atSeconds)\n\(eventID)\n\(eventName)\n\(anonymousID)"
        let mac = SHA256.hmac(key: Array(key.secret.utf8), message: Array(payload.utf8))
        return "v1.\(key.id).\(atSeconds).\(SHA256.hex(mac))"
    }
}

/// SHA-256 ve HMAC (FIPS 180-4, RFC 2104). SDK bağımlılıksızdır ve Linux'ta da derlenir; bu yüzden CryptoKit yerine saf Swift uygulamasıdır.
/// Yalnız kısa imza dizgileri için kullanılır.
enum SHA256 {
    private static let k: [UInt32] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ]

    private static func rotr(_ x: UInt32, _ n: UInt32) -> UInt32 { (x >> n) | (x << (32 - n)) }

    static func digest(_ message: [UInt8]) -> [UInt8] {
        var h: [UInt32] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
        var data = message
        let bitLength = UInt64(message.count) * 8
        data.append(0x80)
        while data.count % 64 != 56 { data.append(0) }
        for shift in stride(from: 56, through: 0, by: -8) { data.append(UInt8((bitLength >> UInt64(shift)) & 0xff)) }

        var w = [UInt32](repeating: 0, count: 64)
        for chunk in stride(from: 0, to: data.count, by: 64) {
            for i in 0..<16 {
                let j = chunk + i * 4
                w[i] = UInt32(data[j]) << 24 | UInt32(data[j + 1]) << 16 | UInt32(data[j + 2]) << 8 | UInt32(data[j + 3])
            }
            for i in 16..<64 {
                let s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3)
                let s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10)
                w[i] = w[i - 16] &+ s0 &+ w[i - 7] &+ s1
            }
            var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7]
            for i in 0..<64 {
                let s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
                let ch = (e & f) ^ (~e & g)
                let t1 = hh &+ s1 &+ ch &+ k[i] &+ w[i]
                let s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
                let maj = (a & b) ^ (a & c) ^ (b & c)
                let t2 = s0 &+ maj
                hh = g; g = f; f = e; e = d &+ t1; d = c; c = b; b = a; a = t1 &+ t2
            }
            h[0] = h[0] &+ a; h[1] = h[1] &+ b; h[2] = h[2] &+ c; h[3] = h[3] &+ d
            h[4] = h[4] &+ e; h[5] = h[5] &+ f; h[6] = h[6] &+ g; h[7] = h[7] &+ hh
        }
        var out: [UInt8] = []
        out.reserveCapacity(32)
        for word in h {
            out.append(UInt8((word >> 24) & 0xff)); out.append(UInt8((word >> 16) & 0xff)); out.append(UInt8((word >> 8) & 0xff)); out.append(UInt8(word & 0xff))
        }
        return out
    }

    static func hmac(key: [UInt8], message: [UInt8]) -> [UInt8] {
        var block = key.count > 64 ? digest(key) : key
        block += [UInt8](repeating: 0, count: 64 - block.count)
        let inner = digest(block.map { $0 ^ 0x36 } + message)
        return digest(block.map { $0 ^ 0x5c } + inner)
    }

    static func hex(_ bytes: [UInt8]) -> String {
        let digits = Array("0123456789abcdef")
        var out = ""
        out.reserveCapacity(bytes.count * 2)
        for byte in bytes {
            out.append(digits[Int(byte >> 4)])
            out.append(digits[Int(byte & 0x0f)])
        }
        return out
    }
}

/// Uygulamanın nereden kurulduğu (`install_store`). Kapalı listedir; alternatif pazar yerinin kimliği gönderilmez.
/// Kişisel veri değildir ve reklam ölçümü izninden bağımsızdır.
public enum FeralinInstallSource {
    public static let appStore = "app_store"
    public static let testFlight = "testflight"
    /// AB'deki alternatif uygulama pazar yeri (hangisi olduğu gönderilmez).
    public static let alternativeMarketplace = "alt_marketplace"
    /// Geliştiricinin web sitesinden dağıtım (AB).
    public static let webDistribution = "web_distribution"
    /// Kurumsal ya da eğitim dağıtımı.
    public static let enterprise = "enterprise"
    public static let simulator = "simulator"

    static let values: Set<String> = [appStore, testFlight, alternativeMarketplace, webDistribution, enterprise, simulator]

    /// Simülatörde derlenmiş uygulama için true; derleme zamanında bilinir, cihazdan veri okunmaz.
    public static var isSimulator: Bool {
        #if targetEnvironment(simulator)
        return true
        #else
        return false
        #endif
    }

    /// Cihazın jailbreak'li görünüp görünmediği: bilinen jailbreak dosyalarının varlığına bakar (yalnız iOS, simülatör hariç). Tek bir
    /// evet/hayır değeridir; dosya listesi gönderilmez. Sezgiseldir: kendini gizleyen jailbreak'i görmez. Öteki platformlarda false.
    public static var isJailbroken: Bool {
        #if os(iOS) && !targetEnvironment(simulator)
        return looksJailbroken { FileManager.default.fileExists(atPath: $0) }
        #else
        return false
        #endif
    }

    static let jailbreakPaths = [
        "/Applications/Cydia.app", "/Applications/Sileo.app", "/Applications/Zebra.app", "/Library/MobileSubstrate/MobileSubstrate.dylib",
        "/private/var/lib/apt", "/private/var/lib/cydia", "/var/jb", "/usr/sbin/sshd", "/etc/apt", "/usr/bin/ssh",
    ]

    static func looksJailbroken(exists: (String) -> Bool) -> Bool {
        jailbreakPaths.contains(where: exists)
    }

    /// İşletim sistemi sürümü (`17.4.1` biçiminde); yalnız Apple platformlarında döner. İlk açılışa `os_version` olarak eklenir:
    /// reklam ağına uygulama olayı gönderiminde gerekir, cihaz kimliği değildir.
    public static var osVersion: String? {
        #if canImport(Darwin)
        return formatOSVersion(ProcessInfo.processInfo.operatingSystemVersion)
        #else
        return nil
        #endif
    }

    /// İşletim sistemi adı (`ios`, `macos`, `tvos`, `watchos`, `visionos`); derleme hedefinden bilinir, cihazdan veri okunmaz. iPadOS'ta
    /// çalışan uygulama iOS uygulamasıdır (`ios`); Mac Catalyst uygulaması macOS'ta çalışır (`macos`). Apple dışı platformda (Linux'ta
    /// derleme ve test) nil döner. İlk açılışa `os_name` olarak eklenir: sarmalayıcı SDK'larda (`platform` alanı sarmalayıcının adını
    /// taşır) sunucu, reklam ağına gidecek uygulama olayının işletim sistemini buradan okur. Cihaz kimliği değildir.
    public static var osName: String? {
        #if targetEnvironment(macCatalyst)
        return "macos"
        #elseif os(iOS)
        return "ios"
        #elseif os(visionOS)
        return "visionos"
        #elseif os(tvOS)
        return "tvos"
        #elseif os(watchOS)
        return "watchos"
        #elseif os(macOS)
        return "macos"
        #else
        return nil
        #endif
    }

    /// Reklam kimliğini küçük harfli UUID biçimine getirir; UUID değilse ya da tamamı sıfırsa (izleme izni yokken Apple'ın verdiği değer) nil.
    public static func normalizedAdvertisingID(_ value: String?) -> String? {
        guard let value, let uuid = UUID(uuidString: value.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        let text = uuid.uuidString.lowercased()
        return text == "00000000-0000-0000-0000-000000000000" ? nil : text
    }

    static func formatOSVersion(_ version: OperatingSystemVersion) -> String {
        version.patchVersion > 0 ? "\(version.majorVersion).\(version.minorVersion).\(version.patchVersion)" : "\(version.majorVersion).\(version.minorVersion)"
    }

    /// Kurulum kaynağı. Apple bu bilgiyi yalnız iOS / iPadOS 17.4 ve sonrasında verir (`AppDistributor.current`); daha eski sürümde ve
    /// öteki Apple platformlarında nil döner ve olaya alan eklenmez: tahmin yürütülmez.
    public static func current() async -> String? {
        if isSimulator { return simulator }
        #if canImport(MarketplaceKit) && os(iOS)
        if #available(iOS 17.4, *) {
            guard let distributor = try? await AppDistributor.current else { return nil }
            switch distributor {
            case .appStore: return appStore
            case .testFlight: return testFlight
            case .marketplace: return alternativeMarketplace
            case .web: return webDistribution
            case .other: return enterprise
            @unknown default: return nil
            }
        }
        #endif
        return nil
    }
}
