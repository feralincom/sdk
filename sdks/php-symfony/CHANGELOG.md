# Değişiklik günlüğü

Packagist'teki yayımlı sürüm `0.1.0` (19 Kasım 2026). Doğrulama durumu `sdks/capabilities.yaml` içindedir.

## 0.1.1 (yayın adayı)

- Çekirdek aralığı `feralin/feralin-php ^0.1 || ^0.2` oldu: 0.2.0 ile gelen `userData` seçeneği (açık izinli e-posta/telefon özeti) `RequestFeralin` üzerinden çekirdeğe geçer. Kod değişmedi (3 Aralık 2026).

## 0.1.0 içinde yayımlanan sonraki eklemeler

- `RequestFeralin`: `trackRevenue`, `group`, `setUserProperties`, `captureError` ince geçişleri (isteğin izni ve kimliği eklenir); PHPUnit ile sınandı (16 Kasım 2026).

## 0.1.0 (19 Kasım 2026)

- `feralin/feralin-php` üstünde Symfony paketi (`FeralinBundle`): yapılandırma, istek olay dinleyicisi (istek başına izin ve kimlik çözümleyici, yanıt sonrası gönderim) ve `RequestFeralin` denetleyici argümanı (6 Kasım 2026).
