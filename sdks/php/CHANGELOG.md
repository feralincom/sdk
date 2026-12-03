# Değişiklikler

## 0.2.0 (yayın adayı)

Packagist'teki yayımlı sürüm `0.1.0`dır. Ekleyici sürüm: mevcut çağrılar değişmedi.

- E-posta/telefon özeti (3 Aralık 2026): `track` ve `trackRevenue` için `userData` seçeneği (`email`, `phone`). Değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya yalnız özet (`fr_user_data`) ve yalnız `consent.advertising === true` iken girer, düz değer kuyruğa, günlüğe ve ağa gitmez. Çağıranın verdiği `fr_user_data` özelliği düşer. `UserDataHash` sınıfı eklendi. Kurallar Web ve Node SDK ile aynıdır (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`).

## 0.1.0 içinde yayımlanan sonraki eklemeler

- `trackRevenue` → `feralin_purchase` (`Revenue`): Web/Node/Python/Go/.NET ile aynı alan adları ve doğrulama; `verified` gönderilmez, geçersiz girdide `null`.
- `captureError` → `fr_error` (`ErrorCapture`, `ErrorLimiter`): Android SDK ile aynı gövde; temizlenmiş mesaj, parmak izi, üst çerçeve, en çok 5 konum (dosya taban adı, satır, işlev), ham yığın izi ve dizin yolu yok; 60 sn'de 20 olay, parmak izi başına 3; `appVersion` ve `errorSampleRate` seçenekleri. PHPUnit ile sınandı (16 Kasım 2026).

## 0.1.0 (19 Kasım 2026)

- İlk sürüm. Kod yazıldı, PHP bulunmayan makinede ÇALIŞTIRILMADI.
- Kimlik yöntemleri (UTP §8.2): `group` → `fr_group`, `setUserProperties` → `fr_user_properties`, `setGlobalProperties` ve `clearGlobalProperties` (`ProfileRules`); istemci tarafı anahtar, değer ve kişisel veri süzgeci. PHPUnit ve gerçek toplayıcı e2e WSL'de koşar (13 Kasım 2026).
