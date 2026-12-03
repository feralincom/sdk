// React Native yerel modülü (iOS). JS yüzeyi Android modülüyle (FeralinReactModule.kt) aynıdır; davranış `FeralinReactBridge`
// üzerinden Feralin Swift SDK'sındadır. Promise reddedilmez, hata uygulamaya geçmez. Yöntem kayıtları FeralinReactNative.m içindedir.
// Eski mimaride RCTBridgeModule olarak, Yeni Mimari'de birlikte çalışma (interop) katmanıyla yüklenir (Android modülü gibi).
// Bu dosya React başlıkları gerektirir: Linux'ta derlenmez, Xcode ile derlenir.
#if canImport(React)
import Foundation
import React
#if canImport(UIKit)
import UIKit
#endif

@objc(FeralinReactNative)
final class FeralinReactNative: NSObject {
    /// React Native'in `RCTLinkingManager` bildirimi: AppDelegate açılış adresini ona iletince yayımlanır (`userInfo["url"]`).
    private static let openURLNotification = Notification.Name("RCTOpenURLNotification")

    private let feralin = FeralinReactBridge.shared
    private var linkObserver: NSObjectProtocol?

    /// React köprüsü; açılış seçeneklerini (ilk Universal Link) okumak için React tarafından atanır.
    @objc weak var bridge: RCTBridge?

    @objc static func requiresMainQueueSetup() -> Bool { false }

    deinit {
        if let linkObserver { NotificationCenter.default.removeObserver(linkObserver) }
    }

    // Swift'te `initialize` adı NSObject sınıf yöntemiyle karışmasın diye farklıdır; Objective-C seçicisi JS adını verir.
    @objc(initialize:resolver:rejecter:)
    func start(_ config: NSDictionary, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let map = config as? [String: Any] ?? [:]
        let initialURL = launchURL()
        let feralin = self.feralin
        Task { [weak self] in
            let ready = await feralin.initialize(map)
            if ready, feralin.capturesLinks {
                // JS, uygulama açıldıktan sonra çalıştığı için ilk açılış adresi bildirimi kaçırmış olur.
                if let initialURL { _ = await feralin.handleShortLink(initialURL) }
                self?.observeLinks()
            }
            resolve(ready)
        }
    }

    private func observeLinks() {
        guard linkObserver == nil else { return }
        let feralin = self.feralin
        linkObserver = NotificationCenter.default.addObserver(forName: Self.openURLNotification, object: nil, queue: nil) { notification in
            guard let url = notification.userInfo?["url"] as? String, url.lowercased().hasPrefix("https://") else { return }
            Task { _ = await feralin.handleShortLink(url) }
        }
    }

    /// Uygulamayı açan Universal Link (yalnız https). Özel şemalı adresler Feralin linki değildir, sayılmaz.
    private func launchURL() -> String? {
        // Anahtarlar Objective-C tarafında NSString olduğundan ham değerle okunur.
        guard let options = bridge?.launchOptions else { return nil }
        #if canImport(UIKit)
        if let url = options[UIApplication.LaunchOptionsKey.url.rawValue] as? URL, url.scheme?.lowercased() == "https" { return url.absoluteString }
        if let activities = options[UIApplication.LaunchOptionsKey.userActivityDictionary.rawValue] as? [AnyHashable: Any] {
            for value in activities.values {
                if let activity = value as? NSUserActivity, activity.activityType == NSUserActivityTypeBrowsingWeb, let url = activity.webpageURL {
                    return url.absoluteString
                }
            }
        }
        #endif
        return nil
    }

    @objc(setConsent:)
    func setConsent(_ consent: NSDictionary) {
        let map = consent as? [String: Any]
        let feralin = self.feralin
        feralin.enqueue { await feralin.setConsent(map) }
    }

    @objc
    func optOut() {
        let feralin = self.feralin
        feralin.enqueue { await feralin.optOut() }
    }

    @objc(track:properties:resolver:rejecter:)
    func track(_ name: String, properties: NSDictionary?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let map = properties as? [String: Any]
        let feralin = self.feralin
        feralin.enqueue { resolve(await feralin.track(name, properties: map)) }
    }

    @objc(screen:properties:resolver:rejecter:)
    func screen(_ name: String, properties: NSDictionary?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let map = properties as? [String: Any]
        let feralin = self.feralin
        feralin.enqueue { resolve(await feralin.screen(name, properties: map)) }
    }

    @objc(identify:)
    func identify(_ userID: String) {
        let feralin = self.feralin
        feralin.enqueue { await feralin.identify(userID) }
    }

    @objc(identifyWithUserData:userData:)
    func identifyWithUserData(_ userID: String, userData: NSDictionary) {
        let map = userData as? [String: Any] ?? [:]
        let feralin = self.feralin
        feralin.enqueue { await feralin.identify(userID, userData: map) }
    }

    @objc
    func confirmAdvertisingConsent() {
        let feralin = self.feralin
        feralin.enqueue { await feralin.confirmAdvertisingConsent() }
    }

    @objc(trackFirstOpen:resolver:rejecter:)
    func trackFirstOpen(_ options: NSDictionary, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let advertisingID = options["advertisingId"] as? String
        let feralin = self.feralin
        feralin.enqueue { resolve(await feralin.trackFirstOpenIfNeeded(advertisingID: advertisingID)) }
    }

    @objc
    func reset() {
        let feralin = self.feralin
        feralin.enqueue { await feralin.reset() }
    }

    @objc(flush:rejecter:)
    func flush(_ resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let feralin = self.feralin
        Task { resolve(await feralin.flush()) }
    }

    @objc(getStatus:rejecter:)
    func getStatus(_ resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let feralin = self.feralin
        Task { resolve(await feralin.status()) }
    }

    @objc(consumeDeferredDeepLink:rejecter:)
    func consumeDeferredDeepLink(_ resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let feralin = self.feralin
        Task { resolve(await feralin.consumeDeferredDeepLink()) }
    }

    @objc(handleShortLink:resolver:rejecter:)
    func handleShortLink(_ url: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let feralin = self.feralin
        Task { resolve(await feralin.handleShortLink(url)) }
    }

    @objc(resolveTrackedLink:resolver:rejecter:)
    func resolveTrackedLink(_ url: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let feralin = self.feralin
        Task { resolve(await feralin.resolveTrackedLink(url)) }
    }

    @objc(setPushToken:resolver:rejecter:)
    func setPushToken(_ token: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let feralin = self.feralin
        Task { resolve(await feralin.setPushToken(token)) }
    }

    @objc(trackPushOpen:resolver:rejecter:)
    func trackPushOpen(_ data: NSDictionary, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let map = data as? [String: Any]
        let feralin = self.feralin
        Task { resolve(await feralin.trackPushOpen(map)) }
    }

    @objc(bindInstall:rejecter:)
    func bindInstall(_ resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let feralin = self.feralin
        Task { resolve(await feralin.bindInstall()) }
    }

    @objc(getTrackingAuthorizationStatus:rejecter:)
    func getTrackingAuthorizationStatus(_ resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        resolve(feralin.trackingAuthorizationStatus())
    }

    @objc(updateConversionValue:resolver:rejecter:)
    func updateConversionValue(_ options: NSDictionary, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
        let map = options as? [String: Any]
        let feralin = self.feralin
        Task { resolve(await feralin.updateConversionValue(map)) }
    }
}
#endif
