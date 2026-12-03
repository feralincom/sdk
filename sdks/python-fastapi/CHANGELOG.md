# Değişiklik günlüğü

PyPI'daki yayımlı sürüm `0.1.0` (19 Kasım 2026). Doğrulama durumu `sdks/capabilities.yaml` içindedir.

## 0.1.1 (yayın adayı)

- Çekirdek aralığı `feralin>=0.1,<0.3` oldu: `feralin` 0.2.0 ile gelen `user_data` (açık izinli e-posta/telefon özeti) `track(..., user_data=...)` çağrısından çekirdeğe geçer. Ara katman kodu değişmedi (3 Aralık 2026).

## 0.1.0 (19 Kasım 2026)

- `feralin` çekirdeği üstünde saf ASGI ara katmanı (FastAPI ve Starlette): her isteğe `request.state.feralin` eklenir, yanıt akışına dokunulmaz, uygulama kapanırken kuyruk gönderilir (6 Kasım 2026).
- Paket derlemesi çalışma ağacını kirletmez (derleme çıktıları yok sayılır) (6 Kasım 2026).
