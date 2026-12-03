<!-- GENERATED: scripts/sdk-dry-run/docs.mjs (elle düzenlemeyin; sdks/capabilities.yaml ve SDK README'sinden üretilir) -->

# React Native: kurulum ve durum

> Bu belge `sdks/capabilities.yaml` ve `sdks/react-native/README.md` dosyalarından üretilir. Durumlar yalnız gerçekten koşulmuş testlere dayanır; `PASS` yerel kanıttır, registry yayını ve Super Admin kanıtı ayrı halkalardır.

## Özet

| Alan | Değer |
|---|---|
| Dil | TypeScript, Kotlin, Swift |
| Paket | `@feralin/react-native` |
| Sürüm | 0.4.0 |
| Yaşam döngüsü | INSTALL_VERIFIED |
| Kaynak dizin | `sdks/react-native` |
| Registry | npm: **PUBLISHED** (sonraki adım: iOS modülü 0.4.0 ile yayımlandı ama Mac'te derlenmedi (docs/MAC_GOREVLERI.md M25 açık; hata çıkarsa düzeltme yeni sürümle); her paket için npm trusted publishing (OIDC); npm 2FA'yı atlayan anahtarla doğrudan yayını Ocak 2027'de kapatıyor; Android çekirdeği Maven Central'da ayrıca yayımlanmadı (npm paketinde android/maven-repo ile gelir)) |
| Derleme | `npm --prefix sdks/react-native run build` |
| Test | `npm --prefix sdks/react-native test` |

## Kurulum

```bash
npm install @feralin/react-native
```

```bash
cd ios && pod install   # iOS modülü 0.4.0 ve sonrasındadır; npm'deki 0.3.0 yalnız Android'dir
```

## İlk kullanım

```ts
import Feralin from "@feralin/react-native";

await Feralin.initialize({
  projectKey: "pk_live_...", // yalnız x-feralin-project-key başlığında taşınır
  collectUrl: "https://collect.example.com",
  consent: kayitliKarar, // karar yoksa vermeyin
});

Feralin.setConsent({ analytics: true, advertising: false });
const eventId = await Feralin.track("purchase", { amount: 10.5 });
await Feralin.screen("home");
Feralin.identify("kullanici_42"); // PII vermeyin
const result = await Feralin.flush(); // { sent, accepted, rejected, status, batchId }
Feralin.reset(); // çıkış
```

```ts
Feralin.identify("kullanici_42", { email: girisEpostasi, phone: "+905551112233" });
```

```ts
await Feralin.initialize({
  projectKey: "pk_live_...",
  collectUrl: "https://collect.example.com",
  childDirected: false, // true: reklam ölçümü ve kişiselleştirme izni her zaman kapalı
  consentMaxAgeDays: 180, // reklam ölçümü izninin geçerlilik süresi (gün)
  collectAdvertisingId: false, // Android: Google reklam kimliği, ilk açılışta yalnız izinle bir kez
  autoTrackFirstOpen: true, // iOS: false ise ilk açılışı ATT sonucundan sonra siz gönderirsiniz
});
```

## Yetenekler

| Yetenek | Durum |
|---|---|
| event | SUPPORTED (Android emülatörde doğrulandı; iOS modülü yazıldı, Mac'te derlenmedi ve olay alındısı yok; oyun olayı yöntemleri trackLevelStart/Complete/Fail, trackEconomySource/Sink, trackRewardedAdShown/Complete, trackIapOfferShown/Initiated JS birim testli, emülatörde ayrıca koşulmadı) |
| batch | PARTIAL (Android kalıcı kuyruk, olay gövdeleri Keystore ile şifreli (#10 çekirdeği, birim testli; cihazda sınanmadı); JS tarafında kuyruk yok; iOS'ta Swift çekirdeğinin kalıcı kuyruğu, cihazda sınanmadı) |
| consent | SUPPORTED (Android doğrulandı; iOS'ta Swift çekirdeğinin izin kapısı ve ATT daraltması, köprü Linux'ta birim testli, cihazda sınanmadı) |
| identity | PARTIAL (identify, açık izinli e-posta/telefon özeti (fr_user_data; yalnız reklam ölçümü izniyle, düz değer kuyruğa girmez; Web ve Node ile ortak vektörler), reset, group, setUserProperties; iOS köprüsü yazıldı, Mac'te derlenmedi; iOS'ta anonymousId yok; group ve setUserProperties `fr_group` ve `fr_user_properties` olayıdır, toplayıcı yalnız projenin izin listesindeki anahtarları saklar ve ClickHouse kimlik projeksiyonuna yazar; birim testli) |
| attribution | PARTIAL (#10 çekirdeği, gerçek Play tıklamasıyla sınanmadı; iOS'ta `bindInstall` (AdServices token), `getTrackingAuthorizationStatus` (ATT yalnız okunur, IDFA okunmaz) ve `updateConversionValue` / `skan` (SKAdNetwork, AdAttributionKit) Swift çekirdeğine köprülendi, sahte taşımayla Linux'ta birim testli, cihazda sınanmadı; web → App Store → kurulum için kesin tekil atıf iddia edilmez, parmak izi yok; Android'de `bindInstall` `unsupported`) |
| deeplink | PARTIAL (Android App Links ve ertelenmiş yol teslimi, gerçek Play kurulumuyla sınanmadı; iOS'ta Universal Link ve Fera Fly kısa linki RCTLinkingManager bildiriminden otomatik yakalanır, ertelenmiş bağlantı yalnız sunucudaki kesin kanıttan gelir (yoksa `none`), Universal Link cihazda sınanmadı; ESP tıklama izleme adresi `resolveTrackedLink` iki platformda; push `setPushToken` ve `trackPushOpen` iki platformda, birim testli) |
| revenue | PARTIAL (trackRevenue → feralin_purchase istemci beyanı, Android ve Flutter ile aynı kurallar; iOS'ta ayrıca `captureStoreKitTransactions` ile StoreKit 2 yakalama (Swift çekirdeği; StoreKitCapture.swift hiç derlenmedi, sandbox'ta sınanmadı); verified yalnız sunucuda, makbuz doğrulayıcı BLOCKED_EXTERNAL; trackAdRevenue → fr_ad_revenue (revenue_micros, ayrı gelir sınıfı: istemci beyanı, sunucuda ESTIMATED, reklam ağı mutabakatı BLOCKED_EXTERNAL), JS birim testli) |
| error | PARTIAL (captureError ve captureUncaughtErrors → fr_error: ErrorUtils genel işleyicisi ve işlenmemiş Promise reddi, yığın çerçeve parmak izi, örnekleme ve sınır, JS birim testli; emülatörde koşulmadı; yerel çökme ve ANR yok, sembolleştirme yok, ölümcül hatada olay kuyruğa yetişmeyebilir) |
| replay | N/A |
| tracing | PLANNED |

## Doğrulama zinciri

| Halka | Durum | Not |
|---|---|---|
| source | PASS | JS yüzeyi, Android köprüsü ve iOS yerel modülü yazıldı (26 Kasım 2026, 0.4.0): ios/Bridge/FeralinReactBridge.swift (React'ten bağımsız çekirdek, Feralin Swift SDK'sını sarar), ios/Module/FeralinReactNative.swift ve .m (RCTBridgeModule; Yeni Mimari'de interop katmanı, codegen TurboModule spesifikasyonu yok), feralin-react-native.podspec; Swift çekirdeği npm pack sırasında ios/Feralin altına kopyalanır. |
| build | PARTIAL | Android köprüsü assembleRelease ve 26 Kasım 2026'da yeni yöntemlerle compileDebugKotlin geçti. iOS: köprü çekirdeği Feralin Swift SDK'sıyla Linux'ta (WSL, Swift 6.4.2) uyarısız derlendi (bash sdks/react-native/scripts/check-ios-bridge.sh); React başlıkları isteyen ios/Module, podspec ve pod install Mac'te DERLENMEDİ (macOS ve Xcode gerekir: docs/MAC_GOREVLERI.md M25). |
| test | PASS | JS birim testi 49/49 (iOS dalları sahte yerel modülle; TS NativeBridge, Android @ReactMethod ve iOS RCT_EXTERN_METHOD listeleri ile Swift seçicileri karşılaştırılır), Kotlin eşleme testi (testDebugUnitTest), iOS köprü çekirdeği 19 XCTest Linux'ta (sahte taşıma: ilk açılış, izin, kısa link tekilleştirme, ertelenmiş bağlantı, push, AdServices, dönüşüm değeri). iOS simülatöründe ve cihazda test yok. |
| registry | PASS | npm'de yayımlandı: @feralin/react-native@0.4.0 (3 Aralık 2026, git 8ce23f90, aşamalı yayın: npm stage publish ve site sahibinin Staged Packages onayı; registry geri okuması: latest 0.4.0, shasum 5bba94ce8b770ae3f4d1090fc69e725b9faf4c7f, dist.integrity yerel paketle aynı). iOS modülü paketin içindedir, Mac'te derlenmeden yayımlandı (M25 açık). Önceki: @feralin/react-native@0.3.0 (19 Kasım 2026, git 9a19d60d, B yolu, npm 2FA tarayıcı onayıyla; registry geri okuması: latest 0.3.0, dist.integrity yerel paketle aynı). Önceki: @feralin/react-native@0.2.0 (17 Kasım 2026, git b1a7d127, org @feralin; ilk yayın site sahibinin tek onayıyla, docs/sdk/npm-yayin-adimlari.md B yolu; RELEASE_CANDIDATE dört göz koşulu bu yayında aranmadı). Registry'den geri okuma: latest 0.2.0, dist.integrity sha512-om4n5YvDmcdZ… yerel kuru koşu paketinin özetiyle birebir aynı, sahip org @feralin. npm ilk yayında 2 dosyalık 0.0.0-stage yer tutucu sürümünü de oluşturdu; Feralin yayını değildir. |
| clean_install | PASS | Yalnız Android için geçerlidir; iOS'ta pod install ile temiz kurulum yapılmadı (Mac, M25). npm pack çıktısı temiz React Native 0.87.1 projesine kuruldu, release APK derlendi. Registry'den temiz kurulum (0.4.0, 3 Aralık 2026): FERALIN_E2E_FROM_REGISTRY=1 node sdks/react-native/scripts/e2e-emulator.mjs: boş projeye @feralin/react-native@0.4.0 npmjs.org'dan kuruldu (resolved https://registry.npmjs.org/@feralin/react-native/-/react-native-0.4.0.tgz, özet registry'deki dist.integrity ile aynı), release APK derlendi. Önceki koşu: FERALIN_E2E_FROM_REGISTRY=1 node sdks/react-native/scripts/e2e-emulator.mjs (17 Kasım 2026): @react-native-community/cli init ile boş React Native 0.87.1 projesine @feralin/react-native@0.2.0 npmjs.org'dan kuruldu (resolved https://registry.npmjs.org/@feralin/react-native/-/react-native-0.2.0.tgz, kilit dosyasındaki sürüm ve özet registry'deki dist.integrity ile aynı), pakette gelen android/maven-repo ile release APK (x86_64) derlendi. |
| event_receipt | PASS | Yalnız Android: iOS modülünden gerçek toplayıcıya olay alındısı yok (simülatör ve cihaz Mac ister, M25). Emülatörde gerçek JS → köprü → çekirdek → collect: izin, reklam izni, opt-out, çevrimdışı flush. Gerçek cihaz SDK-R07 BLOCKED_EXTERNAL. Registry'den kurulan @feralin/react-native@0.4.0 ile (3 Aralık 2026, API 36 emülatör): izinsiz ve opt-out sonrası olay yok, reklam izni varken 202, ağ kesikken kuyrukta 1 olay, ağ gelince boşaldı; outbox'ta 8 satır denetimi, ClickHouse'ta 3 olay tam bir kez (events FINAL, uniqExact 3, sdk_version 0.4.0, REAL_VERIFIED). Önceki: 0.2.0 ile (17 Kasım 2026, API 36 emülatör, SDK_E2E_CLICKHOUSE_URL ile): izinsiz ve opt-out sonrası olay yok, reklam izni varken 202, ağ kesikken kuyrukta 1 olay, ağ gelince boşaldı; outbox'ta 8 satır, collect worker sonrası ClickHouse'ta 3 olay tam bir kez (events FINAL, uniqExact 3; platform react_native, sdk_name @feralin/react-native 0.2.0, provenance REAL_VERIFIED). |
| documentation | PASS | docs/sdk/react-native.md: kurulum ve kullanım kod blokları README'den, yetenek ve zincir durumu yetenek dosyasından üretilir (scripts/sdk-dry-run/docs.mjs); registry yayını ve Super Admin kanıtı ayrı halkadır. |
| super_admin_proof | NOT_STARTED |  |
