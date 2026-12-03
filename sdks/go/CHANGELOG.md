# Değişiklik günlüğü

Yayımlı sürüm Git etiketi `sdks/go/v0.1.0`dır (18 Kasım 2026); modül yolu `github.com/feralincom/sdk/sdks/go`. Doğrulama durumu `sdks/capabilities.yaml` içindedir.

## 0.2.0 (yayın adayı)

Ekleyici sürüm: mevcut çağrılar değişmedi. `Event` ve `Revenue` alan adlarıyla kurulmalıdır (adsız kurulum yeni alan yüzünden derlenmez).

- E-posta/telefon özeti (3 Aralık 2026): `Event.UserData` ve `Revenue.UserData`. Değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya yalnız özet (`fr_user_data`) ve yalnız `consent.Advertising` true iken girer, düz değer kuyruğa, günlüğe ve ağa gitmez. Çağıranın verdiği `fr_user_data` özelliği düşer. `HashUserData`, `NormalizeEmail`, `NormalizePhone`, `GoogleEmail` dışa açıktır. Kurallar Web ve Node SDK ile aynıdır (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`).

## 0.1.0 içinde yayımlanan sonraki eklemeler

- Modül yolu kalıcı hale geldi: `feralin.dev/sdks/go` yerine `github.com/feralincom/sdk/sdks/go` (herkese açık depo, alt dizin modülü). İçe aktarma satırı değişir; API aynıdır (17 Kasım 2026).
- Hata yakalama (X4): `CaptureError` → `fr_error`; `WithAppVersion`, `WithErrorSampleRate`, `ErrorProperties`, `ScrubErrorMessage`, `ErrorFingerprint`. Mesaj PII temizliği, satırsız `paket.İşlev` çerçeveleri, FNV-1a 64 parmak izi, süreç başına 20 ve parmak izi başına 3 olay sınırı; birim testli (16 Kasım 2026).

## 0.1.0 (18 Kasım 2026)

- Sunucu tarafı UTP v1 istemcisi: `NewClient`, `Track`, `Identify`, `SetConsent`, `Flush`, `Close`, `Status`; yalnız standart kütüphane, ULID olay kimliği, bellek içi kuyruk, deterministik `Idempotency-Key`, üstel geri çekilme (3 Kasım 2026).
- Gerçek toplayıcıya karşı uçtan uca örnek (`examples/e2e`) ve olay alanı düzeltmeleri (4 Kasım 2026).
- Proje anahtarı maskeleme: sunucu ya da vekil hata metni anahtarı geri yansıtsa bile günlüğe ve hata değerine maskelenmiş, kırpılmış girer (5 Kasım 2026).
- Geri çekilmeye yarım jitter; `Retry-After` alt sınır olarak korunur (6 Kasım 2026).
- `TrackRevenue` → `feralin_purchase` istemci beyanı; doğrulanmış gelir yalnız sunucuda (10 Kasım 2026).
- Kimlik yöntemleri (UTP §8.2): `Group` → `fr_group`, `SetUserProperties` → `fr_user_properties`, `SetGlobalProperties` ve `ClearGlobalProperties`, `Identity`; istemci tarafı anahtar, değer ve kişisel veri süzgeci (13 Kasım 2026).
