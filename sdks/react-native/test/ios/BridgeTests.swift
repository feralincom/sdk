// FeralinReactBridge.swift (React Native iOS köprüsünün React'ten bağımsız çekirdeği) için XCTest. React ve UIKit gerektirmez; Feralin
// Swift çekirdeğiyle birlikte Linux'ta (WSL, Swift 6.4.2) ya da macOS'ta koşar: sdks/react-native/scripts/check-ios-bridge.sh.
import Foundation
import XCTest
@testable import Feralin
@testable import FeralinReactBridgeCheck

/// Sahte ağ: istekleri kaydeder; adres parçasına göre hazır yanıt döner, yoksa 202.
final class RecordingTransport: Transport, @unchecked Sendable {
    private let lock = NSLock()
    private var requests: [TransportRequest] = []
    private var replies: [(match: String, status: Int, body: String)] = []

    func reply(_ match: String, status: Int, body: String) {
        lock.lock()
        defer { lock.unlock() }
        replies.append((match, status, body))
    }

    var all: [TransportRequest] {
        lock.lock()
        defer { lock.unlock() }
        return requests
    }

    /// Toplayıcıya giden bütün olaylar (gönderim sırasıyla).
    func events() -> [[String: Any]] {
        all.filter { $0.url.path.hasSuffix("/v1/batch") }.flatMap { request -> [[String: Any]] in
            let object = try? JSONSerialization.jsonObject(with: request.body) as? [String: Any]
            return object?["events"] as? [[String: Any]] ?? []
        }
    }

    private func record(_ request: TransportRequest) -> TransportResponse {
        lock.lock()
        defer { lock.unlock() }
        requests.append(request)
        let text = request.url.absoluteString
        if let hit = replies.first(where: { text.contains($0.match) }) {
            return TransportResponse(status: hit.status, body: Data(hit.body.utf8), headers: ["Content-Type": "application/json"])
        }
        return TransportResponse(status: 202, body: Data(#"{"batch_id":"b1","accepted":1,"rejected":0}"#.utf8))
    }

    func send(_ request: TransportRequest) async throws -> TransportResponse {
        record(request)
    }
}

final class Clock: @unchecked Sendable {
    private let lock = NSLock()
    private var value = Date(timeIntervalSince1970: 1_800_000_000)
    var now: Date {
        lock.lock()
        defer { lock.unlock() }
        return value
    }
    func advance(_ seconds: TimeInterval) {
        lock.lock()
        defer { lock.unlock() }
        value = value.addingTimeInterval(seconds)
    }
}

final class BridgeTests: XCTestCase {
    private struct Rig {
        let bridge: FeralinReactBridge
        let defaults: UserDefaults
        let transport: RecordingTransport
        let clock: Clock
    }

    private func makeRig(att: TrackingAuthorizationStatus = .authorized, resolver: FeralinReactBridge.LinkResolver? = nil) -> Rig {
        let defaults = UserDefaults(suiteName: "feralin.rn.test.\(UUID().uuidString)")!
        let transport = RecordingTransport()
        let clock = Clock()
        let bridge = FeralinReactBridge(
            defaults: defaults,
            makeClient: { configuration in
                var config = configuration
                // Testte disk kullanılmaz; kurulum kimliği bellekte kalır.
                config.storageDirectory = nil
                return try FeralinClient(
                    configuration: config,
                    transport: transport,
                    installIDStore: InMemoryInstallIDStore(),
                    adServicesTokenProvider: { .token("adservices-test-token") },
                    conversionUpdater: { _, _, _, _ in ConversionUpdateResult(adAttributionKit: .called, skAdNetwork: .notSupported) },
                    trackingStatusProvider: { att }
                )
            },
            resolveLink: resolver ?? { $0 },
            trackingStatus: { att },
            now: { clock.now }
        )
        return Rig(bridge: bridge, defaults: defaults, transport: transport, clock: clock)
    }

    private func config(consent: [String: Any]? = ["analytics": true, "advertising": true], extra: [String: Any] = [:]) -> [String: Any] {
        var config: [String: Any] = [
            "projectKey": "pk_test_rn_ios_0001", "collectUrl": "https://collect.example.test",
            "wrapperName": "@feralin/react-native", "wrapperVersion": "9.9.9",
            // Arka plan gönderici testte kapalıdır: kuyruk sayıları belirli kalır.
            "flushIntervalMs": NSNumber(value: 3_600_000),
        ]
        if let consent { config["consent"] = consent }
        for (key, value) in extra { config[key] = value }
        return config
    }

    // MARK: - Dönüşümler

    func testValueConversionSeparatesBoolIntAndDouble() {
        XCTAssertEqual(FeralinReactBridge.value(from: NSNumber(value: true), depth: 0), .bool(true))
        XCTAssertEqual(FeralinReactBridge.value(from: NSNumber(value: 3), depth: 0), .int(3))
        XCTAssertEqual(FeralinReactBridge.value(from: NSNumber(value: 3.0), depth: 0), .int(3))
        XCTAssertEqual(FeralinReactBridge.value(from: NSNumber(value: 2.5), depth: 0), .double(2.5))
        XCTAssertNil(FeralinReactBridge.value(from: NSNumber(value: Double.nan), depth: 0))
        XCTAssertEqual(FeralinReactBridge.value(from: NSNull(), depth: 0), .null)
        XCTAssertEqual(FeralinReactBridge.value(from: ["a": [NSNumber(value: 1), "x"] as [Any]] as [String: Any], depth: 0), .object(["a": .array([.int(1), .string("x")])]))
        XCTAssertNil(FeralinReactBridge.properties(from: "metin"))
        XCTAssertNil(FeralinReactBridge.properties(from: [String: Any]()))
    }

    func testConsentHexAndNumberParsing() {
        XCTAssertNil(FeralinReactBridge.consent(from: ["advertising": true]), "analytics yoksa izin bilinmiyor")
        XCTAssertEqual(FeralinReactBridge.consent(from: ["analytics": true, "session_replay": true]), Consent(analytics: true, advertising: false, personalization: false, sessionReplay: true))
        XCTAssertEqual(FeralinReactBridge.data(fromHex: String(repeating: "ab", count: 32))?.count, 32)
        XCTAssertNil(FeralinReactBridge.data(fromHex: "abc"))
        XCTAssertNil(FeralinReactBridge.data(fromHex: String(repeating: "zz", count: 16)))
        XCTAssertEqual(FeralinReactBridge.wholeNumber(NSNumber(value: 0)), 0)
        XCTAssertEqual(FeralinReactBridge.wholeNumber(NSNumber(value: 63.0)), 63)
        XCTAssertNil(FeralinReactBridge.wholeNumber(NSNumber(value: 1.5)))
        XCTAssertNil(FeralinReactBridge.wholeNumber(NSNumber(value: -1)))
        XCTAssertNil(FeralinReactBridge.number(NSNumber(value: 0)))
        XCTAssertEqual(FeralinReactBridge.integer(NSNumber(value: 25.0)), 25)
    }

    func testConfigurationMapping() throws {
        let raw = config(extra: [
            "flushIntervalMs": NSNumber(value: 500.0), "batchSize": NSNumber(value: 9000.0), "queueLimit": NSNumber(value: 20.0),
            "sessionTimeoutMs": NSNumber(value: 60000.0), "installCode": " ABCDE-FGHJK ", "metaAppId": "1234567890",
            "signingKey": ["id": "sgn_abcdefabcdef", "secret": "fsk_0123456789abcdef"],
            "attribution": ["apiUrl": "https://api.example.test", "projectId": "prj_1"], "skan": true, "captureStoreKitTransactions": true,
        ])
        let parsed = try XCTUnwrap(FeralinReactBridge.configuration(from: raw))
        XCTAssertEqual(parsed.flushInterval, 0.5)
        XCTAssertEqual(parsed.batchSize, FeralinClient.maxBatchSize, "çekirdek üst sınırına indirilir")
        XCTAssertEqual(parsed.queueLimit, 20)
        XCTAssertEqual(parsed.sessionTimeout, 60)
        XCTAssertEqual(parsed.installCode, "ABCDE-FGHJK")
        XCTAssertEqual(parsed.sdk, SDKIdentity(name: "@feralin/react-native", version: "9.9.9"))
        XCTAssertEqual(parsed.signingKey, SigningKey(id: "sgn_abcdefabcdef", secret: "fsk_0123456789abcdef"))
        XCTAssertEqual(parsed.attribution, AttributionConfiguration(apiURL: "https://api.example.test", projectID: "prj_1"))
        XCTAssertNotNil(parsed.skan)
        XCTAssertTrue(parsed.captureStoreKitTransactions)
        XCTAssertEqual(parsed.consent, Consent(analytics: true, advertising: true))

        let plain = try XCTUnwrap(FeralinReactBridge.configuration(from: ["projectKey": "pk_test_rn_ios_0001", "collectUrl": "https://collect.example.test"]))
        XCTAssertEqual(plain.consent, Consent(), "izin verilmediyse analitik kapalı başlar")
        XCTAssertEqual(plain.flushInterval, FeralinClient.defaultFlushInterval)
        XCTAssertNil(plain.skan)
        XCTAssertFalse(plain.captureStoreKitTransactions)

        XCTAssertNil(FeralinReactBridge.configuration(from: ["projectKey": "pk_test_rn_ios_0001"]))
        XCTAssertNil(FeralinReactBridge.configuration(from: config(extra: ["signingKey": ["id": "sgn_abcdefabcdef"]])), "eksik imza anahtarı yapılandırma hatasıdır")
    }

    func testStatusMappings() {
        XCTAssertEqual(FeralinReactBridge.bindingStatus(.skippedNoConsent), "skipped_no_consent")
        XCTAssertEqual(FeralinReactBridge.bindingStatus(.notConfigured), "not_configured")
        XCTAssertEqual(FeralinReactBridge.bindingStatus(.notSupported), "unsupported")
        XCTAssertEqual(FeralinReactBridge.bindingStatus(.tokenUnavailable("x")), "token_unavailable")
        XCTAssertEqual(FeralinReactBridge.bindingStatus(.rejected(status: 400, detail: "x")), "rejected")
        XCTAssertEqual(FeralinReactBridge.bindingStatus(.temporaryFailure(status: 0, message: "x")), "temporary_failure")
        XCTAssertEqual(FeralinReactBridge.outcome(.called), "called")
        XCTAssertEqual(FeralinReactBridge.outcome(.notSupported), "not_supported")
        XCTAssertEqual(FeralinReactBridge.outcome(.notRequested), "not_requested")
        XCTAssertEqual(FeralinReactBridge.outcome(.skippedNoConsent), "skipped_no_consent")
        XCTAssertEqual(FeralinReactBridge.outcome(.failed("x")), "failed")
    }

    // MARK: - Başlatma

    func testRejectsSecretKeyMissingFieldsAndSkanWithoutAttribution() async {
        let rig = makeRig()
        var ready = await rig.bridge.initialize(["projectKey": "sk_live_123456", "collectUrl": "https://c.example.test"])
        XCTAssertFalse(ready)
        ready = await rig.bridge.initialize(["projectKey": "pk_test_rn_ios_0001"])
        XCTAssertFalse(ready)
        ready = await rig.bridge.initialize(config(extra: ["skan": true]))
        XCTAssertFalse(ready, "SKAN modülü attribution olmadan açılamaz")
        XCTAssertFalse(rig.bridge.capturesLinks)
    }

    func testUninitializedBridgeReturnsSafeDefaults() async {
        let rig = makeRig()
        let id = await rig.bridge.track("level_up", properties: nil)
        XCTAssertNil(id)
        let status = await rig.bridge.status()
        XCTAssertNil(status)
        let flush = await rig.bridge.flush()
        XCTAssertEqual(flush["status"] as? Int, 0)
        let deferred = await rig.bridge.consumeDeferredDeepLink()
        XCTAssertEqual(deferred["status"] as? String, "not_initialized")
        let binding = await rig.bridge.bindInstall()
        XCTAssertEqual(binding["status"] as? String, "not_initialized")
        let conversion = await rig.bridge.updateConversionValue(["fine": NSNumber(value: 1), "coarse": "low"])
        XCTAssertEqual(conversion["skAdNetwork"] as? String, "not_initialized")
        let open = await rig.bridge.handleShortLink("https://example.test/a/b?x=1&fr_click=abc")
        XCTAssertEqual(open["destination"] as? String, "/a/b?x=1")
        let push = await rig.bridge.setPushToken(String(repeating: "0a", count: 32))
        XCTAssertNil(push)
        XCTAssertTrue(rig.transport.all.isEmpty)
    }

    func testInitializeSendsFirstOpenOnceAndReportsStatus() async {
        let rig = makeRig()
        let ready = await rig.bridge.initialize(config())
        XCTAssertTrue(ready)
        XCTAssertTrue(rig.bridge.capturesLinks)
        XCTAssertTrue(rig.defaults.bool(forKey: FeralinReactBridge.firstOpenKey))
        let again = await rig.bridge.initialize(config())
        XCTAssertTrue(again, "ikinci çağrı mevcut durumu döner")
        let repeated = await rig.bridge.trackFirstOpenIfNeeded()
        XCTAssertNil(repeated)

        let eventID = await rig.bridge.track("level_up", properties: ["level": NSNumber(value: 3.0), "ratio": NSNumber(value: 0.5)])
        XCTAssertNotNil(eventID)
        let screen = await rig.bridge.screen("home", properties: ["tab": "feed"])
        XCTAssertNotNil(screen)
        let emptyScreen = await rig.bridge.screen("", properties: nil)
        XCTAssertNil(emptyScreen)
        let identified = await rig.bridge.identify("user_42")
        XCTAssertTrue(identified)

        let status = await rig.bridge.status()
        XCTAssertEqual(status?["initialized"] as? Bool, true)
        XCTAssertEqual(status?["sdk"] as? String, "@feralin/react-native")
        XCTAssertEqual(status?["version"] as? String, "9.9.9")
        XCTAssertEqual(status?["queued"] as? Int, 3)
        XCTAssertEqual(status?["userId"] as? String, "user_42")
        XCTAssertEqual((status?["consent"] as? [String: Any])?["analytics"] as? Bool, true)
        XCTAssertNotNil(status?["sessionId"] as? String)

        let flush = await rig.bridge.flush()
        XCTAssertEqual(flush["status"] as? Int, 202)
        XCTAssertEqual(flush["sent"] as? Int, 3)
        let events = rig.transport.events()
        XCTAssertEqual(events.map { $0["event_name"] as? String }, ["app_first_open", "level_up", "screen_view"])
        XCTAssertEqual((events[1]["properties"] as? [String: Any])?["level"] as? Int, 3)
        XCTAssertEqual((events[1]["properties"] as? [String: Any])?["ratio"] as? Double, 0.5)
        XCTAssertEqual((events[2]["properties"] as? [String: Any])?["screen_name"] as? String, "home")
        let keyHeader = rig.transport.all.first?.headers.first { $0.key.lowercased() == "x-feralin-project-key" }?.value
        XCTAssertEqual(keyHeader, "pk_test_rn_ios_0001")
    }

    func testFirstOpenWaitsForConsentAndOptOutClearsMarks() async {
        let rig = makeRig()
        let ready = await rig.bridge.initialize(config(consent: nil))
        XCTAssertTrue(ready)
        XCTAssertFalse(rig.defaults.bool(forKey: FeralinReactBridge.firstOpenKey), "izin yokken ilk açılış gönderilmiş sayılmaz")
        let before = await rig.bridge.track("a", properties: nil)
        XCTAssertNil(before)

        let granted = await rig.bridge.setConsent(["analytics": true])
        XCTAssertTrue(granted)
        XCTAssertTrue(rig.defaults.bool(forKey: FeralinReactBridge.firstOpenKey))
        var status = await rig.bridge.status()
        XCTAssertEqual(status?["queued"] as? Int, 1)

        let invalid = await rig.bridge.setConsent(["advertising": true])
        XCTAssertFalse(invalid)

        let out = await rig.bridge.optOut()
        XCTAssertTrue(out)
        XCTAssertFalse(rig.defaults.bool(forKey: FeralinReactBridge.firstOpenKey))
        status = await rig.bridge.status()
        XCTAssertEqual(status?["queued"] as? Int, 0, "opt-out kuyruğu siler")
        let after = await rig.bridge.track("a", properties: nil)
        XCTAssertNil(after)
    }

    // MARK: - Bağlantılar

    func testShortLinkResolvesOnceAndDedupesAutoCapture() async {
        let rig = makeRig()
        rig.transport.reply("marka.fera.fly/kampanya", status: 200, body: #"{"code":"kampanya","destination":"https://example.test/urun/42","deep_link_path":"/urun/42","utm":{},"click_id":"AbCdEfGhIjKlMnOpQrSt","rule":"default"}"#)
        let ready = await rig.bridge.initialize(config())
        XCTAssertTrue(ready)

        let url = "https://marka.fera.fly/kampanya"
        let first = await rig.bridge.handleShortLink(url)
        XCTAssertEqual(first["destination"] as? String, "/urun/42")
        XCTAssertEqual(first["linkCode"] as? String, "kampanya")
        XCTAssertEqual(first["hasClickId"] as? Bool, true)

        // Otomatik yakalamadan hemen sonra JS aynı adresle çağırır: açılış ikinci kez sayılmaz, istek de yinelenmez.
        let second = await rig.bridge.handleShortLink(url)
        XCTAssertEqual(second["destination"] as? String, "/urun/42")
        XCTAssertEqual(rig.transport.all.filter { $0.url.host == "marka.fera.fly" }.count, 1)

        rig.clock.advance(FeralinReactBridge.linkDedupeWindow + 1)
        _ = await rig.bridge.handleShortLink(url)
        XCTAssertEqual(rig.transport.all.filter { $0.url.host == "marka.fera.fly" }.count, 2, "pencere geçince yeni açılıştır")

        let plain = await rig.bridge.handleShortLink("https://example.test/urun/7?renk=mavi")
        XCTAssertEqual(plain["destination"] as? String, "/urun/7?renk=mavi")
        XCTAssertTrue(plain["linkCode"] is NSNull)

        _ = await rig.bridge.flush()
        let opens = rig.transport.events().filter { $0["event_name"] as? String == "deep_link_opened" }
        XCTAssertEqual(opens.count, 3)
        XCTAssertEqual((opens[0]["properties"] as? [String: Any])?["link_code"] as? String, "kampanya")
    }

    func testLinkWithoutConsentIsNotCountedOrRemembered() async {
        let rig = makeRig()
        let ready = await rig.bridge.initialize(config(consent: nil))
        XCTAssertTrue(ready)
        let url = "https://example.test/urun/7"
        let open = await rig.bridge.handleShortLink(url)
        XCTAssertEqual(open["destination"] as? String, "/urun/7")
        _ = await rig.bridge.setConsent(["analytics": true])
        _ = await rig.bridge.handleShortLink(url)
        _ = await rig.bridge.flush()
        XCTAssertEqual(rig.transport.events().filter { $0["event_name"] as? String == "deep_link_opened" }.count, 1)
    }

    func testDeferredDeepLinkStatusesAndSingleDelivery() async {
        let unconfigured = makeRig()
        var ready = await unconfigured.bridge.initialize(config())
        XCTAssertTrue(ready)
        var result = await unconfigured.bridge.consumeDeferredDeepLink()
        XCTAssertEqual(result["status"] as? String, "not_configured")

        let attribution: [String: Any] = ["attribution": ["apiUrl": "https://api.example.test", "projectId": "prj_1"]]
        let denied = makeRig(att: .denied)
        ready = await denied.bridge.initialize(config(extra: attribution))
        XCTAssertTrue(ready)
        result = await denied.bridge.consumeDeferredDeepLink()
        XCTAssertEqual(result["status"] as? String, "consent_required", "ATT reddi reklam ölçümünü kapatır")

        let rig = makeRig()
        rig.transport.reply("attribution/deferred-link", status: 200, body: #"{"status":"matched","link":{"decision_id":"d1","link_code":"kampanya","deep_link_path":"/urun/42","utm":{},"evidence_class":"deterministic","confidence":"high","attribution_source":"adservices"}}"#)
        ready = await rig.bridge.initialize(config(extra: attribution))
        XCTAssertTrue(ready)
        result = await rig.bridge.consumeDeferredDeepLink()
        XCTAssertEqual(result["status"] as? String, "delivered")
        XCTAssertEqual(result["path"] as? String, "/urun/42")
        result = await rig.bridge.consumeDeferredDeepLink()
        XCTAssertEqual(result["status"] as? String, "none", "ikinci çağrıda teslim yoktur")
    }

    func testResolveTrackedLinkUsesResolverOnlyForHttps() async {
        let rig = makeRig(resolver: { _ in URL(string: "https://marka.fera.fly/kampanya")! })
        let resolved = await rig.bridge.resolveTrackedLink("https://click.esp.example/ls/abc")
        XCTAssertEqual(resolved, "https://marka.fera.fly/kampanya")
        let http = await rig.bridge.resolveTrackedLink("http://click.esp.example/ls/abc")
        XCTAssertEqual(http, "http://click.esp.example/ls/abc")
        let custom = await rig.bridge.resolveTrackedLink("uygulama://ac")
        XCTAssertEqual(custom, "uygulama://ac")
    }

    // MARK: - Push, atıf, dönüşüm değeri

    func testPushTokenAndPushOpen() async {
        let rig = makeRig()
        let ready = await rig.bridge.initialize(config())
        XCTAssertTrue(ready)
        let token = String(repeating: "0A", count: 32)
        let first = await rig.bridge.setPushToken(" \(token) ")
        XCTAssertNotNil(first)
        let repeated = await rig.bridge.setPushToken(token)
        XCTAssertNil(repeated, "aynı belirteç süreçte bir kez gider")
        let bad = await rig.bridge.setPushToken("fcm:not-hex-token-value-000000000000")
        XCTAssertNil(bad)

        let opened = await rig.bridge.trackPushOpen(["utm_campaign": "bahar", "fr_push_id": "p1", "title": "gizli", "badge": NSNumber(value: 3)] as [String: Any])
        XCTAssertNotNil(opened)
        let uninstall = await rig.bridge.trackPushOpen(["fr_uninstall_check": "1"])
        XCTAssertNil(uninstall)
        let notMap = await rig.bridge.trackPushOpen("metin")
        XCTAssertNil(notMap)

        _ = await rig.bridge.flush()
        let events = rig.transport.events()
        let pushToken = events.first { $0["event_name"] as? String == "fr_push_token" }
        XCTAssertEqual((pushToken?["properties"] as? [String: Any])?["push_token"] as? String, token.lowercased())
        let pushOpen = events.first { $0["event_name"] as? String == "fr_push_open" }
        let props = pushOpen?["properties"] as? [String: Any]
        XCTAssertEqual(props?["utm_campaign"] as? String, "bahar")
        XCTAssertEqual(props?["push_id"] as? String, "p1")
        XCTAssertEqual(props?["utm_medium"] as? String, "push")
        XCTAssertNil(props?["title"], "kapalı liste dışındaki bildirim verisi gitmez")
    }

    func testBindInstallAndConversionRespectConsentAndAtt() async {
        let attribution: [String: Any] = ["attribution": ["apiUrl": "https://api.example.test", "projectId": "prj_1"]]
        let rig = makeRig()
        var ready = await rig.bridge.initialize(config(extra: attribution))
        XCTAssertTrue(ready)
        XCTAssertEqual(rig.bridge.trackingAuthorizationStatus(), "authorized")
        var binding = await rig.bridge.bindInstall()
        XCTAssertNotNil(binding["installId"] as? String)
        XCTAssertTrue(rig.transport.all.contains { $0.url.absoluteString.contains("apple-adservices/tokens") }, "izin varken token gönderilir")
        var conversion = await rig.bridge.updateConversionValue(["fine": NSNumber(value: 12.0), "coarse": "high", "lock": true] as [String: Any])
        XCTAssertEqual(conversion["adAttributionKit"] as? String, "called")
        XCTAssertEqual(conversion["skAdNetwork"] as? String, "not_supported")
        conversion = await rig.bridge.updateConversionValue(["fine": NSNumber(value: 64), "coarse": "high"] as [String: Any])
        XCTAssertEqual(conversion["adAttributionKit"] as? String, "invalid")
        conversion = await rig.bridge.updateConversionValue(["fine": NSNumber(value: 1), "coarse": "huge"] as [String: Any])
        XCTAssertEqual(conversion["skAdNetwork"] as? String, "invalid")

        let denied = makeRig(att: .denied)
        ready = await denied.bridge.initialize(config(extra: attribution))
        XCTAssertTrue(ready)
        XCTAssertEqual(denied.bridge.trackingAuthorizationStatus(), "denied")
        binding = await denied.bridge.bindInstall()
        XCTAssertEqual(binding["status"] as? String, "skipped_no_consent")
        XCTAssertTrue(binding["installId"] is NSNull, "ATT izni yokken kurulum kimliği üretilmez")
        conversion = await denied.bridge.updateConversionValue(["fine": NSNumber(value: 1), "coarse": "low"] as [String: Any])
        XCTAssertEqual(conversion["adAttributionKit"] as? String, "skipped_no_consent")
        XCTAssertTrue(denied.transport.all.filter { $0.url.absoluteString.contains("apple-adservices") }.isEmpty)
    }

    // MARK: - E-posta/telefon özeti, çocuk kipi, izin süresi, reklam kimliği

    private func hashes(_ event: [String: Any]) -> [String: Any]? {
        (event["properties"] as? [String: Any])?["fr_user_data"] as? [String: Any]
    }

    func testUserDataHashOnlyWithAdvertisingConsentAndNeverPlain() async throws {
        let rig = makeRig()
        _ = await rig.bridge.initialize(config())
        let ok = await rig.bridge.identify("uye-1", userData: ["email": "Ayse@Example.com", "phone": "+90 555 111 22 33", "baska": 1])
        XCTAssertTrue(ok)
        _ = await rig.bridge.track("sign_up", properties: nil)
        _ = await rig.bridge.flush()
        let event = try XCTUnwrap(rig.transport.events().first { $0["event_name"] as? String == "sign_up" })
        // sha256("ayse@example.com") ve sha256("+905551112233")
        XCTAssertEqual(hashes(event)?["em"] as? String, UserDataHash.sha256("ayse@example.com"))
        XCTAssertEqual(hashes(event)?["ph"] as? String, UserDataHash.sha256("+905551112233"))
        let dump = String(describing: rig.transport.events())
        XCTAssertFalse(dump.lowercased().contains("ayse@"))
        XCTAssertFalse(dump.contains("555 111"))

        let noAds = makeRig()
        _ = await noAds.bridge.initialize(config(consent: ["analytics": true]))
        _ = await noAds.bridge.identify("uye-1", userData: ["email": "ayse@example.com"])
        _ = await noAds.bridge.track("sign_up", properties: nil)
        _ = await noAds.bridge.flush()
        XCTAssertTrue(noAds.transport.events().allSatisfy { hashes($0) == nil })
    }

    func testChildDirectedDisablesAdvertising() async throws {
        let rig = makeRig()
        _ = await rig.bridge.initialize(config(extra: ["childDirected": true]))
        _ = await rig.bridge.identify("uye-1", userData: ["email": "ayse@example.com"])
        _ = await rig.bridge.track("sign_up", properties: nil)
        let status = await rig.bridge.status()
        XCTAssertEqual((status?["consent"] as? [String: Any])?["advertising"] as? Bool, false)
        _ = await rig.bridge.flush()
        XCTAssertTrue(rig.transport.events().allSatisfy { hashes($0) == nil })
    }

    func testConsentMaxAgeUsesStoredGrantTimeAndConfirmRenews() async throws {
        let rig = makeRig()
        // İzin çok önce verilmiş: kayıtlı an korunur, süre dolmuş sayılır.
        rig.clock.advance(Date().timeIntervalSince(rig.clock.now))
        rig.defaults.set(Date().addingTimeInterval(-40 * 86_400).timeIntervalSince1970, forKey: FeralinReactBridge.consentAtKey)
        _ = await rig.bridge.initialize(config(extra: ["consentMaxAgeDays": NSNumber(value: 30)]))
        var status = await rig.bridge.status()
        XCTAssertEqual(status?["advertisingConsentExpired"] as? Bool, true)
        XCTAssertEqual((status?["consent"] as? [String: Any])?["advertising"] as? Bool, false)
        // Aynı izni yeniden vermek zamanı sıfırlamaz; yeniden onay sıfırlar.
        _ = await rig.bridge.setConsent(["analytics": true, "advertising": true])
        status = await rig.bridge.status()
        XCTAssertEqual(status?["advertisingConsentExpired"] as? Bool, true)
        let confirmed = await rig.bridge.confirmAdvertisingConsent()
        XCTAssertTrue(confirmed)
        status = await rig.bridge.status()
        XCTAssertEqual(status?["advertisingConsentExpired"] as? Bool, false)
        XCTAssertEqual((status?["consent"] as? [String: Any])?["advertising"] as? Bool, true)
        _ = await rig.bridge.setConsent(["analytics": true, "advertising": false])
        XCTAssertNil(rig.defaults.object(forKey: FeralinReactBridge.consentAtKey))
    }

    func testAutoTrackFirstOpenOffSendsIdfaLaterOnce() async throws {
        let rig = makeRig()
        _ = await rig.bridge.initialize(config(extra: ["autoTrackFirstOpen": false]))
        _ = await rig.bridge.setConsent(["analytics": true, "advertising": true])
        XCTAssertFalse(rig.defaults.bool(forKey: FeralinReactBridge.firstOpenKey))
        let first = await rig.bridge.trackFirstOpenIfNeeded(advertisingID: "38400000-8CF0-11BD-B23E-10B96E40000D")
        XCTAssertNotNil(first)
        let repeated = await rig.bridge.trackFirstOpenIfNeeded(advertisingID: "38400000-8CF0-11BD-B23E-10B96E40000D")
        XCTAssertNil(repeated)
        _ = await rig.bridge.flush()
        let event = try XCTUnwrap(rig.transport.events().first { $0["event_name"] as? String == "app_first_open" })
        XCTAssertEqual((event["properties"] as? [String: Any])?["advertising_id"] as? String, "38400000-8cf0-11bd-b23e-10b96e40000d")
    }

    func testEnqueueKeepsCallOrder() async throws {
        let rig = makeRig()
        let bridge = rig.bridge
        _ = await bridge.initialize(config(consent: ["analytics": true]))
        bridge.enqueue { await bridge.setConsent(["analytics": true, "advertising": true]) }
        bridge.enqueue { await bridge.identify("uye-1", userData: ["email": "ayse@example.com"]) }
        bridge.enqueue { _ = await bridge.track("sign_up", properties: nil) }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in bridge.enqueue { done.resume() } }
        _ = await bridge.flush()
        let event = try XCTUnwrap(rig.transport.events().first { $0["event_name"] as? String == "sign_up" })
        XCTAssertNotNil(hashes(event))
    }
}
