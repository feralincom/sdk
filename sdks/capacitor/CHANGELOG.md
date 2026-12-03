# Değişiklikler

## 0.1.0 (yayımlanmadı)

- İlk sürüm (19 Kasım 2026): `Feralin` TypeScript yüzü (Cordova eklentisiyle aynı yöntemler ve kurallar), Android Java eklentisi (Feralin Android çekirdeği, yerel Maven deposu), iOS `CAPPlugin` + `CAPBridgedPlugin` (Feralin Swift çekirdeği, Swift Package ve CocoaPods), tarayıcıda `@feralin/web` yedeği. Android eklentisi `javac` ile derlendi; iOS eklentisi derlenmedi (Mac gerekir). Gerçek uygulamada ve cihazda denenmedi; npm'e yayımlanmadı.
- Google Ads uygulama kampanyası (Android, 28 Kasım 2026): Feralin Android çekirdeği Play Install Referrer'daki `gclid`, `gbraid`, `wbraid` değerlerini reklam ölçümü izni açıkken `app_first_open` olayına ekler (`attribution_source: play_install_referrer` kalır). Eklenti kodunda değişiklik yoktur; davranış çekirdeği yeniden paketleyen sürümle gelir. Çekirdek birim testlidir; cihazda denenmedi.
- E-posta/telefon özeti (3 Aralık 2026): `Feralin.identify(userId, { email, phone })` değeri yerel çekirdeğe verir; özet çekirdekte, yalnız reklam ölçümü izniyle üretilir (`fr_user_data`). Web yedeği `@feralin/web/user-data` modülünü kullanır; bu yüzden `@feralin/web` 0.2.1 gerekir.
- Push açılışı (3 Aralık 2026): `Feralin.trackPushOpen(data)` (`fr_push_open`; yalnız `utm_*` ve `fr_push_id` taşınır).
- Web yedeği düzeltmesi (3 Aralık 2026): verilmeyen `batchSize` ve `flushIntervalMs` web çekirdeğinin varsayılanını eziyordu ve tarayıcıda olay gönderilmiyordu; artık yalnız verilen alanlar geçilir.
- Olay platformu (3 Aralık 2026): Android ve iOS olayları `platform=capacitor` ve bu paketin adıyla (`sdk`) gider; işletim sistemi ilk açılıştaki `os_name` ile bildirilir. Web yedeği `web` kalır. Önceden Android'de `android`, iOS'ta `ios` gidiyordu.
