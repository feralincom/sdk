# Değişiklikler

## 0.1.0 (yayımlanmadı)

- İlk sürüm (19 Kasım 2026): JS yüzü (`initialize`, `setConsent`, `optOut`, `track`, `screen`, `identify`, `reset`, `group`, `setUserProperties`, `setGlobalProperties`, `clearGlobalProperties`, `trackRevenue`, `flush`, `trackFirstOpen`, `getInstallStore`, `handleUniversalLink`, `handleShortLink`, `consumeDeferredDeepLink`, `setPushToken`, `isUninstallCheck`, `installIdentifier`, `getStatus`), tip bildirimleri, Android Java köprüsü (Feralin Android AAR) ve iOS Swift Package köprüsü (Feralin Swift çekirdeği). Android köprüsü `javac` ile derlendi; iOS Cordova sarmalayıcısı derlenmedi (Mac gerekir). Gerçek uygulamada ve cihazda denenmedi; npm'e yayımlanmadı.
- Google Ads uygulama kampanyası (Android, 28 Kasım 2026): Feralin Android çekirdeği Play Install Referrer'daki `gclid`, `gbraid`, `wbraid` değerlerini reklam ölçümü izni açıkken `app_first_open` olayına ekler (`attribution_source: play_install_referrer` kalır). Köprü kodunda değişiklik yoktur; davranış `libs/` içine yeniden konan çekirdek AAR'ı ile gelir. Çekirdek birim testlidir; cihazda denenmedi.
- E-posta/telefon özeti (3 Aralık 2026): `Feralin.identify(userId, { email, phone })` değeri yerel çekirdeğe verir; özet çekirdekte, yalnız reklam ölçümü izniyle üretilir (`fr_user_data`).
- Push açılışı (3 Aralık 2026): `Feralin.trackPushOpen(data)` (`fr_push_open`; yalnız `utm_*` ve `fr_push_id` taşınır).
- Olay platformu (3 Aralık 2026): Android ve iOS olayları `platform=cordova` ve bu paketin adıyla (`sdk`) gider; işletim sistemi ilk açılıştaki `os_name` ile bildirilir. Önceden Android'de `android`, iOS'ta `ios` gidiyordu.
