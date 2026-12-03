import Foundation
#if canImport(Feralin)
import Feralin
#endif
#if canImport(UIKit) && os(iOS)
import UIKit
#endif

/// React Native iOS köprüsünün React'ten bağımsız çekirdeği. Davranışın tamamı Feralin Swift SDK'sındadır (`FeralinClient`, sdks/swift);
/// burada yalnız JS haritası ↔ Swift dönüşümü, Android çekirdeğinin kendiliğinden yaptığı işlerin (ilk açılış, bağlantı açılışını bir kez
/// sayma, ertelenmiş bağlantıyı bir kez teslim etme) karşılığı ve yaşam döngüsü bildirimleri vardır. React başlıkları gerekmediği için
/// Linux'ta derlenir ve sınanır (`scripts/check-ios-bridge.sh`). Hiçbir yöntem hata fırlatmaz; dönüş değerleri JSON'a uygundur.
final class FeralinReactBridge: @unchecked Sendable {
    static let shared = FeralinReactBridge()

    /// Kurulum başına tek ilk açılış ve tek ertelenmiş bağlantı teslimi (Android çekirdeğiyle aynı sözleşme). Analitik izni geri
    /// çekilince silinir.
    static let firstOpenKey = "feralin.reactnative.first_open_sent"
    static let deferredKey = "feralin.reactnative.deferred_delivered"
    /// Reklam ölçümü izninin verildiği an (epoch saniyesi; kimlik değildir). Android çekirdeği gibi bir kez yazılır, izin reddedilince silinir.
    static let consentAtKey = "feralin.reactnative.ad_consent_at"
    /// Otomatik yakalanan açılışla `handleShortLink` çağrısı aynı adres için bu süre içinde gelirse açılış bir kez sayılır.
    static let linkDedupeWindow: TimeInterval = 10

    typealias ClientFactory = @Sendable (FeralinClient.Configuration) throws -> FeralinClient
    typealias LinkResolver = @Sendable (URL) async -> URL

    private let lock = NSLock()
    private var client: FeralinClient?
    private var linkHosts: [String] = FeralinLinks.defaultLinkHosts
    private var autoCaptureLinks = true
    private var autoTrackFirstOpen = true
    /// Uygulamanın son izin kararı (`confirmAdvertisingConsent` aynı kararı yeni zamanla uygular).
    private var lastConsent: Consent?
    private var debug = false
    private var lastLink: (url: String, result: [String: Any], at: Date)?
    private var observers: [NSObjectProtocol] = []
    private let defaults: UserDefaults
    private let makeClient: ClientFactory
    private let resolveLink: LinkResolver
    private let trackingStatus: @Sendable () -> TrackingAuthorizationStatus
    private let now: @Sendable () -> Date

    /// Parametreler yalnız testler içindir; varsayılanlar gerçek istemciyi ve Apple çerçevelerini kullanır.
    init(
        defaults: UserDefaults = .standard,
        makeClient: @escaping ClientFactory = { try FeralinClient(configuration: $0) },
        resolveLink: @escaping LinkResolver = { await FeralinClient.resolveTrackedLink($0) },
        trackingStatus: @escaping @Sendable () -> TrackingAuthorizationStatus = { FeralinApple.trackingAuthorizationStatus() },
        now: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.defaults = defaults
        self.makeClient = makeClient
        self.resolveLink = resolveLink
        self.trackingStatus = trackingStatus
        self.now = now
    }

    deinit {
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
    }

    private var current: FeralinClient? {
        lock.lock()
        defer { lock.unlock() }
        return client
    }

    private var tail: Task<Void, Never>?

    /// Modül çağrılarını JS'in verdiği sırayla çalıştırır: ayrı `Task`lar sırasız koşardı ve izin kararından hemen sonra verilen kimlik
    /// (ya da kimlikten hemen sonraki olay) öncekini geçebilirdi.
    func enqueue(_ work: @escaping @Sendable () async -> Void) {
        lock.lock()
        defer { lock.unlock() }
        let previous = tail
        tail = Task {
            await previous?.value
            await work()
        }
    }

    /// `autoCaptureDeepLinks` (varsayılan açık): yerel modül açılış adreslerini kendisi işler.
    var capturesLinks: Bool {
        lock.lock()
        defer { lock.unlock() }
        return client != nil && autoCaptureLinks
    }

    // MARK: - Başlatma

    /// JS `initialize` yükünü Swift yapılandırmasına çevirir; zorunlu alan eksikse ya da imza anahtarı bozuksa `nil`.
    /// Android'e özgü `metaAppId` yok sayılır (Meta Install Referrer iOS'ta yoktur).
    static func configuration(from config: [String: Any]) -> FeralinClient.Configuration? {
        guard let projectKey = config["projectKey"] as? String, let collectURL = config["collectUrl"] as? String else { return nil }
        var attribution: AttributionConfiguration?
        if let raw = config["attribution"] as? [String: Any], let apiURL = raw["apiUrl"] as? String, let projectID = raw["projectId"] as? String {
            attribution = AttributionConfiguration(apiURL: apiURL, projectID: projectID)
        }
        var signingKey: SigningKey?
        if let raw = config["signingKey"] {
            guard let map = raw as? [String: Any], let id = map["id"] as? String, let secret = map["secret"] as? String else { return nil }
            signingKey = SigningKey(id: id, secret: secret)
        }
        return FeralinClient.Configuration(
            projectKey: projectKey,
            collectURL: collectURL,
            // İzin verilmediyse bekleniyor demektir: analitik kapalı başlar, olay üretilmez.
            consent: consent(from: config["consent"]) ?? Consent(),
            flushInterval: number(config["flushIntervalMs"]).map { $0 / 1000 } ?? FeralinClient.defaultFlushInterval,
            batchSize: integer(config["batchSize"]).map { min($0, FeralinClient.maxBatchSize) } ?? FeralinClient.defaultBatchSize,
            queueLimit: integer(config["queueLimit"]) ?? FeralinClient.defaultQueueLimit,
            attribution: attribution,
            sdk: SDKIdentity(
                name: config["wrapperName"] as? String ?? "@feralin/react-native",
                version: config["wrapperVersion"] as? String ?? "0.0.0-dev"
            ),
            storageDirectory: FeralinClient.defaultStorageDirectory(),
            sessionTimeout: number(config["sessionTimeoutMs"]).map { $0 / 1000 } ?? FeralinClient.defaultSessionTimeout,
            installCode: (config["installCode"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
            signingKey: signingKey,
            childDirected: config["childDirected"] as? Bool ?? false,
            consentMaxAgeDays: integer(config["consentMaxAgeDays"]),
            // SKAN şeması atıf API'sinden alınır; `attribution` yoksa çekirdek yapılandırmayı reddeder (initialize false döner).
            skan: (config["skan"] as? Bool ?? false) ? SkanConfiguration() : nil,
            captureStoreKitTransactions: config["captureStoreKitTransactions"] as? Bool ?? false
        )
    }

    /// `true`: SDK etkin. İkinci çağrı yok sayılır. Analitik izni varsa ilk açılış olayı (kurulum başına bir kez) gönderilir.
    func initialize(_ config: [String: Any]) async -> Bool {
        let created: Bool = {
            lock.lock()
            defer { lock.unlock() }
            if client != nil { return true }
            guard var configuration = Self.configuration(from: config) else { return false }
            lastConsent = Self.consent(from: config["consent"])
            configuration.advertisingConsentGrantedAt = consentGrantedAt(lastConsent)
            do {
                client = try makeClient(configuration)
            } catch {
                // Yapılandırma değeri loglanmaz; yalnız sonuç döner.
                return false
            }
            if let hosts = config["shortLinkHosts"] as? [Any] {
                let clean = hosts.compactMap { $0 as? String }.prefix(20)
                if !clean.isEmpty { linkHosts = Array(clean) }
            }
            autoCaptureLinks = config["autoCaptureDeepLinks"] as? Bool ?? true
            autoTrackFirstOpen = config["autoTrackFirstOpen"] as? Bool ?? true
            debug = config["debug"] as? Bool ?? false
            observeLifecycle()
            return true
        }()
        if created, tracksFirstOpen { await trackFirstOpenIfNeeded() }
        return created
    }

    private var tracksFirstOpen: Bool {
        lock.lock()
        defer { lock.unlock() }
        return autoTrackFirstOpen
    }

    /// İznin verildiği an; izin yoksa kayıt silinir. Aynı izin yeniden verilince zaman sıfırlanmaz.
    private func consentGrantedAt(_ consent: Consent?) -> Date? {
        guard let consent, consent.analytics, consent.advertising else {
            if consent != nil { defaults.removeObject(forKey: Self.consentAtKey) }
            return nil
        }
        let stored = defaults.double(forKey: Self.consentAtKey)
        if stored > 0 { return Date(timeIntervalSince1970: stored) }
        let granted = now()
        defaults.set(granted.timeIntervalSince1970, forKey: Self.consentAtKey)
        return granted
    }

    private func observeLifecycle() {
        #if canImport(UIKit) && os(iOS)
        guard observers.isEmpty else { return }
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { [weak self] _ in
            guard let client = self?.current else { return }
            Task { await client.didEnterBackground() }
        })
        observers.append(center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { [weak self] _ in
            guard let client = self?.current else { return }
            Task { await client.willEnterForeground() }
        })
        #endif
    }

    /// Android çekirdeği ilk açılışı kendisi üretir; iOS'ta köprü aynı sözleşmeyi sağlar. İzin yoksa olay üretilmez ve kayıt düşülmez:
    /// izin gelince yeniden denenir. IDFA okunmaz; yalnız uygulamanın verdiği değer, reklam ölçümü izniyle gider (çekirdek denetler).
    @discardableResult
    func trackFirstOpenIfNeeded(advertisingID: String? = nil) async -> String? {
        guard let client = current, !defaults.bool(forKey: Self.firstOpenKey) else { return nil }
        let store = await FeralinInstallSource.current()
        guard let event = try? await client.trackFirstOpen(installStore: store, advertisingID: advertisingID) else { return nil }
        defaults.set(true, forKey: Self.firstOpenKey)
        log("app_first_open kuyruğa alındı")
        return event.eventID
    }

    // MARK: - İzin ve kimlik

    @discardableResult
    func setConsent(_ raw: Any?) async -> Bool {
        guard let client = current, let consent = Self.consent(from: raw) else { return false }
        rememberConsent(consent)
        await client.setConsent(consent, grantedAt: consentGrantedAt(consent))
        if consent.analytics {
            if tracksFirstOpen { await trackFirstOpenIfNeeded() }
        } else {
            defaults.removeObject(forKey: Self.firstOpenKey)
            defaults.removeObject(forKey: Self.deferredKey)
        }
        return true
    }

    private func rememberConsent(_ consent: Consent) {
        lock.lock()
        defer { lock.unlock() }
        lastConsent = consent
    }

    /// Kullanıcı reklam ölçümü iznini yeniden onayladı: izin zamanı yenilenir ve son karar yeniden uygulanır (Android ile aynı).
    @discardableResult
    func confirmAdvertisingConsent() async -> Bool {
        let consent: Consent? = {
            lock.lock()
            defer { lock.unlock() }
            return lastConsent
        }()
        guard let client = current, let consent else { return false }
        if consent.analytics, consent.advertising { defaults.set(now().timeIntervalSince1970, forKey: Self.consentAtKey) }
        await client.setConsent(consent, grantedAt: consentGrantedAt(consent))
        return true
    }

    /// Android `optOut` ile aynı: `setConsent(analytics: false)`.
    @discardableResult
    func optOut() async -> Bool {
        await setConsent(["analytics": false])
    }

    @discardableResult
    func identify(_ userID: String) async -> Bool {
        guard let client = current else { return false }
        return (try? await client.identify(userID)) != nil
    }

    /// Düz e-posta/telefon yalnız çekirdeğe geçer; özet orada, reklam ölçümü izniyle üretilir. Loglanmaz ve saklanmaz.
    @discardableResult
    func identify(_ userID: String, userData: [String: Any]) async -> Bool {
        guard let client = current else { return false }
        let data = UserData(email: userData["email"] as? String, phone: userData["phone"] as? String)
        return (try? await client.identify(userID, userData: data)) != nil
    }

    @discardableResult
    func reset() async -> Bool {
        guard let client = current else { return false }
        await client.reset()
        return true
    }

    // MARK: - Olaylar

    func track(_ name: String, properties: Any?) async -> String? {
        guard let client = current else { return nil }
        let id = try? await client.track(name, properties: Self.properties(from: properties))?.eventID
        if id != nil { log("olay kuyruğa alındı: \(name)") }
        return id
    }

    /// Android çekirdeğiyle aynı: `screen_view` olayı, ekran adı `screen_name` özelliğinde.
    func screen(_ name: String, properties: Any?) async -> String? {
        guard !name.isEmpty else { return nil }
        var merged = (properties as? [String: Any]) ?? [:]
        merged["screen_name"] = name
        return await track("screen_view", properties: merged)
    }

    func flush() async -> [String: Any] {
        guard let client = current, let result = try? await client.flush() else {
            return ["sent": 0, "accepted": 0, "rejected": 0, "status": 0, "batchId": NSNull()]
        }
        log("flush: durum \(result.status), gönderilen \(result.sent), kabul \(result.accepted)")
        return ["sent": result.sent, "accepted": result.accepted, "rejected": result.rejected, "status": result.status,
                "batchId": result.batchID ?? NSNull()]
    }

    func status() async -> [String: Any]? {
        guard let client = current else { return nil }
        let status = await client.status()
        let sessionID = await client.currentSessionID
        return [
            "initialized": !status.closed,
            "sdk": status.sdk,
            "version": status.version,
            "queued": status.queued,
            "consent": Self.consentMap(status.consent),
            "advertisingConsentExpired": await client.advertisingConsentExpired,
            // Swift çekirdeği anonim kimlik tutmaz; kurulum kimliği yalnız reklam ölçümü izniyle `bindInstall` üzerinden verilir.
            "anonymousId": NSNull(),
            "sessionId": sessionID,
            "userId": status.userID ?? NSNull(),
        ]
    }

    // MARK: - Bağlantılar

    /// Universal Link ya da Fera Fly kısa linkiyle açılış. Kısa link yönlendiriciden çözümlenir; öteki adreslerde `deep_link_opened`
    /// olayı adresin kendi yoluyla gönderilir. Aynı adres `linkDedupeWindow` içinde ikinci kez gelirse (otomatik yakalama + JS çağrısı)
    /// olay yeniden üretilmez, ilk sonuç döner.
    func handleShortLink(_ raw: String) async -> [String: Any] {
        guard let url = URL(string: raw) else { return Self.linkOpen(destination: "/", linkCode: nil, hasClickID: false) }
        guard let client = current else {
            return Self.linkOpen(destination: FeralinLinks.destination(of: url), linkCode: nil, hasClickID: false)
        }
        if let cached = recentLink(raw) { return cached }
        let hosts: [String] = {
            lock.lock()
            defer { lock.unlock() }
            return linkHosts
        }()
        let open = await client.handleShortLink(url, linkHosts: hosts)
        var linkCode: String?
        if case .string(let code)? = open.event?.properties?["link_code"] { linkCode = code }
        let result = Self.linkOpen(destination: open.destination, linkCode: linkCode, hasClickID: open.hasClickID)
        // Olay üretilmediyse (izin yok) açılış sayılmamıştır; izin geldikten sonraki çağrı yeniden denesin.
        if open.event != nil { rememberLink(raw, result) }
        return result
    }

    private func recentLink(_ raw: String) -> [String: Any]? {
        lock.lock()
        defer { lock.unlock() }
        guard let last = lastLink, last.url == raw, now().timeIntervalSince(last.at) < Self.linkDedupeWindow else { return nil }
        return last.result
    }

    private func rememberLink(_ raw: String, _ result: [String: Any]) {
        lock.lock()
        defer { lock.unlock() }
        lastLink = (raw, result, now())
    }

    /// Ertelenmiş bağlantı bir kez teslim edilir (Android çekirdeğiyle aynı). Karar sunucudandır (kurulum kimliğine bağlı tıklama kanıtı);
    /// cihaz parmak iziyle eşleştirme yapılmaz. `attribution` yapılandırması ve reklam ölçümü izni gerekir.
    func consumeDeferredDeepLink() async -> [String: Any] {
        guard let client = current else { return Self.deferred("not_initialized") }
        if defaults.bool(forKey: Self.deferredKey) { return Self.deferred("none") }
        switch await client.fetchDeferredDeepLink() {
        case .matched(let link):
            defaults.set(true, forKey: Self.deferredKey)
            guard let path = link.deepLinkPath else { return Self.deferred("none") }
            return Self.deferred("delivered", path: path)
        case .noMatch:
            defaults.set(true, forKey: Self.deferredKey)
            return Self.deferred("none")
        case .pending: return Self.deferred("pending")
        case .skippedNoConsent: return Self.deferred("consent_required")
        case .notConfigured: return Self.deferred("not_configured")
        case .rejected, .temporaryFailure: return Self.deferred("failed")
        }
    }

    /// ESP tıklama izleme adresini çözer; istemci ve izin gerektirmez. Çözülemezse özgün adres döner.
    func resolveTrackedLink(_ raw: String) async -> String {
        guard let url = URL(string: raw), url.scheme?.lowercased() == "https" else { return raw }
        return await resolveLink(url).absoluteString
    }

    // MARK: - Push

    /// APNs cihaz belirtecinin onaltılı yazımı (JS'te `Data` yoktur). Biçim bozuksa olay üretilmez.
    func setPushToken(_ hex: String) async -> String? {
        guard let client = current, let data = Self.data(fromHex: hex.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        return try? await client.setPushToken(data)?.eventID
    }

    /// Bildirim verisi (`userInfo`); yalnız çekirdeğin kapalı listesindeki dizgi alanları okunur.
    func trackPushOpen(_ data: Any?) async -> String? {
        guard let client = current, let map = data as? [String: Any] else { return nil }
        var userInfo: [AnyHashable: Any] = [:]
        for (key, value) in map { userInfo[key] = value }
        return try? await client.trackPushOpen(userInfo: userInfo)?.eventID
    }

    // MARK: - Atıf (Apple)

    /// AdServices token'ını gönderir ve kurulum kimliğini döndürür (ADR-0007). Kesin tekil atıf iddiası değildir.
    func bindInstall() async -> [String: Any] {
        guard let client = current else { return ["status": "not_initialized", "installId": NSNull()] }
        let binding = await client.bindInstall()
        return ["status": Self.bindingStatus(binding.adServices), "installId": binding.installID ?? NSNull()]
    }

    static func bindingStatus(_ submission: AdServicesSubmission) -> String {
        switch submission {
        case .received: return "received"
        case .skippedNoConsent: return "skipped_no_consent"
        case .notConfigured: return "not_configured"
        case .notSupported: return "unsupported"
        case .tokenUnavailable: return "token_unavailable"
        case .rejected: return "rejected"
        case .temporaryFailure: return "temporary_failure"
        }
    }

    /// ATT durumu okunur; izin penceresi açılmaz (zamanlama ve `NSUserTrackingUsageDescription` uygulamanındır).
    func trackingAuthorizationStatus() -> String {
        switch trackingStatus() {
        case .notDetermined: return "not_determined"
        case .restricted: return "restricted"
        case .denied: return "denied"
        case .authorized: return "authorized"
        case .unavailable: return "unavailable"
        }
    }

    /// SKAdNetwork / AdAttributionKit dönüşüm değeri. `fine` 0-63, `coarse` low|medium|high. Reklam ölçümü izni yoksa çağrı yapılmaz.
    func updateConversionValue(_ options: Any?) async -> [String: Any] {
        guard let client = current else { return Self.conversion("not_initialized", "not_initialized") }
        guard let map = options as? [String: Any], let fine = Self.wholeNumber(map["fine"]), (0...63).contains(fine),
              let coarse = CoarseConversionLevel(rawValue: map["coarse"] as? String ?? "low") else {
            return Self.conversion("invalid", "invalid")
        }
        let result = await client.updateConversionValue(fine: fine, coarse: coarse, lock: map["lock"] as? Bool ?? false)
        return Self.conversion(Self.outcome(result.adAttributionKit), Self.outcome(result.skAdNetwork))
    }

    static func outcome(_ outcome: ConversionCallOutcome) -> String {
        switch outcome {
        case .called: return "called"
        case .notSupported: return "not_supported"
        case .notRequested: return "not_requested"
        case .skippedNoConsent: return "skipped_no_consent"
        case .failed: return "failed"
        }
    }

    // MARK: - Dönüşümler

    /// `analytics` yoksa izin bilinmiyor sayılır; varsayılan olarak verilmiş kabul edilmez.
    static func consent(from raw: Any?) -> Consent? {
        guard let map = raw as? [String: Any], let analytics = map["analytics"] as? Bool else { return nil }
        return Consent(
            analytics: analytics,
            advertising: map["advertising"] as? Bool ?? false,
            personalization: map["personalization"] as? Bool ?? false,
            sessionReplay: map["session_replay"] as? Bool ?? false
        )
    }

    static func consentMap(_ consent: Consent) -> [String: Any] {
        ["analytics": consent.analytics, "advertising": consent.advertising, "personalization": consent.personalization,
         "session_replay": consent.sessionReplay]
    }

    static func properties(from raw: Any?) -> [String: FeralinValue]? {
        guard let map = raw as? [String: Any] else { return nil }
        var out: [String: FeralinValue] = [:]
        for (key, raw) in map {
            if let converted = value(from: raw, depth: 0) { out[key] = converted }
        }
        return out.isEmpty ? nil : out
    }

    /// Köprü değerini `FeralinValue` türüne çevirir. Köprüden gelen sayılar NSNumber'dır: mantıksal, tam sayı ve kesirli ayrılır;
    /// kesirsiz Double tam sayıya iner (JSON'daki 3.0, Android köprüsündeki gibi `3` gider).
    static func value(from raw: Any, depth: Int) -> FeralinValue? {
        switch raw {
        case is NSNull: return .null
        case let string as String: return .string(string)
        case let number as NSNumber:
            if isBoolean(number) { return .bool(number.boolValue) }
            let double = number.doubleValue
            guard double.isFinite else { return nil }
            if !isFloatingPoint(number) || (double == double.rounded() && abs(double) <= 9_007_199_254_740_991) {
                return .int(number.int64Value)
            }
            return .double(double)
        case let list as [Any]:
            guard depth < 8 else { return nil }
            return .array(list.compactMap { value(from: $0, depth: depth + 1) })
        case let map as [String: Any]:
            guard depth < 8 else { return nil }
            var out: [String: FeralinValue] = [:]
            for (key, child) in map {
                if let converted = value(from: child, depth: depth + 1) { out[key] = converted }
            }
            return .object(out)
        default:
            return nil
        }
    }

    /// Mantıksal değer mi? iOS'ta Core Foundation türüyle, Linux'taki test koşusunda Objective-C tür koduyla ayrılır.
    static func isBoolean(_ number: NSNumber) -> Bool {
        #if canImport(Darwin)
        return CFGetTypeID(number) == CFBooleanGetTypeID()
        #else
        let code = String(cString: number.objCType)
        return code == "c" || code == "B"
        #endif
    }

    static func isFloatingPoint(_ number: NSNumber) -> Bool {
        #if canImport(Darwin)
        return CFNumberIsFloatType(number as CFNumber)
        #else
        let code = String(cString: number.objCType)
        return code == "d" || code == "f"
        #endif
    }

    static func number(_ raw: Any?) -> Double? {
        guard let number = raw as? NSNumber, !isBoolean(number), number.doubleValue.isFinite, number.doubleValue > 0 else { return nil }
        return number.doubleValue
    }

    static func integer(_ raw: Any?) -> Int? {
        number(raw).flatMap { $0 <= 2_147_483_647 ? Int($0) : nil }
    }

    /// Kesirsiz ve negatif olmayan sayı (0 dâhil); dönüşüm değeri gibi alanlar için.
    static func wholeNumber(_ raw: Any?) -> Int? {
        guard let number = raw as? NSNumber, !isBoolean(number) else { return nil }
        let double = number.doubleValue
        guard double.isFinite, double == double.rounded(), double >= 0, double <= 2_147_483_647 else { return nil }
        return Int(double)
    }

    static func data(fromHex hex: String) -> Data? {
        let clean = hex.lowercased()
        guard (32...200).contains(clean.count), clean.count % 2 == 0, clean.allSatisfy({ $0.isHexDigit }) else { return nil }
        var data = Data(capacity: clean.count / 2)
        var index = clean.startIndex
        while index < clean.endIndex {
            let next = clean.index(index, offsetBy: 2)
            guard let byte = UInt8(clean[index..<next], radix: 16) else { return nil }
            data.append(byte)
            index = next
        }
        return data
    }

    static func linkOpen(destination: String, linkCode: String?, hasClickID: Bool) -> [String: Any] {
        ["destination": destination, "linkCode": linkCode ?? NSNull(), "hasClickId": hasClickID]
    }

    static func deferred(_ status: String, path: String? = nil) -> [String: Any] {
        ["status": status, "path": path ?? NSNull()]
    }

    static func conversion(_ adAttributionKit: String, _ skAdNetwork: String) -> [String: Any] {
        ["adAttributionKit": adAttributionKit, "skAdNetwork": skAdNetwork]
    }

    /// `debug` açıkken yalnız olay adı ve durum kodu yazılır; anahtar ve özellik değeri yazılmaz.
    private func log(_ message: String) {
        let enabled: Bool = {
            lock.lock()
            defer { lock.unlock() }
            return debug
        }()
        if enabled { NSLog("[Feralin] %@", message) }
    }
}
