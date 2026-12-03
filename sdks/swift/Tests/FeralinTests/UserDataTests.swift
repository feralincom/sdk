import Foundation
import XCTest
@testable import Feralin

/// Açık izinli e-posta/telefon özeti (saas-api 0239): ortak vektörler ve izin kapısı.
final class UserDataTests: XCTestCase {
    private let granted = Consent(analytics: true, advertising: true)

    private func sha(_ text: String) -> String { SHA256.hex(SHA256.digest(Array(text.utf8))) }

    /// Depodaki ortak dosya; paket depo dışına kopyalanmışsa `FERALIN_USER_DATA_VECTORS` ile verilir.
    private func vectors() throws -> [String: Any] {
        var path = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { path.deleteLastPathComponent() }
        path.appendPathComponent("packages/sdk-web/test/user-data-vectors.json")
        if let given = ProcessInfo.processInfo.environment["FERALIN_USER_DATA_VECTORS"] { path = URL(fileURLWithPath: given) }
        guard let data = try? Data(contentsOf: path) else { throw XCTSkip("ortak vektör dosyası yok: \(path.path)") }
        return try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func hashes(_ event: [String: Any]) -> [String: String]? {
        (event["properties"] as? [String: Any])?[UserDataHash.property] as? [String: String]
    }

    func testOrtakVektorlerWebVeNodeIleAyni() throws {
        let vectors = try vectors()
        for v in try XCTUnwrap(vectors["emails"] as? [[String: Any]]) {
            let input = try XCTUnwrap(v["input"] as? String)
            let email = v["em"] as? String
            XCTAssertEqual(UserDataHash.normalizeEmail(input), email, input)
            var expected = email.map { ["em": sha($0)] }
            if let google = v["em_google"] as? String { expected?["em_google"] = sha(google) }
            XCTAssertEqual(UserDataHash.hash(UserData(email: input)), expected, input)
        }
        for v in try XCTUnwrap(vectors["phones"] as? [[String: Any]]) {
            let input = try XCTUnwrap(v["input"] as? String)
            let phone = v["ph"] as? String
            XCTAssertEqual(UserDataHash.normalizePhone(input), phone, input)
            let expected = phone.map { ["ph": sha($0), "ph_digits": sha(String($0.dropFirst()))] }
            XCTAssertEqual(UserDataHash.hash(UserData(phone: input)), expected, input)
        }
        for v in try XCTUnwrap(vectors["digests"] as? [[String: Any]]) {
            let text = try XCTUnwrap(v["text"] as? String)
            XCTAssertEqual(UserDataHash.sha256(text), v["sha256"] as? String)
            XCTAssertEqual(sha(text), v["sha256"] as? String)
        }
    }

    func testOzetYalnizReklamIzniyleGiderVeDuzDegerGitmez() async throws {
        let transport = FakeTransport()
        let client = try makeClient(transport: transport, consent: granted)
        let data = UserData(email: "Ayse@Example.com", phone: "+90 555 111 22 33")
        try await client.identify("uye-1", userData: data)
        let returned = try await client.track("sign_up", properties: ["plan": "pro", "fr_user_data": "duz@example.com"])
        try await client.track("fr_flag_exposure", properties: ["flag_key": "x"])
        try await client.track("other", userID: "baska-uye")
        _ = try await client.flush()
        XCTAssertEqual(returned?.properties, ["plan": "pro"])
        let events = try transport.events(0)
        XCTAssertEqual(hashes(events[0]), ["em": sha("ayse@example.com"), "ph": sha("+905551112233"), "ph_digits": sha("905551112233")])
        XCTAssertNil(hashes(events[1]))
        XCTAssertNil(hashes(events[2]))
        var dump = String(decoding: transport.request(0).body, as: UTF8.self) + "\(data)" + String(reflecting: data)
        Swift.dump(data, to: &dump)
        for secret in ["ayse@example.com", "Ayse@", "555 111", "5551112233", "duz@example.com"] { XCTAssertFalse(dump.contains(secret), secret) }
    }

    func testIzinYokkenUretilmezSonradanGelenIzindeYenidenCagrilir() async throws {
        let transport = FakeTransport()
        let client = try makeClient(transport: transport, consent: Consent(analytics: true))
        try await client.identify("uye-2", userData: UserData(email: "veli@example.com"))
        try await client.track("sign_up")
        await client.setConsent(granted)
        try await client.track("login")
        try await client.identify("uye-2", userData: UserData(email: "veli@example.com"))
        try await client.track("again")
        _ = try await client.flush()
        let events = try transport.events(0)
        XCTAssertNil(hashes(events[0]))
        XCTAssertNil(hashes(events[1]))
        XCTAssertEqual(hashes(events[2]), ["em": sha("veli@example.com")])
    }

    func testIzinGeriCekilinceBellekVeDisktenSilinir() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("feralin-ud-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let transport = FakeTransport()
        let client = try makeClient(transport: transport, consent: granted, storageDirectory: directory)
        try await client.identify("uye-3", userData: UserData(email: "kemal@example.com", phone: "+905551112233"))
        try await client.track("only_hash")
        try await client.track("sign_up", properties: ["plan": "pro", "adet": 3])
        XCTAssertTrue(try diskText(directory).contains("fr_user_data"))
        await client.setConsent(Consent(analytics: true))
        XCTAssertFalse(try diskText(directory).contains("fr_user_data"))
        await client.setConsent(granted)
        try await client.track("login")
        _ = try await client.flush()
        let events = try transport.events(0)
        XCTAssertEqual(events.count, 3)
        for event in events { XCTAssertNil(hashes(event)) }
        XCTAssertEqual((events[1]["properties"] as? [String: Any])?["plan"] as? String, "pro")
    }

    func testOncekiOturumdanKalanOzetIzinsizAcilistaSilinir() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("feralin-ud-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let first = try makeClient(transport: FakeTransport(), consent: granted, storageDirectory: directory)
        try await first.identify("uye-4", userData: UserData(email: "deniz@example.com"))
        try await first.track("sign_up")
        XCTAssertTrue(try diskText(directory).contains("fr_user_data"))
        let transport = FakeTransport()
        let second = try makeClient(transport: transport, consent: Consent(analytics: true), storageDirectory: directory)
        XCTAssertFalse(try diskText(directory).contains("fr_user_data"))
        _ = try await second.flush()
        XCTAssertNil(hashes(try transport.events(0)[0]))
    }

    func testKullaniciDegisinceVeCikistaSilinir() async throws {
        let transport = FakeTransport()
        let client = try makeClient(transport: transport, consent: granted)
        try await client.identify("uye-5", userData: UserData(email: "deniz@example.com"))
        try await client.identify("uye-5")
        try await client.track("same_user")
        try await client.identify("uye-6")
        try await client.track("other_user")
        try await client.identify("uye-6", userData: UserData(email: "deniz@example.com"))
        try await client.identify("uye-6", userData: UserData(email: "gecersiz"))
        try await client.track("invalid_value")
        try await client.identify("uye-6", userData: UserData(email: "deniz@example.com"))
        await client.reset()
        try await client.track("after_reset")
        _ = try await client.flush()
        let events = try transport.events(0)
        XCTAssertNotNil(hashes(events[0]))
        for event in events.dropFirst() { XCTAssertNil(hashes(event)) }
    }

    func testCocukKipiAttReddiVeSuresiDolanIzin() async throws {
        let child = FakeTransport()
        let childClient = try makeClient(transport: child, consent: granted, childDirected: true)
        try await childClient.identify("uye-7", userData: UserData(email: "cocuk@example.com"))
        try await childClient.track("child_event")
        _ = try await childClient.flush()
        XCTAssertNil(hashes(try child.events(0)[0]))

        // ATT, olay kuyruktayken reddedilirse özet gönderimden önce silinir.
        let status = StatusBox(.authorized)
        let att = FakeTransport()
        let attClient = try makeClient(transport: att, consent: granted, trackingStatus: { status.value })
        try await attClient.identify("uye-8", userData: UserData(email: "att@example.com"))
        try await attClient.track("att_event")
        status.value = .denied
        _ = try await attClient.flush()
        XCTAssertNil(hashes(try att.events(0)[0]))

        let expired = FakeTransport()
        let expiredClient = try makeClient(transport: expired, consent: granted, consentMaxAgeDays: 1, advertisingConsentGrantedAt: Date().addingTimeInterval(-3 * 86_400))
        try await expiredClient.identify("uye-9", userData: UserData(email: "sure@example.com"))
        try await expiredClient.track("expired_event")
        _ = try await expiredClient.flush()
        XCTAssertNil(hashes(try expired.events(0)[0]))
    }

    private func diskText(_ directory: URL) throws -> String {
        try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
            .compactMap { try? String(contentsOf: $0, encoding: .utf8) }.joined()
    }

    private final class StatusBox: @unchecked Sendable {
        var value: TrackingAuthorizationStatus
        init(_ value: TrackingAuthorizationStatus) { self.value = value }
    }
}
