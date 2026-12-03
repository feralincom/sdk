# Değişiklik günlüğü

## 0.4.0 (yayın adayı)

Yayımlı Git etiketi `sdks/unity/v0.3.0`dır; ekleyici, mevcut çağrılar değişmedi.

- E-posta/telefon özeti (3 Aralık 2026): `client.Identify(userId, new UserData(email, phone))`. Yalnız özet, reklam ölçümü izniyle `fr_user_data` olarak gider; düz değer kuyruğa, diske, günlüğe ve ağa yazılmaz. İzin geri çekilince (iOS'ta ATT reddi dâhil) bellekten, kuyruktan ve diskten silinir. Normalize kuralı ve SHA-256 özeti Web ve Node SDK ile aynıdır (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`).
- `FeralinOptions.ChildDirected`, `ConsentMaxAgeDays`, `CollectAdvertisingId`, `AdvertisingIdSource`; `ConfirmAdvertisingConsent()`, `FeralinStatus.AdvertisingConsentExpired` ve `FeralinBehaviour` alanları (3 Aralık 2026), Android SDK ile aynı kural. Atıf olayları `consent_at` taşır; reklam kimliği izin geri çekilince bekleyen olaydan silinir. Çekirdek birim testli; `Runtime/Unity` katmanı Unity Editor'de derlenmedi, cihazda denenmedi.

- Reklam izni geri çekilince kuyrukta (bellek, gönderimi bekleyen batch ve disk) bekleyen ilk açılış ve bağlantı açılışından `fr_click`, UTM, `gclid`/`gbraid`/`wbraid` ve `first_open_at` silinir, `attribution_source` `none` olur, izin bloğu güncellenir; yalnız kanıt taşıyan `consent_followup` olayı atılır (Android ve Flutter ile aynı kural). Install Referrer zamanları Unity Android katmanında henüz okunmuyor. Birim testli (28 Kasım 2026).

- Google Ads uygulama kampanyası (Android, 28 Kasım 2026): Play Install Referrer'daki `gclid`, `gbraid`, `wbraid` reklam ölçümü izni açıkken `app_first_open` olayına aynı adlarla eklenir (`attribution_source: play_install_referrer` kalır). Değer `^[A-Za-z0-9._~-]{4,512}$` desenine uymalıdır, aynı anahtarın ilk değeri geçerlidir; değer loga yazılmaz. Google kimliği kanıttır: organik görünümlü UTM ile gelse de ilk açılış kanıtsız sayılmaz ve AppGallery'ye geçilmez. AppGallery referrer'ında ve derin bağlantı adresinde okunmaz. İzin sonradan gelirse `consent_followup` olayında taşınır. Yeni salt okunur özellik `AttributionParams.GoogleClickIds`. Çekirdek birim testlidir; gerçek Google Ads kurulumuyla ve cihazda denenmedi.

- Reklam ağına uygulama olayı (28 Kasım 2026): ilk açılış olayı (`app_first_open`) kurulumun işletim sistemini ve sürümünü taşır: `os_name` (`android`, `ios`, `windows`, `macos`, `linux`, `webgl`, `tvos`, `visionos`, `playstation`, `xbox`, `switch`; listede olmayan hedefte motorun platform adı küçük harfle) ve `os_version`. Değerler motordan okunur: `Application.platform` ve `SystemInfo.operatingSystem` (`Android OS 14 / API-34 (…)` → `14`, `iOS 17.4.1` → `17.4.1`). Yeni tür `OperatingSystemInfo` (`FromUnity`), yeni seçenek `FeralinOptions.OperatingSystem`; `FeralinBehaviour` kendisi doldurur. Unity olayının `platform` değeri (`unity`) işletim sistemini söylemediği için sunucu Meta, TikTok, Snap ve Pinterest'e uygulama olayını bu bildirime göre gönderir; masaüstü, konsol ve WebGL kurulumundan göndermez. Cihaz kimliği değildir, reklam izninden bağımsızdır. Çekirdek birim testlidir (360 test); `FeralinBehaviour` satırı Unity Editor'da derlenmedi, cihazda denenmedi.

- Push ve ESP çağrıları (Android ve Swift SDK'larla aynı sözleşme): `SetPushToken(token)` → `fr_push_token` (`push_token`; 20-4096 karakter, `[A-Za-z0-9:_.=-]`, aynı belirteç süreçte bir kez), `TrackPushOpen(data)` → `fr_push_open` (yalnız `utm_*` ve `fr_push_id` → `push_id`; `utm_medium` yoksa `push`), `FeralinClient.IsUninstallCheck(data)`; ESP tıklama izleme adresi için `FeralinBehaviour.ResolveTrackedLink(url, onResult)` ve çekirdekte `TrackedLinkResolver`, `TrackedLinkOpener`, `TrackedLinkHop`, `FeralinClient.ResolveTrackedLink(url, open, onResult)` (yönlendirme izlemeden en çok 4 adım, yalnız https). Çekirdek birim testlidir; `UnityWebRequest` adımı Unity Editor'da derlenmedi, cihazda denenmedi (26 Kasım 2026).

## 0.3.0 (19 Kasım 2026)

- Fera Fly kısa linkleri: `HandleDeepLink` kısa linki (`FeralinOptions.ShortLinkHosts`, varsayılan `fera.fly` ve alt alanları) yönlendiriciden gövdesiz `GET` ile çözümler; derin yol, UTM ve (reklam izniyle) tıklama kimliği `deep_link_opened` olayına eklenir. Yeni: `HandleShortLink(url, onResult)` → `ShortLinkOpen`, `LastShortLink`, `ShortLinks` yardımcıları, `TransportRequest.Method`, `FeralinOptions.ShortLinkDevice`; `UnityWebRequestTransport` GET isteğini gövdesiz gönderir. Birim testli (çekirdek); Unity oynatıcısında ve gerçek cihazda denenmedi (19 Kasım 2026).
- SDK imzası: `FeralinOptions.SigningKey` (ve `FeralinBehaviour` alanları) verilirse yalnız `app_first_open` ve `deep_link_opened` olayları `fr_sig` ile imzalanır (`v1.<kimlik>.<unix saniye>.<hex hmac-sha256>`; Android SDK ve sunucuyla aynı dizgi ve sınama vektörü). Geçersiz anahtar yapılandırma hatasıdır; değer loglara düşmez. Birim testlidir, cihazda denenmedi (18 Kasım 2026).
- Emülatör işareti (Android): `EmulatorCheck` ve `FeralinOptions.EmulatorSource`; emülatörde `app_first_open` olayına `device_emulator: true` eklenir, değilse alan yoktur, okuma hatası ilk açılışı durdurmaz. Sınıflayıcı birim testlidir, cihazda denenmedi.
- Huawei AppGallery kurulum yönlendiricisi (Android): `FeralinHuaweiReferrer.java`, `FeralinOptions.HuaweiReferrerSource`; Play kanıt vermezse ve reklam ölçümü izni açıksa okunur, `attribution_source=huawei_install_referrer` ile gider. Manifestte `com.huawei.appmarket` için `<queries>` gerekir (README). Zincir birim testlidir; Java köprüsü ve Huawei cihazı denenmedi.
- Kurulum mağazası (Android): `app_first_open` olayına `install_store` eklenir; uygulamayı kuran paketten türetilen kapalı liste (`InstallStore`, `FeralinOptions.InstallStoreSource`, `UnityAttribution.CreateInstallStoreSource()`). Reklam izninden bağımsızdır, listede olmayan kurucunun paket adı gönderilmez, okuma hatası ilk açılışı durdurmaz. JNI okuması cihazda sınanmadı (18 Kasım 2026).
- UPM Git adresi: `https://github.com/feralincom/sdk.git?path=sdks/unity#sdks/unity/v0.2.0`; `package.json` içine `documentationUrl`, `changelogUrl`, `licensesUrl` eklendi. Etiket henüz gönderilmedi (17 Kasım 2026).
- Kurulum eşleştirme kodu: `FeralinOptions.InstallCode` izin sonrası kuyruğa giren ilk olaya `fr_install_code` olarak eklenir; olay kuyruğa girmezse kod sonrakine kalır (16 Kasım 2026).

## 0.2.0 (yayınlanmadı)

- Kalıcı, şifreli çevrimdışı kuyruk: `Application.persistentDataPath`, AES-256-GCM (yönetilen, Android SDK ile aynı satır biçimi), anahtar Android Keystore (`FeralinKeystore.java`), iOS Keychain (`FeralinNative.mm`), Windows DPAPI ya da açıkça `local_file`. Tekrar gönderimde aynı `event_id`, sınır ve eski olayı atma kuralı diğer SDK'larla aynı. İzin kararı yokken disk dokunulmaz.
- Gelir sözleşmesi: `TrackRevenue` → `feralin_purchase` (Android, Flutter, React Native ile aynı kurallar). `TrackIapPurchase` artık `iap_purchase` değil `feralin_purchase` üretir ve `transactionId` ister (**davranış değişikliği**; paket yayınlanmadığı için geçiş yolu yok).
- `Group` (`fr_group`), `SetUserProperties` (`fr_user_properties`), 30 dakikalık otomatik oturum.
- Atıf: Android Play Install Referrer (`app_first_open`, `consent_followup`), uygulama bağlantısı (`deep_link_opened`), ertelenmiş derin bağlantı yolu, iOS AdServices token'ı ve kurulum kimliği (`BindInstall`), iOS ATT kısıtı.
- Oyun olayları: `level_fail`, `economy_source`, `economy_sink`, `rewarded_ad_shown`, `rewarded_ad_complete`; reklam geliri `fr_ad_revenue`.
- Hata yakalama `fr_error`: Unity günlük kancası, yakalanmamış istisna, PII temizliği, normalleştirilmiş çerçeve parmak izi, örnekleme ve hız sınırı.
- Android ve iOS yerel köprüleri derlenmedi ve cihazda sınanmadı.

## 0.1.0 (yayınlanmadı)

- Motor bağımsız çekirdek: `Track`, `Identify`, `SetConsent`, `Flush`, `Tick`, `Close`, sınırlı bellek kuyruğu, deterministik `Idempotency-Key`, üstel geri çekilme.
- `UnityWebRequestTransport` ve `FeralinBehaviour` (yaşam döngüsü, rastgele anonim kimlik).
- Oyun olayları: `level_start`, `level_complete`, `iap_purchase` (istemci beyanı).
