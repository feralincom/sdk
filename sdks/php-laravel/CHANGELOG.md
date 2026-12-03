# Değişiklik günlüğü

Packagist'teki yayımlı sürüm `0.1.0` (19 Kasım 2026). Doğrulama durumu `sdks/capabilities.yaml` içindedir.

## 0.1.1 (yayın adayı)

- Çekirdek aralığı `feralin/feralin-php ^0.1 || ^0.2` oldu: 0.2.0 ile gelen `userData` seçeneği (açık izinli e-posta/telefon özeti) `RequestFeralin` ve `Feralin` facade üzerinden çekirdeğe geçer. Kod değişmedi (3 Aralık 2026).

## 0.1.0 içinde yayımlanan sonraki eklemeler

- `RequestFeralin` ve `Feralin` facade: `trackRevenue`, `group`, `setUserProperties`, `captureError` ince geçişleri (isteğin izni ve kimliği eklenir); Orchestra Testbench ile sınandı (16 Kasım 2026).

## 0.1.0 (19 Kasım 2026)

- `feralin/feralin-php` üstünde Laravel entegrasyonu: servis sağlayıcı ve yayımlanabilir `config/feralin.php`, `FeralinContext` ara katmanı (istek başına izin ve kimlik çözümleyici), `Feralin` facade (6 Kasım 2026).
