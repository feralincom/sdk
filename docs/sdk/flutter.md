<!-- GENERATED: scripts/sdk-dry-run/docs.mjs (elle düzenlemeyin; sdks/capabilities.yaml ve SDK README'sinden üretilir) -->

# Dart / Flutter: kurulum ve durum

> Bu belge `sdks/capabilities.yaml` ve `sdks/flutter/README.md` dosyalarından üretilir. Durumlar yalnız gerçekten koşulmuş testlere dayanır; `PASS` yerel kanıttır, registry yayını ve Super Admin kanıtı ayrı halkalardır.

## Özet

| Alan | Değer |
|---|---|
| Dil | Dart |
| Paket | `feralin_flutter` |
| Sürüm | 0.4.0 |
| Yaşam döngüsü | REGISTRY_VERIFIED |
| Kaynak dizin | `sdks/flutter` |
| Registry | pub.dev: **PUBLISHED** (sonraki adım: Google hesabıyla dart pub login (anahtar yok; pub-credentials.json); feralin.com doğrulanmış yayıncısı önerilir (DNS alanı doğrulaması); otomatik yayın yalnız ilk sürümden sonra) |
| Derleme | `cd sdks/flutter && flutter pub get` |
| Test | `cd sdks/flutter && flutter test` |

## Kurulum

```yaml
dependencies:
  feralin_flutter:
    path: ../sdks/flutter
```

```dart
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Feralin.initialize(const FeralinConfig(
    projectKey: 'pk_live_...', // yalnız x-feralin-project-key başlığında taşınır
    collectUrl: 'https://collect.example.com',
    // consent verilmezse izin bekleniyor sayılır
  ));
  runApp(const MyApp());
}
```

## İlk kullanım

```dart
Feralin.track('purchase', {'amount': 10.5});
Feralin.screen('home');
Feralin.identify('kullanici_42'); // PII vermeyin
final result = await Feralin.flush(); // result.status: HTTP durumu, 0: istek yok veya ağ hatası
await Feralin.reset(); // çıkış: kimlikler yenilenir, kuyruk ve global özellikler silinir
```

```dart
Feralin.setGlobalProperties({'app_release': '2.4.0'}); // fr_ ile başlamayan her olaya eklenir
Feralin.setUserProperties({'plan': 'pro', 'seats': 12}); // fr_user_properties
Feralin.group('acme-team', {'plan': 'team'}); // fr_group, group_id + özellikler
Feralin.clearGlobalProperties();
```

```dart
final open = await Feralin.handleShortLink(uri); // iOS'ta ya da autoCaptureDeepLinks: false iken
navigator.pushNamed(open.destination);           // ör. /urun/42
```

```dart
final resolved = await Feralin.resolveTrackedLink(uri.toString());
final open = await Feralin.handleShortLink(Uri.parse(resolved));
```

```dart
Feralin.identify('kullanici_42', userData: UserData(email: girisEpostasi, phone: '+905551112233'));
```

```dart
FeralinConfig(
  projectKey: 'pk_live_...',
  collectUrl: 'https://collect.example.com',
  childDirected: false,        // true: reklam ölçümü ve kişiselleştirme izni her zaman kapalı
  consentMaxAgeDays: 180,      // reklam ölçümü izninin geçerlilik süresi
  collectAdvertisingId: false, // true: reklam kimliği ilk açılışta, yalnız izinle bir kez okunur
);
```

```dart
Feralin.setPushToken(token);              // fr_push_token: FCM belirteci ya da onaltılı APNs belirteci
if (Feralin.isUninstallCheck(message.data)) return; // Feralin'in sessiz kaldırma ölçümü bildirimi: yok sayın
Feralin.trackPushOpen(message.data);      // fr_push_open: bildirime dokunarak açılış
```

```dart
final link = await Feralin.consumeDeferredDeepLink();
if (link.status == DeferredDeepLinkStatus.delivered) router.go(link.path!);
```

## Yetenekler

| Yetenek | Durum |
|---|---|
| event | SUPPORTED (oyun olayı yöntemleri trackLevelStart/Complete/Fail, trackEconomySource/Sink, trackRewardedAdShown/Complete, trackIapOfferShown/Initiated birim testli) |
| batch | PARTIAL (kalıcı dosya kuyruğu; olay gövdeleri diskte AES-256-GCM ile şifreli, satır biçimi Android çekirdeği EncryptedEventStore ile aynı (enc1: onaltılı IV‖şifreli metin‖etiket, ilişkilendirilmiş veri event_id); anahtar Android Keystore ve iOS Keychain yerel köprüsünde kalır, anahtar alınamazsa düz metne düşülmez, olaylar bellekte kalır; eski düz metin satırlar ilk okumada şifrelenir; Dart tarafı birim testli, Kotlin şifreleyici JVM AES-GCM ve Python üretimi enc1 satırıyla sınandı; Keystore gerçek cihazda sınanmadı, iOS Keychain eklentisi derlenmedi; kimlik ve işaret alanları şifresiz) |
| consent | SUPPORTED |
| identity | PARTIAL (identify, açık izinli e-posta/telefon özeti (fr_user_data; yalnız reklam ölçümü izniyle, düz değer kuyruğa girmez; Web ve Node ile ortak vektörler), reset, group, setUserProperties, setGlobalProperties/clearGlobalProperties; fr_group ve fr_user_properties olayıdır, toplayıcı yalnız projenin izin listesindeki anahtarları saklar ve ClickHouse kimlik projeksiyonuna yazar; birim testli, gerçek cihazda ve gerçek collect ile koşmadı) |
| attribution | PARTIAL (Android Play Referrer yazıldı, gerçek Play tıklamasıyla sınanmadı; iOS yerel köprü yok, kanıt yoksa `none`; iOS `bindInstall` AdServices token ve kurulum kimliği Dart'ta yazıldı ve birim testli, yerel iOS eklentisi yok: token `unsupported`; Android'de `unsupported` no-op) |
| deeplink | PARTIAL (Android App Links ve ertelenmiş yol teslimi; gerçek Play kurulumuyla sınanmadı; iOS ertelenmiş `not_supported`, yalnız uygulamanın verdiği URL) |
| revenue | PARTIAL (trackRevenue → feralin_purchase istemci beyanı; verified yalnız sunucuda, makbuz doğrulayıcı BLOCKED_EXTERNAL; trackAdRevenue → fr_ad_revenue (ayrı gelir sınıfı: satın alma gelirine ve reklam harcamasına karışmaz; istemci beyanı, sunucuda ESTIMATED, reklam ağı mutabakatı BLOCKED_EXTERNAL)) |
| error | PARTIAL (captureError ve captureUncaughtErrors → fr_error, FlutterError.onError ve PlatformDispatcher.onError, yığın çerçeve parmak izi, örnekleme ve sınır, birim testli; yerel çökme yok, sembolleştirme yok) |
| replay | N/A (mobil replay F7 öncesi yok) |
| tracing | PLANNED |

## Doğrulama zinciri

| Halka | Durum | Not |
|---|---|---|
| source | PASS |  |
| build | PASS | Android release APK; iOS derlenemez, macOS yok. |
| test | PASS | flutter analyze temiz, flutter test: 217 test, 8 atlandı (3 Aralık 2026; ortak e-posta/telefon vektörleri, çocuk kipi, izin süresi, reklam kimliği, şifreli kuyruk, anahtarsız mod, eski satır geçişi dahil); Kotlin QueueCipher 5 JVM testi. |
| registry | PASS | pub.dev'de yayımlandı: feralin_flutter 0.4.0 (3 Aralık 2026, git f2d6ff63; geri okuma: latest 0.4.0, archive_sha256 1884a02029f6710d, indirilen arşivle aynı, 92 dosya bu commit ile aynı; iOS eklentisi Mac'te derlenmeden yayımlandı). Önceki: feralin_flutter 0.3.0 (19 Kasım 2026, git 75eca7f0, flutter pub publish; doğrulanmış yayıncı yok, yükleyici bu makinedeki dart pub login Google hesabı). Geri okuma: pub.dev API latest 0.3.0, archive_sha256 ee08d1eb04e40bdd yerel arşivle aynı, 84 dosya bu commit ile aynı. Git etiketi kanalı da sürer: sdks/flutter/v0.3.0 (herkese açık depo commit 9283cc9). |
| clean_install | PASS | 3 Aralık 2026 (yalnız Android): FERALIN_E2E_FROM_REGISTRY=1 node sdks/flutter/scripts/e2e-emulator.mjs pub: boş flutter create projesine feralin_flutter 0.4.0 pub.dev'den kuruldu (pubspec.lock source: hosted, url https://pub.dev), release APK derlendi. 13 Kasım 2026: scripts/e2e-emulator.mjs git: flutter create ile boş proje, paket pub.dev dışından git kaynağıyla (HEAD paket ağacından kurulan yerel file:// git deposu, pubspec.lock source: git ve resolved-ref) kuruldu, release APK emülatörde olay gönderdi ve ClickHouse satırı doğrulandı. Uzak git barındırma (GitHub) sınanmadı. |
| event_receipt | PASS | scripts/e2e-collect.sh ve API 36 emülatör. Registry'den kurulan feralin_flutter 0.4.0 ile (3 Aralık 2026): 3 olay ClickHouse'ta tam bir kez, ilk açılış kaynağı none, kurulum eşleştirme kodu kanıtı geçti. 13 Kasım 2026: scripts/e2e-emulator.mjs example ve git: emülatörde init, izin, ilk açılış (adb kurulumu, kaynak none), screen_view, feralin_purchase, ağ kesikken kuyruk, ağ gelince gönderim; gerçek services/collect outbox, collect worker ve ClickHouse FINAL satırları tam bir kez; video ve ClickHouse çıktısı tests/e2e/screenshots/mobile altında (git dışı). Emülatördür, gerçek cihaz değil: SDK-R07 BLOCKED_EXTERNAL. |
| documentation | PASS | docs/sdk/flutter.md: kurulum ve kullanım kod blokları README'den, yetenek ve zincir durumu yetenek dosyasından üretilir (scripts/sdk-dry-run/docs.mjs); registry yayını ve Super Admin kanıtı ayrı halkadır. |
| super_admin_proof | NOT_STARTED |  |
