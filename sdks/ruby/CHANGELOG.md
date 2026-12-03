# Değişiklikler

## 0.2.0 (yayın adayı)

RubyGems'teki yayımlı sürüm `0.1.0`dır. Ekleyici sürüm: mevcut çağrılar değişmedi.

- E-posta/telefon özeti (3 Aralık 2026): `track` ve `track_revenue` için `user_data: { email:, phone: }`. Değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya yalnız özet (`fr_user_data`) ve yalnız `consent.advertising` doğruyken girer, düz değer kuyruğa, günlüğe ve ağa gitmez. Çağıranın verdiği `fr_user_data` özelliği düşer. `Feralin::UserData` modülü eklendi. Kurallar Web ve Node SDK ile aynıdır (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`).

## 0.1.0 içinde yayımlanan sonraki eklemeler

- `track_revenue` → `feralin_purchase`, `group` → `fr_group`, `set_user_properties` → `fr_user_properties`, `capture_error` → `fr_error` (Android SDK ile aynı gövde, ham backtrace yok, 60 sn'de 20 olay, parmak izi başına 3); `app_version:` ve `error_sample_rate:` seçenekleri; Rack `Tracker` aynı yöntemleri isteğin kimliği ve izniyle sunar. Minitest ile sınandı (16 Kasım 2026).

## 0.1.0 (19 Kasım 2026)

- İlk sürüm: `Feralin::Client`, Rack middleware, Rails Railtie.
