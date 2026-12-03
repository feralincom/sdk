# Değişiklik günlüğü

`@feralin/web@0.2.1` yayın adayıdır; `@feralin/web@0.2.0` npm'de yayımlıdır (25 Kasım 2026, git 8fed0f1b); site ayrıca `/sdk/feralin.iife.js` ile sunar. Doğrulama durumu `sdks/capabilities.yaml` içindedir.

## Yayımlanmamış (3 Aralık 2026, saas-api 0265)

Ekleyici: yeni `@feralin/web/tags` modülü. Panele ya da asistana verilen piksel kodu (21 ağ) siteye yeni kod eklemeden sayılır.

- `@feralin/web/tags` (`feralin-tags.iife.js`): `mountTags` projede tanımlı pikselleri okur. Sitede zaten kurulu pikselin çağrılarını bozmadan izler ve `fr_pixel_event` {`system`, `pixel_event`, `source`} olarak sayar. Parametre, tutar ve kişi verisi okunmaz. Sayfa görüntüleme ziyaret başına bir, olay sayfa başına en çok 100.
- 14 ağda (`load`) sitede olmayan pikselin resmî betiği eklenir: yalnız analitik ve reklam izniyle. Kayıt ve satın alma ağa iletilir. İzin çekilince iletim durur ve ağa bildirilir.
- feralin.com'dan sunulan `/sdk/feralin.iife.js` modülü kendiliğinden yükler (yalnız projede piksel varsa ve analitik izniyle). `initialize({ tags: false })` kapatır. npm kullanan site `mountTags` çağırır.
- İptal edilen anahtarda (401, 403) önbellekteki piksel listesi boşaltılır (`tags` ve `pixels`).

## Yayımlanmamış (28 Kasım 2026, saas-api 0239)

Ekleyici: çekirdekte yeni iki yöntem, iki yeni ayrı modül. Reklam izni yokken giden veri değişmez.

- `@feralin/web/user-data` (`feralin-userdata.iife.js`, ~0,9 KB gzip): `identify(client, userId, { email, phone })` e-posta ve telefonu tarayıcıda normalize edip SHA-256 ile özetler (`em`, gmail için `em_google`, E.164 `ph`, `+`suz `ph_digits`); düz değer atılır. Çekirdek özeti olaya `fr_user_data` olarak yalnız `consent.advertising === true` iken ekler; izin geri çekilince bekleyen olaylardan siler.
- Çekirdek: `setUserData(özet)` (yalnız 64 karakter onaltılı özet kabul eder), `subscribe(dinleyici)` (eklentiler; olay ve izin değişikliği, olay özetsizdir). `identify` kimlik değişince önceki özeti siler. Çağıranın verdiği `fr_user_data` özelliği düşer. Çekirdek IIFE gzip 8 192 / 8 192 bayt (bütçe doldu).
- `@feralin/web/pixels` (`feralin-pixels.iife.js`, ~2 KB gzip): isteğe bağlı Meta Pixel ve TikTok Pixel yükleyicisi; yalnız reklam izniyle `GET /v1/ad-pixels` yapılandırmasını okur, resmî yükleyiciyi ekler, eşlenen olayı aynı `event_id` ile `fbq` / `ttq`'ya iletir; izin geri çekilince `revoke`.

## 0.2.1 (yayın adayı, 28 Kasım 2026)

Ekleyici sürüm: 0.2.0'daki hiçbir dışa açık API kaldırılmadı. **Davranış değişikliği yalnız reklam izni (`consent.advertising === true`) verilmiş ziyaretçide vardır**; reklam izni yokken giden veri 0.2.0 ile aynıdır (aşağıdaki açıkça verilen özellik kuralı dışında).

- Reklam ağı eşleştirme kimlikleri: reklam izni varken adres çubuğundaki tıklama kimliğinin değeri (`fbclid`, `gclid`, `gbraid`, `wbraid`, `ttclid`, `ScCid`, `epik`) ve ağın kendi çerezi (`_fbc`, `_fbp`, `_ttp`, `_scid`, `_epik`, `ttclid`) okunur ve olaya `fbc`, `fbp`, `gclid`, `gbraid`, `wbraid`, `ttclid`, `ttp`, `sc_click_id`, `sc_cookie1`, `epik` özelliği olarak eklenir (`fr_` sistem olayları hariç). Böylece Feralin'in sunucudan gönderdiği dönüşüm, site ağın pikselini kurmadan reklam tıklamasıyla eşleşebilir. `fbc` çerez yoksa `fb.1.<ilk görülme anı>.<fbclid>` olarak kurulur; `fbp` üretilmez (yalnız Meta Pixel'in çerezi okunur).
- Adresten okunan değer sonraki sayfalardaki dönüşüme ulaşsın diye `localStorage` içinde (`fr_adc`) saklanır: Meta ve Google 90 gün, TikTok, Snap ve Pinterest 30 gün. Çerez yazılmaz. En son tıklama geçerlidir: yeni bir `fbclid` ya da Google kimliği (`gclid`, `gbraid`, `wbraid`) görülünce önceki tıklamanın saklanan değeri bırakılır; ağın kendi çerezi varsa saklanan değerin yerine geçer.
- Reklam izni geri çekilince (`setConsent`, `optOut`) saklanan değerler ve gönderilmemiş olaylardaki kopyaları silinir; `reset()` saklanan değerleri siler. İzin verilmeden önce hiçbir değer okunmaz.
- **Davranış değişikliği:** reklam izni yokken geliştiricinin açıkça verdiği `fbc`, `fbp`, `gclid`, `gbraid`, `wbraid`, `ttclid`, `ttp`, `sc_click_id`, `sc_cookie1`, `epik` özellikleri artık gönderilmez (`fr_click` ile aynı kural).
- Yeni seçenek `adClickIds` (varsayılan `true`): `false` özelliği tümüyle kapatır. `AD_CLICK_KEYS` dışa aktarılır.
- Düzeltme: Snap'in `ScCid` parametresi (büyük harfli yazım) tıklama türü olarak tanınmıyordu; artık `fr_click_type: "sccid"` gider.

## 0.2.0 (npm'de yayımlı, 25 Kasım 2026, git 8fed0f1b)

Ekleyici sürüm: 0.1.0'daki hiçbir dışa açık API kaldırılmadı ya da değişmedi.

- Kısa link kodu: giriş sayfasının adresindeki `fr_link` korunur ve olay özelliğine taşınır; link yönlendiricisi web hedefine bu kodu ekler (18 Kasım 2026).
- Yönlendiren ayrıntısı: `page_view` olayında `referrer_path` (yönlendiren sayfanın yolu, sorgusuz) ve bilinen arama motorlarından gelen `search_query` (temizlenmiş, kısaltılmış); liste toplayıcının listesiyle aynıdır (20 Kasım 2026).
- `@feralin/web/smart` (Smart Script, ayrı giriş noktası, çekirdek bütçesine girmez): açılış sayfasındaki mağaza bağlantılarını Feralin kısa linkine çevirir ve sayfanın UTM ve reklam tıklama kimliklerini linke ekler; çerez yazmaz, parametreler yalnız oturum boyunca `sessionStorage` içinde tutulur. `smart/snippet` IIFE olarak da sunulur (19 Kasım 2026).
- Kurulum belgeleri gerçek toplayıcı adresini verir (`https://feralin.com/collect`).
- Sayfada görünür süre: çekirdek her `page_view` için sekmenin görünür olduğu süreyi ölçer ve `fr_page_engagement` {`visible_ms`} olarak gönderir (sekme gizlenince, sayfa kapanırken ve sonraki `page_view`'dan önce; ölçülen sayfanın adresi, başlığı ve oturumuyla). Arka plandaki sekme sayılmaz, oturumun son sayfası ölçülür. `pageEngagement: false` kapatır; `PAGE_ENGAGEMENT_EVENT_NAME` dışa aktarılır (19 Kasım 2026).
- `@feralin/web/errors`: V8 yığın izinin `Tür: mesaj` başlığı mesajında `@` varsa (ör. e-posta) Firefox çerçevesi sanılıp `top_frame` ve parmak izine giriyordu; V8 biçiminde artık yalnız `at ` satırları okunur. Toplayıcı `top_frame` alanını sunucuda da temizlediği için saklanan veriye e-posta yazılmıyordu; düzeltme istemciden çıkışı da keser (17 Kasım 2026).

## 0.1.0 (npm'de yayımlı, 17 Kasım 2026, git b1a7d127)

- Kurulum eşleştirme kodu: `new Feralin({ ..., installCode })` panelin "Kurulumu doğrula" ekranındaki tek kullanımlık kodu izin sonrası ilk olaya `fr_install_code` olarak ekler; biçimi geçersiz kod yok sayılır (16 Kasım 2026).
- UTP v1 çekirdeği: `initialize`, `track`, `identify`, `reset`, `setConsent`, `flush`; ULID olay kimliği, `localStorage` kuyruğu (yoksa bellek), batch gönderimi `POST /v1/batch` (3 Kasım 2026).
- İzin ve atıf düzeltmeleri: izin kararı olmadan olay üretilmez, `fr_click` yalnız reklam izniyle taşınır, URL'den yalnız izin listesindeki `utm_*` okunur (3 Kasım 2026).
- App Banner betiği (`banner`): mobil web sayfasında Smart Link'e götüren şerit; çerez yazmaz, olay göndermez (5 Kasım 2026).
- Çekirdek dayanıklılığı: üstel geri çekilmeye jitter, güvenlik bulgularının düzeltmeleri (6 Kasım 2026).
- `@feralin/web/replay` (yalnız tıklama, kaydırma ve görünüm etkileşimi; DOM kaydı, metin ve form değeri yok, maskeleme kapatılamaz) ve `@feralin/web/flags` (özellik bayrakları ve deneyler) alt modülleri (9 Kasım 2026).
- `trackRevenue` → `feralin_purchase` istemci beyanı; doğrulanmış gelir yalnız sunucuda (10 Kasım 2026).
- `@feralin/web/auto`: tek sayfalı uygulamada `page_view`, dış bağlantı, dosya indirme, 404 ve (varsayılan kapalı) site içi arama olayları; sorgu dizgisi olaylara girmez (12 Kasım 2026).
- `@feralin/web/errors`: `window` hata ve `unhandledrejection` → `fr_error`, parmak izi, örnekleme ve hız sınırı (12 Kasım 2026).
- Sekme güvenli kuyruk: kuyruk her işlemde depodan okunur; bir sekme diğerinin gönderilmemiş olayını silmez, onaylanan olayı yeniden göndermez, aynı `event_id` iki kez eklenmez (12 Kasım 2026).
- Kimlik yöntemleri (UTP §8.2): `group` → `fr_group`, `setUserProperties` → `fr_user_properties`, `setGlobalProperties` ve `clearGlobalProperties`; kişisel veriye benzeyen anahtar, doğrulama alanı ve sınır dışı değer istemcide düşer. React, Vue, Angular ve Tauri tutamağı da aynı yöntemleri taşır (13 Kasım 2026).
