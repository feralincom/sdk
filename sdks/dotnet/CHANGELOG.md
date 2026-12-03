# Değişiklikler

## 0.2.0 (yayın adayı)

NuGet'teki yayımlı sürüm `0.1.0`dır. Ekleyici sürüm: mevcut çağrılar değişmedi. `Feralin.Sdk.AspNetCore` yalnız çekirdekle aynı sürüme çıktı.

- E-posta/telefon özeti (3 Aralık 2026): `TrackOptions.UserData`. Değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya yalnız özet (`fr_user_data`) ve yalnız `Advertising == true` iken girer, düz değer kuyruğa, günlüğe ve ağa gitmez. Çağıranın verdiği `fr_user_data` özelliği düşer. Kurallar Web ve Node SDK ile aynıdır (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`).

## 0.1.0 içinde yayımlanan sonraki eklemeler

- Hata yakalama (X4): `CaptureError` → `fr_error`, `ErrorOrigin`, `ErrorRules`; `FeralinOptions.AppVersion` ve `ErrorSampleRate`. Mesaj PII temizliği, satırsız `Ad.Alanı.Tür.Yöntem` çerçeveleri, FNV-1a 64 parmak izi, süreç başına 20 ve parmak izi başına 3 olay sınırı; birim testli (16 Kasım 2026).
- `FeralinOptions.InstallCode`: geçerli kurulum eşleştirme kodu ilk olaya `fr_install_code` olarak bir kez eklenir (16 Kasım 2026).

- UTP §8.2 kimlik yöntemleri: `Group` (`fr_group`), `SetUserProperties` (`fr_user_properties`), `SetGlobalProperties` ve `ClearGlobalProperties`. Kişisel veriye benzeyen anahtar, doğrulama alanı ve sözleşme dışı değer istemcide düşer; global özellikler `fr_` olmayan olaylara eklenir. Birim testli, gerçek toplayıcıyla `run.mjs dotnet` (13 Kasım 2026).

## 0.1.0 (19 Kasım 2026)

- İlk sürüm: `Feralin.Sdk` ve `Feralin.Sdk.AspNetCore`; consent passthrough, idempotent batch, üstel geri çekilme.
