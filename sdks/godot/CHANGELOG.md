# Değişiklik günlüğü

## 0.3.0 (yayın adayı)

Yayımlı Git etiketi `sdks/godot/v0.2.0`dır; ekleyici, mevcut çağrılar değişmedi.

- E-posta/telefon özeti (3 Aralık 2026): `Feralin.identify(user_id, {"email": ..., "phone": ...})` (`feralin_user_data.gd`). Yalnız özet, reklam ölçümü izniyle `fr_user_data` olarak gider; düz değer kuyruğa, diske, günlüğe ve ağa yazılmaz. Normalize kuralı ve SHA-256 özeti Web ve Node SDK ile aynıdır (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`).
- `set_push_token` (`fr_push_token`), `track_push_open` (`fr_push_open`), `is_uninstall_check` (3 Aralık 2026): Android ve Swift çekirdekleriyle aynı sözleşme. Belirteci oyunun push eklentisi verir.
- `configure(..., {"child_directed": true})` (3 Aralık 2026): reklam ölçümü ve kişiselleştirme izni her zaman kapalı sayılır.

- Reklam izni geri çekilince kuyrukta (bellek, gönderimi bekleyen batch ve disk) bekleyen ilk açılış ve bağlantı açılışından `fr_click`, UTM, `gclid`/`gbraid`/`wbraid` ve `first_open_at` silinir, `attribution_source` `none` olur, izin bloğu güncellenir; yalnız kanıt taşıyan `consent_followup` olayı atılır (Android ve Flutter ile aynı kural). Install Referrer zamanları Godot Android eklentisinde henüz okunmuyor. Testli (`godot --headless`, 28 Kasım 2026).

- Google Ads uygulama kampanyası (Android, 28 Kasım 2026): Play Install Referrer'daki `gclid`, `gbraid`, `wbraid` reklam ölçümü izni açıkken `app_first_open` olayına aynı adlarla eklenir (`attribution_source: play_install_referrer` kalır). Değer `^[A-Za-z0-9._~-]{4,512}$` desenine uymalıdır, aynı anahtarın ilk değeri geçerlidir; değer loga yazılmaz. Google kimliği kanıttır: organik görünümlü UTM ile gelse de ilk açılış kanıtsız sayılmaz. Derin bağlantı adresinde okunmaz. İzin sonradan gelirse `consent_followup` olayında taşınır. `FeralinRules.parse_attribution_query(raw, google_click_ids)` dönüşüne `google_click_ids` eklendi. Sözleşme testleri Godot 4.7.2 headless ile geçti (374 denetim, çekirdek 88); yerel Android eklentisi derlenmedi, gerçek Google Ads kurulumuyla denenmedi.

- Reklam ağına uygulama olayı (28 Kasım 2026): ilk açılış olayı (`app_first_open`) kurulumun işletim sistemini ve sürümünü taşır: `os_name` (`OS.get_name()` küçük harfle: `android`, `ios`, `windows`, `macos`, `linux`, `web`…) ve `os_version`. Android'de sürüm yalnız yerel eklentinin yeni `osVersion()` yönteminden (`Build.VERSION.RELEASE`) okunur, çünkü `OS.get_version()` orada sürümü değil SDK düzeyini verir; eklenti yoksa sürüm bildirilmez. Öteki platformlarda `OS.get_version()`. Oyun `configure(..., {"os_name": ..., "os_version": ...})` ile kendi değerini verebilir; kurala uymayan değer eklenmez. Çekirdek ve sözleşme testleri Godot 4.7.2 headless ile geçti (88 ve 367 denetim); `feralin.gd` yalnız ayrıştırma denetiminden geçti, yerel Android eklentisi derlenmedi, cihazda denenmedi. İlk açılış bugün yalnız Android'de (yerel eklentiyle) üretildiği için iOS ve masaüstü kurulumu işletim sistemini bildirmez.

- Herkese açık depodan kurulum: `sdks/godot/v0.2.0` etiketinden seyrek klonla yalnız `sdks/godot/addons/feralin` indirilip oyunun `addons/` dizinine kopyalanır. Etiket henüz gönderilmedi (17 Kasım 2026).
- Kurulum eşleştirme kodu: `configure(..., {"install_code": "..."})` izin sonrası kuyruğa giren ilk olaya `fr_install_code` olarak eklenir (16 Kasım 2026).
- İlk gerçek koşu (Godot 4.7.2 headless): `feralin_store.gd` içindeki iki tür çıkarımı ayrıştırma hatası düzeltildi (addon hiç derlenmiyordu).
- `FeralinCrypto.sha256_hex("")` boş girdide `HashingContext.update` hatası veriyordu; boş metin artık doğru özeti döndürür.
- Gerçek toplayıcıya karşı uçtan uca tüketici (`tests/e2e_consumer.gd`, `scripts/sdk-e2e/targets/godot.mjs`).

## 0.2.0

- Kalıcı şifreli çevrimdışı kuyruk (`user://feralin`, AES-256-GCM, Unity ve Android ile aynı `enc1:` satır biçimi; aynı `event_id` ile tekrar gönderim).
- `track_revenue` (`feralin_purchase`, istemci beyanı), `track_ad_revenue` (`fr_ad_revenue`, `revenue_micros`), `group`, `set_user_properties`.
- Oyun olayları (`packages/schemas/utp/v1/game-events.md`).
- `capture_error` (`fr_error`); Godot 4.5+ için `enable_log_error_capture()` (Logger).
- 30 dakikalık otomatik oturum.
- `handle_deep_link` (`deep_link_opened`), Android Play Install Referrer, iOS AdServices `bind_install`.
- `native/`: Android ve iOS yerel köprü kaynakları (derlenmedi).
- Hiçbiri Godot'da çalıştırılmadı.

## 0.1.0

İlk sürüm: bellek kuyruğu, izin kapısı, UTP v1 batch gönderimi.
