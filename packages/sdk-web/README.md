# @feralin/web — Feralin Web SDK (UTP v1)

**Durum:** npm'de yayımlandı: `@feralin/web@0.1.0` (17 Kasım 2026, `@feralin` organizasyonu); sürüm ve özet registry'den geri okundu. Yayın yaşam döngüsü: `docs/sdk/capability-matrix.md`, `feralin_proje_v21.md` §42.

## Kurulum
npm'den kurulur (`FERALIN_E2E_FROM_REGISTRY=1 node scripts/sdk-e2e/run.mjs web` aynı kurulumu boş dizinde npmjs.org'dan sınar: ESM ve CommonJS içe aktarma, gerçek toplayıcıya olay):
```bash
npm install @feralin/web
```
Derleme aracı olmayan sitelerde betik Feralin'in kendi adresinden yüklenir: `https://feralin.com/sdk/feralin.iife.js` (genel `feralin` nesnesi).

## Kullanım
```html
<script src="https://feralin.com/sdk/feralin.iife.js" defer></script>
<script>
  window.addEventListener("load", () => {
    feralin.initialize({
      projectKey: "pk_live_…",              // yalnız public anahtar
      collectUrl: "https://feralin.com/collect",
      consent: { analytics: true, advertising: false }, // consent yoksa olay üretilmez
    });
  });
</script>
```
```ts
import { initialize, track } from "@feralin/web";
initialize({ projectKey: "pk_live_…", collectUrl: "https://feralin.com/collect", consent: { analytics: true } });
track("signup_completed", { plan: "growth" });
```

## API
`initialize(options)`, `page(props?)`, `track(name, props?)`, `identify(userId)`, `setUserData(özet)` (yalnız SHA-256 özeti; bkz. e-posta/telefon modülü), `subscribe(dinleyici)` (eklenti modülleri için), `group(groupId, traits?)`, `setUserProperties(props)`, `setGlobalProperties(props)`, `clearGlobalProperties()`, `setConsent(consent)`, `optOut()`, `reset()`, `flush()`, `getStatus()`.

Kimlik yöntemleri (UTP §8.2): `group(groupId, traits?)` → `fr_group`, `setUserProperties(props)` → `fr_user_properties`, `setGlobalProperties(props)` ve `clearGlobalProperties()`. Anahtar `^[a-zA-Z][a-zA-Z0-9_]{0,63}$`, çağrı başına ve global haritada en çok 50; değer yalnız dizge (≤256 karakter, e-posta biçiminde değil), sonlu sayı ya da mantıksal. Kişisel veriye benzeyen anahtar (e-posta, telefon, IP, ad soyad, adres, kimlik numarası, parola, doğum tarihi) ve doğrulama alanları (`verified`, `receipt` vb.) istemcide düşer. Global özellikler `fr_` dışındaki her olaya eklenir, olayın kendi özelliği aynı anahtarda ezer, `null` anahtarı siler, `reset()` temizler. Grup kimliği 1-128 karakter, `@` ve kontrol karakteri içermez. Toplayıcı yalnız projenin kullanıcı özelliği izin listesindeki anahtarları saklar; liste boşsa otomatik kip: kişisel veriye benzemeyen her anahtar saklanır. Global özellikler yalnız bellektedir, depoya yazılmaz.

## Sayfada görünür süre (`fr_page_engagement`)
Çekirdek SDK her `page_view` için sekmenin gerçekten görünür olduğu süreyi (`document.visibilityState === "visible"`) biriktirir ve `fr_page_engagement` {`visible_ms`} olayı olarak gönderir; arka plandaki sekmenin süresi sayılmaz, oturumun son sayfası da ölçülür. Olay üç noktada kuyruğa girer: sekme gizlenince (`visibilitychange`), sayfa kapanırken (`pagehide`; ikisinde de sayfa kapanışı gönderiminden önce, aynı istekle çıkar) ve sonraki `page_view`'dan hemen önce (tek sayfalı uygulamada rota değişimi ya da elle `page()`). Olayın `context.page_url`, `context.page_title` ve `session_id` değerleri ölçülen `page_view` anındakilerdir, gönderim anındakiler değil; olay oturumu uzatmaz. `visible_ms` son gönderimden beri geçen görünür süredir (tam milisaniye, 1 000-3 600 000; üstü bir saate kırpılır): bir sayfa görüntülemesi için birden çok olay gelebilir, sunucu oturum ve sayfa başına toplar. 1 saniyenin altındaki birikim gönderilmez, aynı sayfa görüntülemesinin sonraki gönderimine devreder. İzin kapısı diğer olaylarla aynıdır: `consent.analytics` yoksa olay üretilmez; izin geri çekilince, `reset()` ve `destroy()` ile birikim gönderilmeden silinir. Global özellikler ve `utm_*` bu olaya eklenmez. Kapatmak için `initialize({ ..., pageEngagement: false })` (varsayılan `true`).

## Reklam ağı eşleştirme kimlikleri (yalnız reklam izniyle)
Feralin reklam ağlarına dönüşümü sunucudan gönderir (Meta Conversions API, Google Data Manager API, TikTok Events API, Snap ve Pinterest Conversions API); sitenin o ağların pikselini ya da SDK'sını kurması gerekmez. Ağın dönüşümü reklam tıklamasıyla eşleştirebilmesi için tıklama kimliğinin **değeri** gerekir. Çekirdek SDK bu değerleri **yalnız `consent.advertising === true` iken** okur, saklar ve olaya ekler. Reklam izni yokken adres çubuğundaki kimlik ve ağ çerezleri hiç okunmaz; yalnız kimliğin türü (`fr_click_type`, ör. `gclid`) trafik kaynağı sınıflaması için gider, değer gönderilmez ve saklanmaz.

| Olay özelliği | Ağ | Kaynak (öncelik sırasıyla) |
|---|---|---|
| `fbc` | Meta | `_fbc` çerezi (adresteki `fbclid` ile aynı tıklamaysa ya da adreste `fbclid` yoksa); yoksa adresteki `fbclid`'den kurulur: `fb.1.<ilk görülme anı, ms>.<fbclid>` |
| `fbp` | Meta | Yalnız `_fbp` çerezi (Meta Pixel yazdıysa). Pikselsiz sitede alan yoktur: Feralin bu değeri üretmez |
| `gclid`, `gbraid`, `wbraid` | Google | Adres parametresi. Adreste yeni bir Google kimliği görülünce saklanan öteki Google kimlikleri (önceki tıklama) bırakılır |
| `ttclid` | TikTok | Adres parametresi, yoksa `ttclid` çerezi |
| `ttp` | TikTok | `_ttp` çerezi |
| `sc_click_id` | Snap | `ScCid` adres parametresi |
| `sc_cookie1` | Snap | `_scid` çerezi |
| `epik` | Pinterest | `_epik` çerezi, yoksa `epik` adres parametresi |

- **Biçim:** değer `^[A-Za-z0-9._~-]{4,512}$` kuralına uymazsa (boşluk, `=`, `%`, çok kısa, çok uzun) atılır ve sıradaki kaynağa bakılır; dönüşüm gönderimi aynı kuralı sunucuda uygular. `fbclid` olduğu gibi kullanılır, harf büyüklüğü değiştirilmez.
- **Hangi olaylar:** `fr_` ile başlayan sistem olayları dışındaki her olay (`page_view`, `track`, `trackRevenue`). Açıkça verilen aynı adlı özellik ezilmez; 100 özellik sınırı aşılmaz. Sayfa adresi (`page_url`) yine sorgusuz gider.
- **Saklama:** tıklama kimliği yalnız iniş sayfasının adresindedir, dönüşüm ise sonraki sayfada ya da oturumda olur. Adresten okunan değer SDK'nın deposunda (`localStorage`, anahtar `fr_adc`) görüldüğü anla birlikte saklanır: `fbc`, `gclid`, `gbraid`, `wbraid` 90 gün (Meta'nın `_fbc` için önerdiği ve Google'ın `_gcl_*` çerezlerinin süresi), `ttclid`, `sc_click_id`, `epik` 30 gün. Süresi dolan değer silinir; yeni bir tıklama ya da ağın kendi çerezi saklanan değerin yerine geçer (en son tıklama geçerlidir). Ağın kendi çerezi her olayda yeniden okunur, kopyası saklanmaz. Çerez yazılmaz. Depo alan adına özeldir: alt alan adları arasında taşınmaz.
- **İzin sonradan verilirse:** izin verilmeden önce hiçbir değer okunmaz ve bellekte de tutulmaz. İzin geldiği anda (`setConsent`) adres çubuğu ve çerezler okunur: ziyaretçi hâlâ iniş sayfasındaysa kimlik alınır; izin vermeden başka sayfaya geçtiyse o tıklamanın kimliği alınamaz (ağ çerezi varsa o okunur).
- **İzin geri çekilirse** (`setConsent` ile `advertising` kapatılır, `optOut`): saklanan değerler ve henüz gönderilmemiş olaylardaki kopyaları silinir. `reset()` da saklanan değerleri siler. Reklam izni yokken geliştiricinin açıkça verdiği aynı adlı özellikler (`gclid`, `fbc`…) de gönderilmez.
- **Toplayıcı:** reklam izni olmayan olayda bu on özelliği olay deposuna yazmaz (eski ya da üçüncü taraf istemci gönderse de).
- **Kapatmak için:** `initialize({ ..., adClickIds: false })`; reklam izni olsa da değer okunmaz, yalnız tür gider. Özellik adları `AD_CLICK_KEYS` olarak dışa aktarılır.

Resmî kaynaklar (28 Kasım 2026'da okundu): Meta `fbc`/`fbp` biçimi ve `_fbc` süresi [developers.facebook.com/docs/marketing-api/conversions-api/parameters/fbp-and-fbc](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/fbp-and-fbc); Google çerez süreleri [business.safety.google/adscookies](https://business.safety.google/adscookies/), `gclid` [support.google.com/google-ads/answer/9744275](https://support.google.com/google-ads/answer/9744275), `gbraid`/`wbraid` [support.google.com/google-ads/answer/10417364](https://support.google.com/google-ads/answer/10417364); TikTok `ttclid`/`_ttp` [github.com/tiktok/gtm-template-eapi](https://github.com/tiktok/gtm-template-eapi) (`template.js`) ve [ads.tiktok.com/help/article/using-cookies-with-tiktok-pixel](https://ads.tiktok.com/help/article/using-cookies-with-tiktok-pixel); Snap `sc_click_id`/`sc_cookie1` [developers.snap.com/api/marketing-api/Conversions-API/Parameters](https://developers.snap.com/api/marketing-api/Conversions-API/Parameters); Pinterest `click_id` [developers.pinterest.com/docs/track-conversions/track-conversions-in-the-api](https://developers.pinterest.com/docs/track-conversions/track-conversions-in-the-api/). Snap ve Pinterest tıklama kimliği için belgede saklama süresi bulunamadı; 30 gün Feralin'in kendi sınırıdır.

## E-posta/telefon eşleşmesi (`@feralin/web/user-data`, `dist/feralin-userdata.iife.js`; yalnız reklam izniyle)
Reklam ağı kullanıcı kimliğiniz e-posta ya da telefon biçiminde değilse de dönüşümü kişiyle eşleştirebilsin diye e-posta ve telefonu verebilirsiniz. Değer **tarayıcıda** normalize edilir ve SHA-256 ile özetlenir (Web Crypto; güvenli bağlam, yani https gerekir); düz değer atılır, depoya yazılmaz ve Feralin'e **hiç gitmez**. Özet olaya `fr_user_data` olarak yalnız `consent.advertising === true` iken eklenir; `fr_` sistem olaylarına eklenmez. Toplayıcı bu özelliği olay deposuna yazmaz: projenin açık bir reklam hedefi o olay adını eşliyorsa en çok üç gün yaşayan bir tabloya, oradan da reklam ağına giden şifreli teslim gövdesine geçer. Panelde, MCP'de ve raporlarda görünmez.

```ts
import { initialize } from "@feralin/web";
import { identify } from "@feralin/web/user-data";
const feralin = initialize({ projectKey: "pk_live_…", collectUrl: "https://feralin.com/collect", consent: { analytics: true, advertising: true } });
await identify(feralin, "uye-42", { email: "ayse@example.com", phone: "+90 555 111 22 33" });
feralin.track("sign_up"); // fr_user_data: { em, ph, ph_digits } (yalnız özet)
```

Snippet: `<script src="…/feralin-userdata.iife.js"></script>` sonra `feralinUserData.identify(feralin.initialize({...}), "uye-42", { email, phone })`.

| Özet | Kural | Ağ |
|---|---|---|
| `em` | Kenar boşlukları atılmış, küçük harfli e-posta | Meta, TikTok, Snap, Pinterest (Google'da gmail dışı) |
| `em_google` | gmail.com / googlemail.com adresinde `@` öncesi nokta ve `+` ile sonrası atılır; öteki alan adlarında gönderilmez | Google |
| `ph` | E.164, `+` ile (boşluk, parantez, nokta, tire atılır). Ülke kodsuz numara (`0555…`) telefon sayılmaz | TikTok, Google |
| `ph_digits` | E.164'ten `+` atılmış rakamlar | Meta, Snap, Pinterest |

- `identify` sözü bitmeden üretilen olaylar özetsiz gider. Özet hesaplanırken `reset()` ya da başka kullanıcı girişi olursa özet yazılmaz.
- Reklam izni geri çekilince özet gönderilmemiş olaylardan silinir; `reset()` ve başka bir `identify(userId)` özeti siler. Çekirdeğin `setUserData(özet)` yöntemi yalnız 64 karakter küçük harfli onaltılı değer kabul eder: düz e-posta yanlışlıkla verilirse düşer.
- Dinleyici eklentilere (piksel modülü dahil) özet geçmez.

## Reklam pikseli modülü (`@feralin/web/pixels`, `dist/feralin-pixels.iife.js`; isteğe bağlı, varsayılan kapalı)
Varsayılan yol sunucudan sunucuya gönderimdir: piksel gerekmez. Proje sahibi panelde (Entegrasyonlar → reklam ağı hedefi → "Tarayıcı pikselini de yükle") ya da MCP `update_ad_conversion browser_pixel=true` ile açarsa bu modül Meta Pixel ve TikTok Pixel'i siteye ekler; sitede yalnız Feralin kodu yeterlidir.

```html
<script src="…/feralin.iife.js"></script>
<script src="…/feralin-pixels.iife.js"></script>
<script>
  var fr = feralin.initialize({ projectKey: "pk_live_…", collectUrl: "https://feralin.com/collect", consent: { analytics: true } });
  feralinPixels.mountPixels({ client: fr, apiUrl: "https://feralin.com/api", projectKey: "pk_live_…" });
  // CMP reklam iznini verince: fr.setConsent({ analytics: true, advertising: true });
</script>
```

- **İzin:** analitik ve reklam izni (`consent.advertising === true`) verilmeden modül **hiçbir istek yapmaz**: Feralin yapılandırması (`GET /v1/ad-pixels`) dahil. Yapılandırma sekme oturumunda `sessionStorage`'da (`fr_px_*`, yalnız Pixel kimliği ve eşleme) 5 dakika tutulur; süre dolunca `If-None-Match` ile sorulur (304 gövdesiz). Sınır aşımı ya da ağ hatasında eski önbellek kullanılır. Eşleme doğrulanır ve yalnız kendi anahtarları okunur (`constructor` gibi adlar olay sayılmaz). İzin verilince yapılandırmayı okur, ağın resmî temel kodunun yaptığını yapar (`fbq` / `ttq` kuyruğu) ve resmî yükleyiciyi ekler: `https://connect.facebook.net/en_US/fbevents.js`, `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=<Pixel kodu>&lib=ttq`. O sayfanın görüntülenmesini bildirir (`PageView`, `ttq.page()`).
- **Tekilleştirme:** eşlenen her Feralin olayı piksele, toplayıcıya giden olayla **aynı `event_id`** ile gider: Meta `fbq('track', ad, params, { eventID })`, TikTok `ttq.track(ad, params, { event_id })`. Sunucu gönderimi (Conversions API / Events API) aynı kimliği taşıdığı için ağ olayı bir kez sayar. Olay adı eşlemesi hedefin eşlemesindendir (TikTok'ta web sözlüğündeki karşılık). Tutar yalnız hedefin gelir kuralı `measured` ise gider (istemci beyanı).
- **Geri çekme:** izin geri çekilince yeni olay iletilmez ve kitaplıklara bildirilir (`fbq('consent','revoke')`, `ttq.revokeConsent()`); izin yeniden verilince `grant`. Yüklenmiş betik o sayfadan kaldırılamaz; sonraki sayfada izin yoksa yüklenmez. Ağın çerezleri (`_fbp`, `_ttp`) ağın kitaplığınca yazılır; çerez politikanızda Meta ve TikTok'u üçüncü taraf alıcı olarak listeleyin.
- **Kapsam:** Meta'nın otomatik olay toplaması kapatılır (`fbq('set','autoConfig',false,…)`): piksele yalnız Feralin'in eşlediği olaylar gider. Sayfada zaten `fbq` ya da `ttq` varsa (kendi pikseliniz) o ağa dokunulmaz. Çocuklara yönelik uygulama kipindeki (COPPA) projede yapılandırma boştur, betik yüklenmez. E-posta/telefon özeti piksele gitmez.
- **Sınır:** modül bağlanmadan önce üretilmiş `page_view` olayının kimliği piksele verilmez (çekirdek 8 KB bütçesi); modül sayfa görüntülemesini kendi bildirir. Tek sayfalı uygulamadaki sonraki `page_view` olayları kimlikleriyle gider.
- **CSP:** `script-src` içine `https://connect.facebook.net https://analytics.tiktok.com`, `connect-src` ve `img-src` içine `https://www.facebook.com https://*.tiktok.com https://*.tiktokw.us` ve Feralin API kökü eklenmelidir (ağların kendi belgelerindeki güncel liste esastır). **SRI:** ağların yükleyicisi sürümsüz ve sık değişen bir adrestir; bütünlük özeti (`integrity`) verilemez. Feralin'in kendi dosyaları (`feralin.iife.js`, `feralin-pixels.iife.js`) sürümlü yayımlanır ve SRI ile yüklenebilir.
- **Doğrulama:** Playwright testi (`tests/e2e/specs/sdk-pixels.spec.ts`, `playwright.sdk.config.ts`) izin yokken istek olmadığını, izinle doğru yükleyici adreslerini ve `fbq`/`ttq` kuyruğundaki `event_id` değerini ağa çıkmadan kanıtlar. Gerçek Meta Pixel Helper ve TikTok Pixel Helper ile canlı doğrulama açık iştir.

## Site pikselleri modülü (`@feralin/web/tags`, `dist/feralin-tags.iife.js`)
Reklam ağının piksel kodunu panele (Bağlantılar → Site pikselleri), sohbet asistanına ya da MCP `add_site_pixel` aracına verin. Siteye başka kod eklemeden iki iş yapılır:

- **Sayma (21 ağ):** sitede zaten kurulu pikselin çağrıları izlenir ve `fr_pixel_event` olarak Feralin'e yazılır. Pikselin çalışması değişmez.
- **Yükleme (14 ağ, isteğe bağlı):** piksel sitede yoksa ağın resmî betiği eklenir; sayfa görüntüleme, kayıt ve satın alma ağa iletilir.

```ts
import { initialize } from "@feralin/web";
import { mountTags } from "@feralin/web/tags";

const client = initialize({ projectKey: "pk_live_…", collectUrl: "https://feralin.com/collect", consent: { analytics: true } });
mountTags({ client, apiUrl: "https://feralin.com/api", projectKey: "pk_live_…" });
```

feralin.com'dan sunulan `/sdk/feralin.iife.js` kullanan sitede `mountTags` çağrısı gerekmez: projede piksel varsa modül kendiliğinden iner. `feralin.initialize({ tags: false })` bunu kapatır.

| Ağ | Destek |
|---|---|
| Meta, TikTok, Google etiketi, Snap, Pinterest, X, LinkedIn, Microsoft UET, Reddit, Yandex Metrica, Taboola, Spotify, OpenAI (ChatGPT Ads), Axon (AppLovin) | sayma ve yükleme |
| Google Tag Manager, Criteo, Amazon, Quora, VK, Outbrain, Kwai | yalnız sayma |

- **İzin:** analitik izni yoksa istek, betik ve olay yoktur. Betik için ayrıca reklam izni gerekir. İzin çekilince yeni olay gitmez; ağın izin çağrısı varsa yapılır. Yüklenmiş betik o sayfadan kaldırılamaz.
- **Gizlilik:** çağrının yalnız olay adı okunur. Tutar, e-posta, adres ve öteki parametreler okunmaz. Beklenmeyen ya da altı rakamdan çok sayı taşıyan ad `custom` yazılır. Verilen kod çalıştırılmaz; sunucu yalnız ağın adını ve herkese açık piksel kimliğini kaydeder.
- **Çift sayım yok:** sitede aynı ağ kuruluysa ikinci kez yüklenmez. Feralin'in kendi ilettiği olay `source: "feralin"`, sitenin çağrısı `source: "site"` olur. Sayım gelire ve dönüşüme karışmaz.
- **Sınır:** ağın sunucusuna ulaşıp ulaşmadığı bilinmez; sayılan, sayfadaki çağrıdır. Reklam engelleyici betiği durdurabilir. Ağın betiği yüklenince ağ kendi ayarına göre ek veri toplayabilir (ör. otomatik eşleştirme); bunu ağın panelinden yönetin.
- **CSP:** yüklenen ağın adresleri `script-src`, `connect-src` ve `img-src` listenizde olmalıdır.
- **Doğrulama:** `tests/e2e/specs/sdk-site-pixels.spec.ts` gerçek tarayıcıda, ağa çıkmadan çalışır. Gerçek reklam hesabıyla canlı doğrulama açık iştir.

## Replay/heatmap modülü (`@feralin/web/replay`, `dist/feralin-replay.iife.js`)
Ayrı betiktir; çekirdek bütçesine girmez ve varsayılan yüklenmez. **DOM kaydı, metin, form değeri ve oturum oynatma yoktur**: yalnız üç etkileşim olayı gider (`fr_replay_click` {sel, x, y, vp}, `fr_replay_scroll` {depth, vp}, `fr_replay_view` {sel, vp}; `view` yalnız `data-fr-view` işaretli bölümlerde). Seçici maskelidir ve maskeleme kapatılamaz: etiket adı, güvenli `id` ve `:nth-of-type`; sınıf, öznitelik değeri, `href`, `value` ve metin hiç okunmaz; `data-fr-mask` taşıyan ata zinciri `[masked]` ile keser; form öğeleri yalnız `input[type=…]` yazılır. Koordinatlar görünüm alanına göre yüzdedir, görünüm alanı sınıf olarak gider (`xs|sm|md|lg|xl`), piksel gönderilmez.
İzin kapısı çifttir: `consent.analytics` ve `consent.session_replay === true`. İzin yokken DOM okunmaz; geri çekilince modül aynı anda susar. Toplayıcı aynı kuralları sunucuda uygular (`replay_consent_denied`, `replay_payload_invalid`).
```ts
import { initialize } from "@feralin/web";
import { startReplay } from "@feralin/web/replay";
const client = initialize({ projectKey: "pk_live_…", collectUrl: "https://feralin.com/collect", consent: { analytics: true, session_replay: true } });
const replay = startReplay({ client }); // replay.stop() ile kaldırılır
```

## Otomatik olay modülü (`@feralin/web/auto`, `dist/feralin-auto.iife.js`)
Ayrı betiktir; çekirdek bütçesine girmez. Her davranış ayrı açılıp kapanır, olaylar çekirdek örnekten geçer: **`consent.analytics` yokken hiçbir olay üretilmez**, izin geri çekilince modül aynı anda susar. Sorgu dizgisi ve parça hiçbir olaya girmez.

| Seçenek | Varsayılan | Olay |
|---|---|---|
| `spa` | açık | Tek sayfalı uygulamada **yol** değişince `page_view` (History API: `pushState`, `replaceState`, `popstate`); önceki sayfa yönlendiren olarak gider (`setReferrer`). Yalnız sorgu ya da parça değişimi yeni sayfa sayılmaz |
| `outbound` | açık | `fr_outbound_click` `{link_host}`: başka alan adına giden bağlantı (yalnız alan adı) |
| `downloads` | açık | `fr_file_download` `{file_extension, file_name}`: izinli uzantılı bağlantı (`true` varsayılan liste, dizi verilirse yalnız o uzantılar, `false` kapalı) |
| `notFound` | açık | `fr_not_found`: `<meta name="feralin:status" content="404">` ya da `prerender-status-code`, yoksa başlıkta tek başına "404"; `() => boolean` verilirse onun sonucu |
| `siteSearch` | **kapalı** | `fr_site_search` `{search_term, search_param}`: arama metni kişisel veri taşıyabildiği için varsayılan kapalıdır; `true` (`q`, `s`, `search`, `query`, `keyword`) ya da parametre listesi; metin 100 karaktere kırpılır |

```ts
import { initialize } from "@feralin/web";
import { startAutoEvents } from "@feralin/web/auto";
const client = initialize({ projectKey: "pk_live_…", collectUrl: "https://feralin.com/collect", consent: { analytics: true } });
const auto = startAutoEvents({ client, siteSearch: ["q"], downloads: ["pdf", "zip"] }); // auto.stop() ile kaldırılır
```
Dönüşüm hedefleri panelden tanımlanır ve sunucuda mevcut olaylardan (olay adı ya da sayfa yolu deseni) hesaplanır; SDK'da ayrı bir ayar gerekmez.

## Bayrak modülü (`@feralin/web/flags`, `dist/feralin-flags.iife.js`)
`POST /v1/flags/evaluate` ucunu herkese açık proje anahtarıyla çağırır; özne çekirdek SDK'nın kimliğidir (varsa `user_id`, yoksa `anonymous_id`), tarayıcı özelliği karıştırılmaz (parmak izi yok). Atama sunucuda belirlenimci özetle hesaplanır, istemci yalnız okur; sonuç bellek içinde 60 sn tutulur, depoya yazılmaz. Bir bayrak ilk okunduğunda `fr_flag_exposure` {flag_key, variant, enabled} olayı bir kez gönderilir (analitik izni yoksa hiç gönderilmez). Yüklenmemiş ya da bilinmeyen anahtar `fallback` döner.
```ts
import { FeralinFlags } from "@feralin/web/flags";
const flags = new FeralinFlags({ client, apiUrl: "https://feralin.com/api", projectKey: "pk_live_…", keys: ["new_checkout"] });
await flags.load();
if (flags.isEnabled("new_checkout")) { /* varyant: flags.variant("new_checkout") */ }
```

## Hata yakalama modülü (`@feralin/web/errors`, `dist/feralin-errors.iife.js`)
`window` `error` ve `unhandledrejection` olaylarını dinler; her hata `fr_error` olayına çevrilir (çekirdek SDK'nın izin kapısından geçer). Giden alanlar: hata sınıfı adı (`error_type`), temizlenmiş kısa mesaj (e-posta, URL, uzun sayı ve belirteç çıkarılır, 200 karakter), normalize yığın çerçevelerinin özeti `fingerprint` (aynı hata kod kaysa da aynı özeti üretir), en üst çerçeve `top_frame` (`işlev@dosya`, satır ve yol yok) ve isteğe bağlı `app_version`. **Ham yığın izi, URL ve sayfa içeriği gitmez.** Örnekleme (`sampleRate`) ve sınır vardır: sayfa yüklemesi başına en çok 20 olay, aynı parmak izi için en çok 3. Sembolleştirme için en üst beş çerçevenin konumu `frames` olarak gider: yalnız üretilmiş dosyanın taban adı (`app.3f9a1b2c.js`, dizin, alan adı ve sorgu yok), satır, sütun ve işlev adı; `sourcePositions: false` kapatır. Panelden ya da `symbols:write` yetkili API anahtarıyla yüklenen kaynak haritası bu konumu okuma anında kaynak dosya ve satıra çözer (`GET /v1/projects/{id}/crashes/{fingerprint}/frames`); harita `appVersion` ile aynı sürümle yüklenirse önceliklidir. Toplayıcı mesajı sunucuda ayrıca temizler ve izin listesi dışı alanı düşürür.
```ts
import { initialize } from "@feralin/web";
import { captureErrors } from "@feralin/web/errors";
const client = initialize({ projectKey: "pk_live_…", collectUrl: "https://feralin.com/collect", consent: { analytics: true } });
const errors = captureErrors({ client, appVersion: "1.4.2", sampleRate: 1 });
try { riskyCall(); } catch (e) { errors.capture(e); }   // elle bildirim: handled=true
```

## Core Web Vitals modülü (`@feralin/web/vitals`, `dist/feralin-vitals.iife.js`)
Tarayıcının kendi `PerformanceObserver` girdilerinden LCP, INP, CLS ve TTFB ölçer; her ölçüt sayfa yüklemesi başına en çok bir kez `fr_web_vital` {metric, value, rating, navigation_type} olayı olarak gider (çekirdek SDK'nın izin kapısından geçer: `consent.analytics` yoksa olay üretilmez). TTFB gezinme yanıtı gelince, LCP ilk kullanıcı girdisinde ya da sayfa gizlenince, CLS (en büyük oturum penceresi) ve INP (her 50 etkileşimde bir aykırı atlanır) sayfa gizlenince bildirilir. Dinleyiciler yakalama evresindedir: ölçüt olayı çekirdeğin sayfa kapanışı gönderiminden önce kuyruğa girer. **Öğe seçicisi, URL sorgusu, ekran ölçüsü ya da cihaz özelliği gitmez; parmak izi üretilmez.** Tarayıcı bir girdi türünü desteklemiyorsa o ölçüt gönderilmez, tahmin edilmez. Değerler süreler için tam milisaniye, CLS için dört ondalıktır; sınır dışı değer (süre > 60 sn, CLS > 10) gönderilmez. Panel (UI-066) ölçüt başına p75'i cihaz sınıfı ve sayfa yoluna göre gösterir; 10 tekil ziyaretçiden az hücre gizlidir.
```ts
import { initialize } from "@feralin/web";
import { captureVitals } from "@feralin/web/vitals";
const client = initialize({ projectKey: "pk_live_…", collectUrl: "https://feralin.com/collect", consent: { analytics: true } });
captureVitals({ client, sampleRate: 1 });   // sampleRate: sayfa yüklemesi başına örnekleme (0..1)
```

## Garantiler
- `event_id` ULID; sunucu dedup ve `Idempotency-Key` ile at-least-once + idempotent etki. Anahtar batch içeriğini yansıtır: `<tüm event_id'lerin FNV-1a 64 özeti>-<adet>`.
- 202 → kuyruktan düşer; 5xx/ağ → kuyrukta kalır ve aynı idempotency anahtarıyla tekrar; 4xx (429 hariç) → atılır.
- `analytics` izni yoksa olay üretilmez ve gönderilmez. İzin reddedilince (`consent: { analytics: false }`, `setConsent`, `optOut`) kuyruk silinir; `consent` hiç verilmediyse önceki oturumdan kalan kuyruk izin gelene kadar bekletilir.
- `projectKey` kırpılır ve `pk_` ile başlamalıdır; `sk_` ve başka önekler kurulumda hata verir.
- `initialize` yeniden çağrılınca eski örnek yok edilir: dinleyicileri kalkar, olay üretmez, göndermez, depoya yazmaz. Kuyruk silinmez; aynı depoyu kullanan yeni örnek okur. Depolama engelliyse (bellek içi yedek) depo örneğe özeldir ve eski örnekte bekleyen olaylar kaybolur.
- `fr_aid` izin verilmeden depoya yazılmaz; kimlik bellekte kalır, izin verilince yazılır, izin geri çekilince silinir ve yenilenir: izin yeniden verilse de eski anonim kimlik ve oturum geri gelmez.
- `fr_sid` oturum kimliğini ve son etkinlik anını tutar; aynı kurala uyar (izin yoksa yazılmaz, izin geri çekilince silinir). Oturum sayfa yüklemeleri ve sekmeler arasında sürer; 30 dakika hareketsizlikten sonraki ilk olay yeni oturum başlatır. İzin yokken oturum yalnız o sayfa örneğinin belleğindedir.
- `autoTrack` açıkken izin sonradan gelirse o sayfanın `page_view` olayı `setConsent` ile bir kez üretilir.
- `page_url` scheme+host+path, `referrer` yalnız origin gönderilir. Sorgu ve parça gönderilmez; yalnız `utm_source/medium/campaign/term/content` `properties.utm_*` olarak taşınır (açıkça verilen özellik ezilmez). Reklam tıklama kimliğinin türü `fr_click_type` olarak gider; değeri yalnız reklam izniyle, yukarıdaki "Reklam ağı eşleştirme kimlikleri" kurallarıyla gider.
- Parmak izi, canvas/font taraması, IP toplama yok. `properties` anahtarları allowlist deseniyle filtrelenir.
- IIFE gzip bütçesi 8 KB (build'de doğrulanır).

## Smart Script (web açılış sayfası)

`/sdk/feralin-smart.iife.js` betiği sayfadaki App Store, Google Play, AppGallery ve Galaxy Store bağlantılarını Feralin kısa linkine çevirir
ve sayfanın UTM ile reklam tıklama kimliklerini (gclid, fbclid, ttclid…) linke ekler. Linkin kendi parametresi önceliklidir.

```html
<script src="https://feralin.com/sdk/feralin-smart.iife.js" defer></script>
<script>
  window.addEventListener("DOMContentLoaded", function () {
    window.feralinSmart.apply({ link: "https://feralin.com/l/KOD" });
  });
</script>
```

Başka öğeleri çevirmek için `data-feralin-smart` özniteliği ya da `selector` seçeneği kullanılır. `referrerAsSource: true` verilirse UTM
yokken yönlendirenin alan adı `utm_source` olur. Çerez yazılmaz; parametreler yalnız ziyaret boyunca `sessionStorage`'da tutulur.
ESM kullanımı: `import { applySmartScript } from "@feralin/web/smart"`.
