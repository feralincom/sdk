# Değişiklik günlüğü

## Yayınlanmamış

- Reklam izni geri çekilince kuyrukta (bellek, yeniden denenecek batch ve disk) bekleyen ilk açılış ve bağlantı açılışından `fr_click`, UTM, `gclid`/`gbraid`/`wbraid` ve `first_open_at` silinir, `attribution_source` `none` olur, izin bloğu güncellenir; yalnız kanıt taşıyan `consent_followup` olayı atılır (Android ve Flutter ile aynı kural). `FeralinWire.hpp` ve `sdks/cpp` tel dosyasına `rewrite_queued` eklendi. Install Referrer zamanları JNI katmanında henüz okunmuyor. Unreal dışı denetimler geçti, gerçek UE derlemesi yok (28 Kasım 2026).

- Google Ads uygulama kampanyası (Android, 28 Kasım 2026): Play Install Referrer'daki `gclid`, `gbraid`, `wbraid` reklam ölçümü izni açıkken `app_first_open` olayına aynı adlarla eklenir (`attribution_source: play_install_referrer` kalır). Değer `^[A-Za-z0-9._~-]{4,512}$` desenine uymalıdır, aynı anahtarın ilk değeri geçerlidir; değer loga yazılmaz. Google kimliği kanıttır: organik görünümlü UTM ile gelse de ilk açılış kanıtsız sayılmaz. Derin bağlantı adresinde okunmaz. İzin sonradan gelirse `consent_followup` olayında taşınır. Çekirdek (`FeralinGame.hpp`) g++ ile testlidir (187 denetim); gerçek Unreal Engine ile derlenmedi, cihazda ve gerçek Google Ads kurulumuyla denenmedi.

- Reklam ağına uygulama olayı (28 Kasım 2026): ilk açılış olayı (`app_first_open`) kurulumun işletim sistemini ve sürümünü taşır: `os_name` (`android`, `ios`, `tvos`, `visionos`, `windows`, `macos`, `linux`; öteki hedeflerde `FPlatformProperties::IniPlatformName()` küçük harfle) ve `os_version` (`FPlatformMisc::GetOSVersion()`). Kurala uymayan değer eklenmez. Çekirdek (`FeralinGame.hpp`) g++ ile testlidir (179 denetim) ve alt sistem UE taklit başlıklarıyla derlenir; gerçek Unreal Engine ile derlenmedi, cihazda denenmedi. İlk açılış bugün yalnız Android'de üretildiği için iOS ve masaüstü kurulumu işletim sistemini bildirmez.

- Kurulum eşleştirme kodu: Proje Ayarları `InstallCode` ve Blueprint `SetInstallCode`. Kod ilk üretilen olaya `fr_install_code` olarak eklenir ve silinir; biçim Web/Android SDK ve toplayıcıyla aynı (`^[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z _-]{10,16}$`), uymayan değer yok sayılır. İzin yokken ya da özellik sınırı doluyken sonraki olayı bekler.

## 0.2.0

- Kalıcı şifreli çevrimdışı kuyruk (AES-256-GCM, Unity ve Android ile aynı `enc1:` satır biçimi; aynı `event_id` ile tekrar gönderim; sınır diske de uygulanır).
- `TrackRevenue` (`feralin_purchase`, istemci beyanı), `TrackAdRevenue` (`fr_ad_revenue`, `revenue_micros`), `Group`, `SetUserProperties`.
- Oyun olayları: seviye, ekonomi, ödüllü reklam, `iap_*` (`packages/schemas/utp/v1/game-events.md`).
- `CaptureError` ve motor günlüğü Error kayıtları: `fr_error` (kişisel veri ayıklama, çerçeve normalleştirme, parmak izi, örnekleme, hız sınırı).
- 30 dakikalık otomatik oturum; arka plana geçişte gönderim.
- `HandleDeepLink` (`deep_link_opened`), Android Play Install Referrer (`app_first_open`, ertelenmiş yol), iOS AdServices `BindInstall`.
- Android (Java, UPL, JNI) ve iOS (.mm) yerel köprüleri: derlenmedi, cihazda sınanmadı.
- `sdks/cpp` `wire.hpp`: `EventCore::restore` eklendi (kalıcı kuyruktan geri yükleme).

## 0.1.0

İlk sürüm: bellek içi kuyruk, izin kapısı, UTP v1 batch gönderimi.
