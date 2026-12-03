# @feralin/react-native

React Native SDK. JS yüzeyi doğrulama yapar; davranışın tamamı yerel çekirdeklerdedir: Android'de `sdks/android` (kalıcı kuyruk, izin, idempotency, geri çekilme, Play Install Referrer, App Links), iOS'ta `sdks/swift` (kalıcı kuyruk, izin, ATT, Universal Link, AdServices, SKAdNetwork / AdAttributionKit, StoreKit 2). Android'de olaylar `platform=react_native`, iOS'ta Swift çekirdeğinin yazdığı `platform=ios` ile gider; ikisinde de `sdk.name` `@feralin/react-native` olur.

## Durum

| Konu | Durum |
|---|---|
| JS birim testleri, Kotlin eşleme testi, köprü `assembleRelease` | Geçiyor |
| `npm pack` temiz kurulum, emülatörde gerçek olay (izin, opt-out, çevrimdışı flush) | `scripts/e2e-emulator.mjs` ile doğrulandı, React Native 0.87.1, API 36 |
| iOS yerel modülü (`ios/`, 0.4.0) | Kaynak yazıldı. React'ten bağımsız Swift çekirdeği (`ios/Bridge/FeralinReactBridge.swift`) Feralin Swift SDK'sıyla Linux'ta (Swift 6.4.2) derlendi, 19 XCTest geçti (`scripts/check-ios-bridge.sh`). React'e bağlı katman (`ios/Module`), podspec ve `pod install` **Mac'te derlenmedi**; cihazda olay alındısı, Universal Link, StoreKit ve SKAN sınanmadı (`docs/MAC_GOREVLERI.md` M9 ve M25) |
| Gerçek cihaz (SDK-R07) | `BLOCKED_EXTERNAL`: fiziksel cihaz gerekir |
| npm yayını | npm'de yayımlandı: `@feralin/react-native@0.3.0` (19 Kasım 2026; önceki `0.2.0` 17 Kasım 2026, `@feralin` organizasyonu); sürüm ve özet registry'den geri okundu. `0.4.0` (iOS modülü, push ve ESP linki çağrıları) **yayımlanmadı**: yayımlı `0.3.0` yalnız Android'dir |
| Maven Central yayını | `BLOCKED_EXTERNAL`: `com.feralin` namespace gerekir, yayın yapılmadı |

Maven Central yayını olmadığından Android çekirdeği npm paketi içindeki yerel Maven deposundan (`android/maven-repo`) çözülür. Swift çekirdeği de CocoaPods'ta ayrıca yayımlanmadığı için kaynak olarak pakete kopyalanır (`ios/Feralin`) ve köprüyle aynı pod modülünde derlenir. İkisi de `npm pack` sırasında üretilir (`scripts/prepack.mjs`).

## Kurulum

```bash
npm install @feralin/react-native
```

Autolinking Android köprüsünü ve iOS pod'unu (`feralin-react-native.podspec`) bağlar. iOS'ta ardından:

```bash
cd ios && pod install   # iOS modülü 0.4.0 ve sonrasındadır; npm'deki 0.3.0 yalnız Android'dir
```

iOS alt sınırı 14.0'dır (Swift çekirdeğiyle aynı); React Native'in kendi alt sınırı daha yüksekse o geçerlidir. Modül eski mimaride `RCTBridgeModule` olarak, Yeni Mimari'de birlikte çalışma (interop) katmanıyla yüklenir. Expo'da yönetilen iş akışında `expo prebuild` sonrası aynı pod bağlanır; pakette Expo config plugin yoktur (aşağıdaki Info.plist ve Associated Domains ayarları elle ya da kendi plugin'inizle yapılır).

### iOS proje ayarları (uygulamada)

- **Universal Link:** Xcode'da *Signing & Capabilities → Associated Domains* altına `applinks:marka.fera.fly` (ve varsa markalı alanınız). `AppDelegate`, React Native'in olağan `RCTLinkingManager` yönlendirmesini (`application(_:continue:restorationHandler:)` ve `application(_:open:options:)`) içermelidir; modül açılışları bu bildirimden kendisi yakalar (`autoCaptureDeepLinks`, varsayılan açık).
- **ATT:** SDK izin penceresi açmaz ve IDFA okumaz. Reklam ölçümü kullanacaksanız `Info.plist` içine `NSUserTrackingUsageDescription` ekleyip pencereyi kendiniz gösterirsiniz; durum `authorized` değilken `consent.advertising` verilmiş olsa da reklam verisi çıkmaz.
- **Push:** APNs kaydı ve bildirim işleyicisi uygulamanındır (ör. `@react-native-firebase/messaging`, `react-native-notifications`); belirteci ve açılışı aşağıdaki çağrılarla bildirirsiniz.
- **Gizlilik bildirimi:** `PrivacyInfo.xcprivacy` pod'un kaynak paketiyle gelir.

## Kullanım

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

Hiçbir metot fırlatmaz, Promise reddedilmez. `sk_` anahtar reddedilir ve SDK kapalı kalır. İzin kuralları Android SDK ile aynıdır (`sdks/android/README.md`): karar yoksa olay üretilmez, `fr_click` ve `utm_*` yalnız `advertising === true` iken gider.

### E-posta ve telefon özeti (reklam ağı eşleşmesi)

```ts
Feralin.identify("kullanici_42", { email: girisEpostasi, phone: "+905551112233" });
```

Değer cihazda normalize edilir, SHA-256 ile özetlenir ve atılır: kuyruğa, diske, loga ve ağa düz değer yazılmaz. Özet yalnız reklam ölçümü izni açıkken üretilir ve `fr_` sistem olayları dışındaki olaylara `fr_user_data` olarak eklenir. İzin yoksa ya da çocuk kipi açıksa hiçbir şey üretilmez; izin sonradan verilirse çağrıyı yineleyin. Kullanıcı değişince, izin geri çekilince ve çıkışta özet silinir. Telefonu ülke koduyla (`+90…`) verin. Özeti yerel çekirdek üretir; JS tarafı değeri saklamaz. Toplayıcı özeti olay deposuna yazmaz; yalnız panelde açık bir reklam ağı dönüşüm hedefi varsa kullanır. Kurallar Web ve Node SDK ile aynıdır. Cihazda denenmedi.

### Çocuk kipi, izin süresi ve reklam kimliği (0.4.0)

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

Süre dolunca `getStatus().advertisingConsentExpired` true olur; kullanıcı yeniden onaylayınca `Feralin.confirmAdvertisingConsent()` çağırın. Android'de reklam kimliği için uygulama `play-services-ads-identifier` kütüphanesini ve `AD_ID` iznini ekler. iOS'ta SDK AdSupport'a bağlanmaz: `autoTrackFirstOpen: false` verip ATT izninden sonra `Feralin.trackFirstOpen({ advertisingId: idfa })` çağırın. Cihazda denenmedi.

## Fera Fly kısa linkleri

App Link ya da Universal Link doğrudan açıldığında (`https://fera.fly/kod`, `https://marka.fera.fly/kod`) yerel çekirdek linki yönlendiriciden çözümler: derin yol, UTM ve reklam izni varsa tıklama kimliği `deep_link_opened` olayına eklenir. Otomatik yakalama açıkken bu kendiliğinden olur; gidilecek yolu almak için:

```ts
const open = await Feralin.handleShortLink(url); // { destination: "/urun/42", linkCode: "kampanya", hasClickId: true }
```

Markalı alan: `Feralin.initialize({ ..., shortLinkHosts: ["fera.fly", "go.marka.com"] })`. Analitik izni yoksa olay üretilmez. iOS'ta modül açılışı kendisi saydıktan sonra aynı adresle 10 saniye içinde yapılan `handleShortLink` çağrısı açılışı ikinci kez saymaz, yalnız yolu verir.

### E-posta tıklama izleme adresleri (ESP)

SendGrid, Iterable, Braze, Klaviyo gibi sağlayıcılar e-postadaki kısa linki kendi tıklama alanına sarar; uygulama bu sarılı adresle açılır. Önce çözün, sonra olağan akışa verin:

```ts
const resolved = await Feralin.resolveTrackedLink(url); // çözülemezse url aynen döner
const open = await Feralin.handleShortLink(resolved);
```

Yönlendirmeler izlenmeden en çok dört adım okunur, yalnız `https` izlenir. İzin ve `initialize` gerektirmez, olay üretmez. ESP tıklamayı bu istekle kaydeder.

## Ertelenmiş derin bağlantı

```ts
const link = await Feralin.consumeDeferredDeepLink();
if (link.status === "delivered") navigate(link.path);
```

Attribution açık link (`deep_link_path`) ve reklam ölçümü izni gerekir (`consent_required`). Yol olaya yazılmaz; dışarıdan gelen veridir, kendi yönlendirme tablonuzla eşleştirin. Android'de Play Install Referrer'dan gelir; gerçek Play kurulumuyla sınanmadı.

**iOS:** App Store parametreyi kuruluma taşımaz ve parmak iziyle eşleştirme yasaktır; web → App Store → kurulum zincirinde kesin tekil atıf **iddia edilmez**. Karar yalnız sunucudaki kesin kanıttan gelir (kurulum kimliğine bağlı tıklama, Apple Ads için AdServices token'ı); kanıt yoksa sonuç `none` olur. `Feralin.initialize({ ..., attribution: { apiUrl, projectId } })` gerekir (`not_configured`), ATT izni yoksa `consent_required` döner; `pending` karar henüz yazılmadı demektir (sonraki açılışta yeniden sorulabilir), `failed` ağ ya da sunucu hatasıdır. Teslim kurulum başına bir kezdir.

## Push belirteci ve push açılışı

```ts
await Feralin.setPushToken(token);            // Android: FCM kayıt belirteci; iOS: APNs cihaz belirtecinin onaltılı yazımı
if (Feralin.isUninstallCheck(message.data)) return; // Feralin'in sessiz kaldırma ölçümü bildirimi: hiçbir şey göstermeyin
await Feralin.trackPushOpen(message.data);    // kullanıcı bildirime dokununca
```

`setPushToken` `fr_push_token` olayıdır (kaldırma ölçümü): belirteç olay deposuna yazılmaz, panelde kaldırma ölçümü açık değilse sunucu saklamaz; aynı belirteç süreçte bir kez gider. `trackPushOpen` `fr_push_open` olayıdır: bildirim verisinden yalnız `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content` ve `fr_push_id` okunur; başlık, gövde ve öteki veri gitmez, kampanya bilgisi yoksa `utm_medium=push` yazılır. iOS'ta FCM belirteci değil APNs belirteci verilmelidir (`messaging().getAPNSToken()` gibi).

## iOS: ATT, SKAdNetwork / AdAttributionKit, StoreKit 2

```ts
const att = await Feralin.getTrackingAuthorizationStatus(); // not_determined | restricted | denied | authorized | unavailable (Android)
const result = await Feralin.updateConversionValue({ fine: 12, coarse: "high", lock: false });
// { adAttributionKit: "called", skAdNetwork: "called" }  — Android'de ikisi de "not_supported"

await Feralin.initialize({
  ...,
  attribution: { apiUrl: "https://api.example.com", projectId: "prj_..." },
  skan: true,                        // panelde tanımlı SKAN şemasına göre olayları dönüşüm değerine çevirir
  captureStoreKitTransactions: true, // Transaction.updates → feralin_purchase (iOS 15+)
});
```

- **ATT:** yalnız okunur. SDK pencere açmaz, IDFA okumaz ve göndermez.
- **Dönüşüm değeri:** `fine` 0-63. SKAdNetwork iOS 16.1, AdAttributionKit iOS 17.4 ister (`not_supported`). Reklam ölçümü izni ya da ATT izni yoksa çağrı yapılmaz (`skipped_no_consent`). `called` yalnız çağrının hatasız döndüğünü söyler; atıf gerçekleştiği anlamına gelmez.
- **StoreKit 2:** dinleyici yalnız Apple'ın doğruladığı işlemleri gönderir, işlemi `finish()` etmez; iade, aile paylaşımı ve üst aboneliğe geçiş gelir sayılmaz. Uygulama içinde tamamladığınız satın almayı `trackRevenue` ile bildirin. Android'de karşılığı yoktur (Play Billing otomatik yakalanmaz).
- **İlk açılış:** Android çekirdeği gibi iOS köprüsü de `app_first_open` olayını analitik izni varken kurulum başına bir kez kendisi gönderir (kurulum kaynağı, simülatör işareti ile).
- **Android'e özgü olanlar iOS'ta etkisizdir:** `metaAppId` (Meta Install Referrer), Play Install Referrer, Huawei AppGallery yönlendiricisi, `install_store` Android listesi.
- **Durum:** `getStatus().anonymousId` iOS'ta `null`dır (Swift çekirdeği anonim kimlik tutmaz); kurulum kimliği yalnız reklam ölçümü izniyle `bindInstall()` üzerinden verilir.

## Gelir, grup ve kullanıcı özellikleri

```ts
await Feralin.trackRevenue({ transactionId: "ord_1", amountMinor: 4999, currency: "TRY", purchaseType: "subscription_start" });
await Feralin.group("acme", { plan: "pro" });            // fr_group olayı, group_id ≤128
await Feralin.setUserProperties({ tier: "gold" });       // fr_user_properties olayı
```

`trackRevenue` kuralları Android ve Flutter SDK'larıyla aynıdır (`feralin_purchase`, tutar küçük birimde güvenli tam sayı, ISO 4217 para birimi, iptalde 0, `verified` ve makbuz türevi özellikler düşürülür); sözleşme dışı girdide `null` döner. `group` ve `setUserProperties` sunucuda ayrı profil deposuna yazmaz, olay olarak saklanır; PII vermeyin.

## Oyun olayları, reklam geliri ve hata (X4)

Sözleşme Android, Flutter ve Unity ile birebir aynıdır (`packages/schemas/utp/v1/event.schema.json`, `game-events.md`). Doğrulama JS'te yapılır; sözleşme dışı girdide `null` döner ve olay üretilmez. Davranış (kuyruk, izin kapısı, gönderim) Android çekirdeğindedir.

```ts
await Feralin.trackLevelStart("1-3", { attempt: 2 });
await Feralin.trackLevelComplete("1-3", { score: 900, durationMs: 41000 });
await Feralin.trackLevelFail("1-3", { failReason: "timeout" });
await Feralin.trackEconomySource("gold", 50, { reason: "quest" });   // sanal para, gerçek gelir değil
await Feralin.trackRewardedAdComplete("daily", { rewardAmount: 10, rewardCurrency: "gold" });
await Feralin.trackAdRevenue({ network: "admob", adFormat: "rewarded", revenueMicros: 12500, currency: "USD" });

Feralin.captureUncaughtErrors({ sampleRate: 1 });   // ErrorUtils + işlenmemiş Promise reddi
await Feralin.captureError(error);                  // try/catch ile yakalanan hata
```

- **Reklam geliri:** `fr_ad_revenue`, `revenue_micros` para biriminin milyonda biri ve tam sayıdır. Satın alma gelirine (`trackRevenue`) ve reklam harcamasına karışmaz; istemci beyanıdır, sunucuda ESTIMATED kalır, reklam ağı mutabakatı `BLOCKED_EXTERNAL`.
- **Hata:** `fr_error` olarak gider. Gider: hata türü adı, temizlenmiş mesaj (e-posta, URL, UUID, uzun sayı ve belirteç çıkarılır, 200 karakter), normalize çerçevelerin özeti `fingerprint` (satır, sütun ve dizin gitmez), `top_frame`, `app_version` (`FeralinConfig.appVersion`, yalnız JS tarafında). Ham yığın izi gitmez. Süreç başına en çok 20 olay, aynı parmak izi için 3. `captureUncaughtErrors` mevcut `ErrorUtils` işleyicisini korur ve çağırmaya devam eder; işlenmemiş Promise reddi yalnız yayın derlemesinde varsayılan açıktır (geliştirmede React Native'in kendi uyarısının yerine geçeceği için `promiseRejections: true` ile açılır).
- **Sınırlar:** Yerel (native) çökme ve ANR yakalanmaz; sembolleştirme yoktur (Hermes paketindeki adlar olduğu gibi gider); ölümcül JS hatasında olay, uygulama kapanmadan kuyruğa yetişmeyebilir. Birim testlidir (`test/signals.test.mjs`); emülatörde ayrıca koşulmadı.

## Kurulum kimliği bağlama (iOS, ADR-0007)

`Feralin.bindInstall()` iOS'ta AdServices token'ını gönderir ve kurulum kimliğini döndürür: `{ status: "received", installId }`. `attribution` yapılandırması gerekir (`not_configured`); reklam ölçümü izni ya da ATT izni yoksa `skipped_no_consent` döner ve kimlik üretilmez. Token Apple Ads kanıtıdır, başka kaynaklar için atıf kanıtı değildir. Android'de (Play Install Referrer yolu kullanılır) `{ status: "unsupported", installId: null }` döner. Kimlik gelince kendi sunucunuza iletin; sunucu gizli API anahtarıyla `account-links` ucunu çağırır.

## Kuyruk şifrelemesi

JS tarafında kuyruk yoktur. Android'de kuyruk çekirdektedir ve olay gövdeleri Android Keystore anahtarıyla şifrelenir (`sdks/android/README.md`). iOS'ta kuyruk Swift çekirdeğinin Uygulama Destek dizinindeki kalıcı deposundadır (`sdks/swift/README.md`).

## Bilinçli eksikler

Yerel çökme ve ANR yakalama, OTel, Expo config plugin. Köprü iki platformda da Yeni Mimari'de birlikte çalışma (interop) katmanıyla yüklenir; codegen TurboModule spesifikasyonu yoktur (codegen iki platformu birlikte dönüştürmeyi ve cihazda doğrulamayı gerektirir; Mac ve emülatör doğrulamasıyla birlikte yapılacak). JS yüzeyi olay yayımlamadığı için `RCTEventEmitter` kullanılmaz.

## Geliştirme

Paket pnpm çalışma alanı dışındadır: `react-native` eş bağımlılığı `auto-install-peers` ile kilit dosyasına 1400 satırdan fazla ekliyordu.

```bash
npm --prefix sdks/react-native run build
npm --prefix sdks/react-native test
sdks/android/gradlew -p sdks/react-native/android testDebugUnitTest assembleRelease
SWIFT_BIN=~/.local/share/swift-6.4.2/usr/bin bash sdks/react-native/scripts/check-ios-bridge.sh   # iOS köprü çekirdeği: WSL ya da macOS
DATABASE_URL='postgres://kullanici:parola@127.0.0.1:5432/test_db?sslmode=disable' node sdks/react-native/scripts/e2e-emulator.mjs
```

Son komut temiz bir React Native projesi oluşturur, paketi kurar, release APK derler, kendi emülatörünü `-read-only` ve ayrı portla açar, gerçek `services/collect` ile senaryoyu koşar ve `collect_outbox` üzerinde doğrular. Çevrimdışı adımı yalnız kendi emülatörünün ağını kapatır. Başka emülatöre dokunmaz. Yalnız test veritabanı kullanın.

## Kurulum mağazası (Android)

İlk açılış olayı (`app_first_open`) `install_store` özelliğini taşır: uygulamayı cihaza kuran paketten türetilen kapalı listeden bir değer (`google_play`, `samsung_galaxy_store`, `huawei_appgallery`, `amazon_appstore`, `xiaomi_getapps`, `oppo_app_market`, `vivo_app_store`, `honor_app_market`, `sideload`, `unknown`, `other`). Köprüde ve JS tarafında kod ya da yapılandırma yoktur: ilk açılışı `sdks/android` çekirdeği üretir, alan oradan gelir. Reklam ölçümü izninden bağımsız eklenir (analitik izni yine şarttır); listede olmayan kurucunun paket adı gönderilmez (`other`); okunamazsa alan eklenmez, ilk açılış yine üretilir. Değer işletim sisteminin bildirdiğidir, mağaza tarafından doğrulanmaz.

Alan, paketle gelen çekirdek AAR'ına (`android/maven-repo`) bağlıdır: AAR `npm pack` sırasında `scripts/prepack.mjs` ile çekirdek kaynağından yeniden üretilir. npm'de yayımlanmış `0.2.0` paketindeki AAR bu özellikten önce derlendiği için alanı taşımaz; alan bir sonraki npm yayınıyla gelir.

## SDK imzası, emülatör işareti ve Huawei AppGallery (Android, 18 Kasım 2026)

- **SDK imzası:** `Feralin.initialize({ ..., signingKey: { id: 'sgn_...', secret: 'fsk_...' } })` anahtarı Android çekirdeğine iletir; çekirdek yalnız `app_first_open` ve `deep_link_opened` olaylarına `fr_sig` ekler. Kimlik `sgn_` + 12-40 küçük harf/rakam, değer 16-200 karakter olmalıdır; geçersiz anahtarda `initialize` `false` döner ve yerel katman çağrılmaz. Anahtar değeri loglanmaz. Anahtar uygulamaya gömülüdür: imza sahte kurulumu zorlaştırır, imkânsız kılmaz.
- **Emülatör işareti:** çekirdek emülatörde `app_first_open` olayına `device_emulator: true` ekler; değilse alan yoktur. Köprüde kod yoktur.
- **Huawei AppGallery kurulum yönlendiricisi:** Play kanıt vermezse ve reklam ölçümü izni açıksa çekirdek AppGallery'den okur; kanıt `attribution_source=huawei_install_referrer` ile gider. `<queries>` kaydı çekirdek AAR'ının manifestinden birleşir.

Üçü de paketle gelen çekirdek AAR'ına (`android/maven-repo`) bağlıdır; AAR `scripts/prepack.mjs` ile çekirdek kaynağından yeniden üretilir, npm'de yayımlanmış `0.2.0` paketinde yoktur. Köprü eşlemesi birim testlidir (`core.test.mjs`, `BridgeMappingTest.kt`); gerçek cihazda denenmedi.

## Meta Install Referrer (Android)

Facebook ya da Instagram reklamından gelen kurulumun kampanya, reklam seti ve reklam bilgisi Meta'nın kendi verisinden okunur; Facebook SDK
gerekmez. Yapılacaklar:

1. Feralin panelinde Atıf ekranındaki Meta kartına Facebook App ID'yi ve Meta uygulama panelindeki Install Referrer çözme anahtarını girin.
2. SDK yapılandırmasına Facebook App ID'yi verin (`metaAppId`; Unity'de `FeralinBehaviour` alanı ya da `FeralinOptions.MetaAppId`).
3. Android 11 ve üzerinde uygulama manifestine paket görünürlüğü ekleyin (Android SDK ve Flutter eklentisi bunu kendi manifestinden
   birleştirir; Unity'de `Assets/Plugins/Android/AndroidManifest.xml` içine elle eklenir):

```xml
<queries>
    <package android:name="com.facebook.katana" />
    <package android:name="com.instagram.android" />
    <package android:name="com.facebook.lite" />
</queries>
```

Veri yalnız reklam ölçümü izni (`consent.advertising`) açıkken okunur; içerik şifrelidir ve uygulamada açılmaz.

## İşletim sistemi bildirimi (reklam ağına uygulama olayı)

Panelde bir reklam ağı dönüşüm hedefi (Meta, TikTok, Snap, Pinterest) açıksa sunucu eşlenmiş olayları ağa uygulama olayı olarak gönderir;
bunun için kurulumun Android mi iOS mu olduğunu bilmesi gerekir. Android köprüsünün olayları `platform: "react_native"` taşır ve işletim
sistemini söylemez: yerel çekirdek ilk açılış olayına (`app_first_open`) `os_name: "android"` ve `os_version` (`Build.VERSION.RELEASE`,
ör. `14`) ekler, sunucu oradan okur. iOS köprüsünün olayları `platform: "ios"` taşır; `os_name` ve `os_version` yine eklenir. Değerler
yerel katmandan gelir, JS tarafında bir şey yapmanız gerekmez. Cihaz kimliği değildir.

- Bu alanı bildirmeyen eski sürümle kurulmuş Android kurulumunun uygulama olayı reklam ağına gitmez; hedef ekranında "kurulum işletim
  sistemini bildirmedi" görünür. İlk açılış kurulum başına bir kez gönderildiği için bu kurulumlar sonradan da bildirmez. İsterseniz
  eşlediğiniz olaya kendiniz ekleyin: `Feralin.track("purchase", { os_name: Platform.OS, os_version: "14" })` (sunucu olayın kendi
  `os_name` / `os_version` özelliğini kurulum bildiriminden önce okur; `os_version` işletim sistemi sürümü olmalıdır, Android'de
  `Platform.Version` API düzeyidir).
- TikTok ve Snap ayrıca projenin kayıtlı uygulama kimliğini ister (Android paket adı, iOS App Store kimliği): panelde uygulama kaydı ya
  da mağaza bağlantılı kaynak yoksa olay "kayıtlı uygulama kimliği yok" nedeniyle gönderilmez.
- Emülatörde ve gerçek cihazda, gerçek reklam hesabıyla denenmedi.
