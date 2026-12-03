# Değişiklik günlüğü

Maven Central'a yayınlanmadı: `com.feralin` namespace doğrulaması ve imza anahtarı yok (`BLOCKED_EXTERNAL`). Sürüm numarası ilk günden `0.1.0`'dır; aşağıdaki bütün değişiklikler yayınlanmamış `0.1.0` içinde birikti. Doğrulama durumu `sdks/capabilities.yaml` içindedir. Kuyruk biçimi geçişi ve geri dönüş: `docs/sdk/upgrade-guide.md`.

## 0.2.0 (yayın adayı)

Maven Central'da yayımlı sürüm `0.1.0`dır; ekleyici, mevcut çağrılar değişmedi.

- E-posta/telefon özeti (3 Aralık 2026): `Feralin.identify(userId, UserData(email, phone))`. Değer cihazda normalize edilip SHA-256 ile özetlenir ve atılır; yalnız özet, `fr_` sistem olayları dışındaki olaylara `fr_user_data` olarak eklenir. Yalnız reklam ölçümü izni açıkken çalışır; izin yoksa, izin süresi dolduysa ya da `childDirected` açıksa hiçbir şey üretilmez. İzin geri çekilince bellekten ve kuyruktan silinir. Normalize kuralı ve SHA-256 özeti Web ve Node SDK ile aynıdır (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`). JVM birim testli; cihazda denenmedi.
- Reklam izni geri çekilince bekleyen ilk açılıştan `advertising_id` de silinir (3 Aralık 2026).
- `SdkWrapper` platformu `cordova` ve `capacitor` değerlerini de kabul eder (resmî sarmalayıcılar; 3 Aralık 2026).

- Google Ads Play referrer kanıtına Install Referrer API zamanları: referrer `gclid`/`gbraid`/`wbraid` taşıyorsa `referrerClickTimestampSeconds` ve `installBeginTimestampSeconds` (0 değilse) `referrer_click_ts` ve `install_begin_ts` (saniye, tamsayı) olarak aynı olaya eklenir; sunucu tıklama zamanını, geriye bakış penceresini ve tıklama-kurulum süresi kuralını bu kanıtta bunlarla uygular. Reklam izniyle gider, izin geri çekilince kimlikle birlikte kuyruktan silinir. Birim testli; gerçek Google Ads kurulumuyla sınanmadı (28 Kasım 2026).

- Google Ads uygulama kampanyası: Play Install Referrer'daki `gclid`, `gbraid`, `wbraid` reklam ölçümü izni açıkken `app_first_open` olayına aynı adlarla eklenir (`attribution_source: play_install_referrer` kalır). Değer `^[A-Za-z0-9._~-]{4,512}$` desenine uymalıdır, aynı anahtarın ilk değeri geçerlidir; değer loga yazılmaz. Google kimliği kanıttır: organik görünümlü UTM ile gelse de ilk açılış kanıtsız sayılmaz ve mağaza zinciri Galaxy Store/AppGallery'ye geçmez. Galaxy Store, AppGallery referrer'ında ve App Link adresinde okunmaz. İzin sonradan gelirse kimlik `consent_followup` olayında taşınır; izin geri çekilince kuyruktaki olaydan silinir. Birim testli; gerçek Google Ads kurulumuyla sınanmadı (28 Kasım 2026).

- İlk açılış olayı işletim sistemini de bildirir: `app_first_open` olayına `os_name: "android"` eklenir (sürüm zaten `os_version` ile gidiyordu). Sarmalayıcı (React Native) olayının `platform` değeri işletim sistemini söylemediği için sunucu reklam ağına gidecek uygulama olayının işletim sistemini buradan okur. Cihaz kimliği değildir, reklam izninden bağımsızdır. Birim testli (`ilkAcilisIsletimSisteminiTasir`, `sarmalayiciPlatformVeSdkAlaniniBelirler`); emülatörde ve cihazda denenmedi (28 Kasım 2026).

## 0.1.0 (yayınlanmadı)

- Kurulum eşleştirme kodu: `FeralinConfig(installCode = ...)` panelin "Kurulumu doğrula" ekranında üretilen tek kullanımlık kodu süreçte kuyruğa giren ilk olaya `fr_install_code` olarak ekler; sunucu kodu olay verisinden söker ve kurulumu projeye bağlar. Biçimi bozuk kod yok sayılır, izin yokken kod harcanmaz (14 Kasım 2026).
- İlk sürüm: consent-first olaylar, kalıcı SQLite kuyruğu, batch gönderimi, üstel geri çekilme, oturum yaşam döngüsü, Play Install Referrer ve App Links ile reklam izni kapılı atıf, örnek uygulama ve gerçek toplayıcı e2e betiği (3 Kasım 2026).
- Atıf doğruluğu ve gizlilik: izin geri çekilince kuyruktaki olaylar silinmez, yalnız `fr_click` ve `utm_*` kanıtı çıkarılır (yalnız kanıt taşıyan `consent_followup` olayı silinir); izin sonradan gelirse kanıt `first_open_at` ile `consent_followup` olayında taşınır (3 Kasım 2026).
- Yalnız yerel dizine Maven yayını (React Native paketi çekirdeği buradan alır; uzak depo ve kimlik bilgisi tanımsız) ve olay alanı düzeltmeleri (4 Kasım 2026).
- Ertelenmiş derin bağlantı yolu teslimi: `consumeDeferredDeepLink` (6 Kasım 2026).
- `trackRevenue` → `feralin_purchase` istemci beyanı; doğrulanmış gelir yalnız sunucuda (10 Kasım 2026).
- Kuyruk şifreleme: olay gövdeleri Android Keystore anahtarıyla AES-256-GCM (`enc1:` satır biçimi, olay kimliği ilişkilendirilmiş veri). Önceki yapıların düz metin satırları ilk okumada şifreli yazılır; açılamayan satır atılır. Kimlik ve işaret alanları şifresizdir (11 Kasım 2026).
- Hata, oyun ve reklam geliri: `captureError` ve `captureUncaughtExceptions` → `fr_error`; `trackLevelStart/Complete/Fail`, `trackEconomySource/Sink`, `trackRewardedAdShown/Complete`, `trackIapOfferShown`, `trackIapInitiated`; `trackAdRevenue` → `fr_ad_revenue` (12 Kasım 2026).
- Kimlik ve özellikler: `installIdentifier` (ADR-0007; yalnız reklam ölçümü izniyle, analitik reddi ve `reset` siler), `group` → `fr_group`, `setUserProperties` → `fr_user_properties`, `setGlobalProperties` (bellekte, olayın kendi özelliği önce gelir, `reset` siler) (13 Kasım 2026).
- ANR ve yerel çökme: `captureAnrAndNativeCrashes()` API 30+ `ApplicationExitInfo` kaydını sonraki açılışta `fr_error` (`origin: anr` / `native_crash`) olarak gönderir; `fr_error` artık sembolleştirme için en çok 5 uygulama çerçevesinin konumunu (`frames`: sınıf, yöntem, satır) taşır; R8/ProGuard `mapping.txt` panelde ya da `POST /v1/projects/{id}/android-mappings` ile yüklenir (13 Kasım 2026).
