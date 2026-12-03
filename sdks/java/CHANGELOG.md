# Değişiklik günlüğü

Maven Central'daki yayımlı sürüm `0.1.0`dır (19 Kasım 2026). Doğrulama durumu `sdks/capabilities.yaml` içindedir.

## 0.2.0 (yayın adayı)

Ekleyici sürüm: mevcut çağrılar değişmedi. `feralin-spring-boot-starter` yalnız çekirdekle aynı sürüme çıktı.

- E-posta/telefon özeti (3 Aralık 2026): `UserData` ve `TrackOptions.Builder.userData`. Değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya yalnız özet (`fr_user_data`) ve yalnız `advertising` açıkken girer, düz değer kuyruğa, günlüğe ve ağa gitmez. Çağıranın verdiği `fr_user_data` özelliği düşer. Kurallar Web ve Node SDK ile aynıdır (ortak vektörler `packages/sdk-web/test/user-data-vectors.json`).

## 0.1.0 içinde yayımlanan sonraki eklemeler

- `Feralin`: `trackRevenue(Revenue)` → `feralin_purchase`, `group` → `fr_group`, `setUserProperties` → `fr_user_properties`, `captureError` → `fr_error` (Android SDK ile aynı gövde, ham yığın izi yok, 60 sn'de 20 olay, parmak izi başına 3); `FeralinClient.Builder.appVersion` ve `errorSampleRate`. İstek görünümü (`scoped`) aynı yöntemleri sunar. JUnit ile sınandı (16 Kasım 2026).

## 0.1.0 (19 Kasım 2026)

- `com.feralin:java`: sunucu tarafı UTP v1 istemcisi, Java 11 API'siyle derlenir (`--release 11`), çalışma zamanı bağımlılığı yok (JDK `java.net.http`); bellek içi kuyruk, üstel geri çekilme, istemci düzeyinde izin (6 Kasım 2026).
- `com.feralin:feralin-spring-boot-starter`: Java 17, Spring Boot 3.5 ve 4.1 otomatik yapılandırması; istek başına izin görünümü, uygulama kapanırken gönderim (6 Kasım 2026).
