// Reklam ağı eşleştirme kimlikleri (fbc, fbp, gclid, gbraid, wbraid, ttclid, ttp, sc_click_id, sc_cookie1, epik) birim testleri:
// reklam izni yokken değer okunmaz, saklanmaz ve gönderilmez (yalnız tür gider); izin varken doğru anahtar ve biçim; çerez ile adres
// parametresi önceliği; adresten okunan değerin sonraki sayfaya taşınması ve saklama süresi; izin geri çekilince silme; geçersiz
// değerin atılması; özellik adları ve değer kuralının dönüşüm gönderimiyle (saas-api ad-networks.ts) birebir aynı olması.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { stdio: "pipe" });
const sdk = await import(join(root, "dist/feralin.mjs").replace(/\\/g, "/").replace(/^([A-Za-z]):/, "file:///$1:"));

const schemasRoot = join(root, "../schemas/utp/v1");
const ajv = new Ajv2020({ strict: true, allErrors: true }); addFormats(ajv);
ajv.addSchema(JSON.parse(readFileSync(join(schemasRoot, "event.schema.json"), "utf8")));
const validateBatch = ajv.compile(JSON.parse(readFileSync(join(schemasRoot, "batch.schema.json"), "utf8")));

const OPTS = { projectKey: "pk_test_abc", collectUrl: "http://c", flushIntervalMs: 0, autoTrack: false, pageEngagement: false };
const STORE_KEY = "fr_adc";
const QUEUE_KEY = "fr_q_pk_test_abc";
/** Dönüşüm gönderiminin değer kuralı (ad-networks.ts `CLICK_ID`); aşağıdaki sözleşme testi kaynak dosyayla karşılaştırır. */
const SERVER_VALUE = /^[A-Za-z0-9._~-]{4,512}$/;
const KEYS = ["fbc", "fbp", "gclid", "gbraid", "wbraid", "ttclid", "ttp", "sc_click_id", "sc_cookie1", "epik"];
const DAY = 86_400_000;

// Ağların gerçek biçimindeki örnek değerler.
const V = {
  fbclid: "IwAR2abc_DEF-123xyz",
  gclid: "Cj0KCQiA_abc-DEF123",
  gbraid: "0AAAAAB_gbraid-1",
  wbraid: "CjwKCAiA_wbraid-1",
  ttclid: "E.C.P.CsoBWq_ttclid-1",
  sccid: "5d2c7a1e-0b6f-4c1d-9a3e-7f1b2c3d4e5f",
  epik: "dj0yJnU9b3VfQ0hMU2ZNWkVfVnhQVTRNTHJM",
  fbp: "fb.1.1764300000000.1116446470",
  ttp: "2bBmMeAGBUIRhWyZ6vnZCXQfVM1",
  scid: "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d",
};
const LANDING = `https://site.example/kampanya?fbclid=${V.fbclid}&gclid=${V.gclid}&gbraid=${V.gbraid}&wbraid=${V.wbraid}&ttclid=${V.ttclid}&ScCid=${V.sccid}&epik=${V.epik}&utm_source=meta`;
const COOKIES = `tema=koyu; _fbp=${V.fbp}; _ttp=${V.ttp}; _scid=${V.scid}`;

function fakeFetch(status = 202) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); return { status, json: async () => ({ batch_id: "01TEST", accepted: 1, rejected: 0 }) }; };
  return { f, calls };
}
const spyStorage = () => {
  const m = new Map(); const writes = [];
  return { writes, map: m, get: (k) => m.get(k) ?? null, set: (k, v) => { writes.push(k); m.set(k, v); }, remove: (k) => m.delete(k) };
};

const ORIGINAL_GLOBALS = Object.fromEntries(["window", "document", "location"].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));

/** Tarayıcı globallerini test süresince taklit eder; `go` adres ve çerezi değiştirir (yeni sayfa yüklemesi ya da rota değişimi). */
function withBrowser(t, href = "https://site.example/", cookie = "") {
  const fake = {
    window: { addEventListener() {}, removeEventListener() {}, innerWidth: 800, innerHeight: 600 },
    document: { title: "Başlık", referrer: "", visibilityState: "visible", cookie, addEventListener() {}, removeEventListener() {} },
    location: { href },
  };
  for (const [k, v] of Object.entries(fake)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  // Bir testte birden çok kez çağrılabilir: her zaman test öncesindeki özgün değerlere dönülür.
  t.after(() => {
    for (const k of Object.keys(fake)) {
      if (ORIGINAL_GLOBALS[k]) Object.defineProperty(globalThis, k, ORIGINAL_GLOBALS[k]);
      else delete globalThis[k];
    }
  });
  return { go(nextHref, nextCookie = fake.document.cookie) { fake.location.href = nextHref; fake.document.cookie = nextCookie; } };
}

/** Saati ileri alır; SDK saklama süresini Date.now ile ölçer. */
function withClock(t) {
  const real = Date.now;
  let offset = 0;
  Date.now = () => real() + offset;
  t.after(() => { Date.now = real; });
  return (ms) => { offset += ms; };
}

const client = (storage, consent, extra = {}) => new sdk.Feralin({ ...OPTS, ...(consent ? { consent } : {}), fetch: fakeFetch().f, storage, ...extra });
const adKeysOf = (e) => Object.keys(e.properties ?? {}).filter((k) => KEYS.includes(k)).sort();

test("reklam izni yokken değer okunmaz, saklanmaz, gönderilmez: yalnız tür gider (bugünkü davranış)", async (t) => {
  for (const consent of [{ analytics: true }, { analytics: true, advertising: false }]) {
    withBrowser(t, LANDING, `${COOKIES}; _fbc=fb.1.1764300000000.${V.fbclid}; _epik=${V.epik}; ttclid=${V.ttclid}`);
    const storage = spyStorage();
    const { f, calls } = fakeFetch();
    const c = new sdk.Feralin({ ...OPTS, consent, fetch: f, storage });
    const e = c.track("page_view");
    assert.deepEqual(e.properties, { utm_source: "meta", fr_click_type: "gclid" });
    assert.equal(storage.map.has(STORE_KEY), false);
    assert.equal(storage.writes.includes(STORE_KEY), false, "izinsiz depoya yazılmamalı");
    await c.flush();
    const body = calls[0].init.body;
    for (const value of Object.values(V)) assert.equal(body.includes(value), false, `değer gönderilmemeli: ${value}`);
    assert.equal(validateBatch(JSON.parse(body)), true, JSON.stringify(validateBatch.errors));
  }
});

test("reklam izni varken on anahtar doğru kaynaktan ve doğru biçimde olaya girer; sayfa adresi temiz kalır, şemaya uyar", async (t) => {
  withBrowser(t, LANDING, COOKIES);
  const storage = spyStorage();
  const { f, calls } = fakeFetch();
  const before = Date.now();
  const c = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, fetch: f, storage });
  const e = c.track("page_view");
  const p = e.properties;
  assert.deepEqual(adKeysOf(e), [...KEYS].sort());
  // Meta: çerez yokken fbc adresteki fbclid'den kurulur: fb.1.<ilk görülme anı ms>.<fbclid> (fbclid harf büyüklüğü değişmez).
  const fbc = /^fb\.1\.(\d{13})\.(.+)$/.exec(p.fbc);
  assert.ok(fbc, p.fbc);
  assert.equal(fbc[2], V.fbclid);
  assert.ok(Number(fbc[1]) >= before && Number(fbc[1]) <= Date.now());
  assert.equal(p.fbp, V.fbp);
  assert.deepEqual([p.gclid, p.gbraid, p.wbraid, p.ttclid, p.ttp, p.sc_click_id, p.sc_cookie1, p.epik], [V.gclid, V.gbraid, V.wbraid, V.ttclid, V.ttp, V.sccid, V.scid, V.epik]);
  for (const key of KEYS) assert.match(p[key], SERVER_VALUE, key);
  // Tür ve utm eskisi gibi; sayfa adresi sorgusuz.
  assert.equal(p.fr_click_type, "gclid");
  assert.equal(p.utm_source, "meta");
  assert.equal(e.context.page_url, "https://site.example/kampanya");
  assert.equal(e.consent.advertising, true);
  await c.flush();
  assert.equal(validateBatch(JSON.parse(calls[0].init.body)), true, JSON.stringify(validateBatch.errors));
  // Adresten okunanlar saklanır; ağın kendi çerezinden okunanların (fbp, ttp, sc_cookie1) kopyası saklanmaz.
  assert.deepEqual(Object.keys(JSON.parse(storage.map.get(STORE_KEY))).sort(), ["epik", "fbc", "gbraid", "gclid", "sc_click_id", "ttclid", "wbraid"]);
});

test("pikselsiz sitede fbp üretilmez: çerez yoksa alan yoktur", (t) => {
  withBrowser(t, `https://site.example/?fbclid=${V.fbclid}`, "");
  const e = client(spyStorage(), { analytics: true, advertising: true }).track("page_view");
  assert.deepEqual(adKeysOf(e), ["fbc"]);
});

test("çerez ile adres parametresi önceliği: _fbc aynı fbclid'de korunur, yeni tıklamada yenilenir; epik'te çerez, ttclid'de adres önce", (t) => {
  const cookieFbc = `fb.1.1700000000000.${V.fbclid}`;
  // Aynı fbclid: Meta Pixel'in çerezi (ilk görülme anı) kullanılır.
  let browser = withBrowser(t, `https://site.example/?fbclid=${V.fbclid}`, `_fbc=${cookieFbc}`);
  const storage = spyStorage();
  const c = client(storage, { analytics: true, advertising: true });
  assert.equal(c.track("page_view").properties.fbc, cookieFbc);
  assert.equal(storage.map.has(STORE_KEY), false, "çerezden gelen değer ayrıca saklanmaz");
  // Farklı fbclid (yeni reklam tıklaması): en son tıklama gönderilir.
  browser.go("https://site.example/?fbclid=IwAR9yeni_TIKLAMA-77");
  assert.match(c.track("page_view").properties.fbc, /^fb\.1\.\d{13}\.IwAR9yeni_TIKLAMA-77$/);
  // Adreste fbclid yok: çerez.
  browser = withBrowser(t, "https://site.example/sepet", `_fbc=${cookieFbc}`);
  assert.equal(client(spyStorage(), { analytics: true, advertising: true }).track("add_to_cart").properties.fbc, cookieFbc);
  // Pinterest çerezi (_epik) adres parametresinden önce gelir; TikTok'ta adres parametresi çerezden önce gelir.
  withBrowser(t, `https://site.example/?epik=dj0yADRESTEN&ttclid=E.C.P.ADRESTEN`, `_epik=dj0yCEREZDEN; ttclid=E.C.P.CEREZDEN`);
  const p = client(spyStorage(), { analytics: true, advertising: true }).track("page_view").properties;
  assert.equal(p.epik, "dj0yCEREZDEN");
  assert.equal(p.ttclid, "E.C.P.ADRESTEN");
  // Yalnız çerez varsa çerez okunur; ağın çerezi saklanan eski değerin yerine geçer ve eski kayıt silinir.
  withBrowser(t, "https://site.example/", "ttclid=E.C.P.CEREZDEN");
  const stale = spyStorage();
  stale.map.set(STORE_KEY, JSON.stringify({ ttclid: ["E.C.P.ESKI_saklanan", Date.now()] }));
  assert.equal(client(stale, { analytics: true, advertising: true }).track("page_view").properties.ttclid, "E.C.P.CEREZDEN");
  assert.equal(stale.map.has(STORE_KEY), false);
});

test("adresten okunan değer sonraki sayfadaki dönüşüm olayına ulaşır; fbc ilk görülme anını korur", async (t) => {
  const browser = withBrowser(t, LANDING, "");
  const storage = spyStorage();
  const landing = client(storage, { analytics: true, advertising: true });
  const first = landing.track("page_view").properties;
  landing.destroy();
  // Yeni sayfa yüklemesi: adreste parametre yok, depo aynı.
  browser.go("https://site.example/odeme/tamam");
  const { f, calls } = fakeFetch();
  const next = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, fetch: f, storage });
  const e = next.trackRevenue({ transactionId: "t1", amountMinor: 4999, currency: "TRY" });
  for (const key of ["fbc", "gclid", "gbraid", "wbraid", "ttclid", "sc_click_id", "epik"]) assert.equal(e.properties[key], first[key], key);
  // Bu olay tıklamayla gelmedi: tür yoktur (kaynak sınıflaması değişmez).
  assert.equal("fr_click_type" in e.properties, false);
  await next.flush();
  assert.equal(validateBatch(JSON.parse(calls[0].init.body)), true, JSON.stringify(validateBatch.errors));
  // İniş sayfası yeniden yüklenirse aynı fbclid için zaman değişmez.
  browser.go(LANDING);
  assert.equal(client(storage, { analytics: true, advertising: true }).track("page_view").properties.fbc, first.fbc);
});

test("yeni bir Google tıklaması saklanan önceki Google kimliğinin yerine geçer; aynı kimlikte ilk görülme anı korunur", (t) => {
  const advance = withClock(t);
  const browser = withBrowser(t, `https://site.example/?gclid=${V.gclid}&ttclid=${V.ttclid}`);
  const storage = spyStorage();
  const c = client(storage, { analytics: true, advertising: true });
  c.track("page_view");
  const firstSeen = JSON.parse(storage.map.get(STORE_KEY)).gclid[1];
  // Aynı adres yeniden yüklenir: kayıt ve ilk görülme anı değişmez (saklama süresi uzamaz).
  advance(5 * DAY);
  c.track("page_view");
  assert.equal(JSON.parse(storage.map.get(STORE_KEY)).gclid[1], firstSeen);
  // Başka bir Google reklamına tıklanır (iOS: wbraid): eski gclid gönderilmez ve depodan silinir; TikTok kimliği etkilenmez.
  browser.go(`https://site.example/?wbraid=${V.wbraid}`);
  assert.deepEqual(adKeysOf(c.track("page_view")), ["ttclid", "wbraid"]);
  browser.go("https://site.example/odeme");
  const p = c.track("order_completed").properties;
  assert.deepEqual([p.wbraid, p.gclid, p.ttclid], [V.wbraid, undefined, V.ttclid]);
  assert.deepEqual(Object.keys(JSON.parse(storage.map.get(STORE_KEY))).sort(), ["ttclid", "wbraid"]);
});

test("izin varken hiç olay üretilmese de iniş sayfasındaki kimlik saklanır (autoTrack kapalı)", (t) => {
  const browser = withBrowser(t, `https://site.example/?gclid=${V.gclid}`);
  const storage = spyStorage();
  client(storage, { analytics: true, advertising: true }).destroy();
  browser.go("https://site.example/tamam");
  assert.equal(client(storage, { analytics: true, advertising: true }).track("order_completed").properties.gclid, V.gclid);
});

test("saklama süresi: Meta ve Google 90 gün, TikTok, Snap ve Pinterest 30 gün; süresi dolan değer silinir", (t) => {
  const advance = withClock(t);
  const browser = withBrowser(t, LANDING, "");
  const storage = spyStorage();
  client(storage, { analytics: true, advertising: true }).track("page_view");
  browser.go("https://site.example/sonra");
  advance(29 * DAY);
  assert.deepEqual(adKeysOf(client(storage, { analytics: true, advertising: true }).track("x")), ["epik", "fbc", "gbraid", "gclid", "sc_click_id", "ttclid", "wbraid"]);
  advance(2 * DAY);
  assert.deepEqual(adKeysOf(client(storage, { analytics: true, advertising: true }).track("x")), ["fbc", "gbraid", "gclid", "wbraid"]);
  assert.deepEqual(Object.keys(JSON.parse(storage.map.get(STORE_KEY))).sort(), ["fbc", "gbraid", "gclid", "wbraid"]);
  advance(58 * DAY);
  assert.deepEqual(adKeysOf(client(storage, { analytics: true, advertising: true }).track("x")), ["fbc", "gbraid", "gclid", "wbraid"]);
  advance(2 * DAY);
  assert.equal(client(storage, { analytics: true, advertising: true }).track("x").properties, undefined);
  assert.equal(storage.map.has(STORE_KEY), false, "süresi dolan kayıt depodan silinmeli");
});

test("reklam izni geri çekilince saklanan değerler ve gönderilmemiş olaylardaki kopyaları silinir", async (t) => {
  const browser = withBrowser(t, LANDING, COOKIES);
  const storage = spyStorage();
  const { f, calls } = fakeFetch();
  const c = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, fetch: f, storage });
  const queued = c.track("order_completed", { order_id: "o1" });
  assert.equal(queued.properties.gclid, V.gclid);
  assert.ok(storage.map.has(STORE_KEY));
  browser.go("https://site.example/sonra");
  c.setConsent({ analytics: true, advertising: false });
  assert.equal(storage.map.has(STORE_KEY), false);
  const after = c.track("order_completed", { order_id: "o2" });
  assert.deepEqual(after.properties, { order_id: "o2" });
  // Kuyrukta bekleyen (izinliyken üretilmiş) olaydan da kimlikler çıkar; olayın kendisi ve öteki özellikleri kalır.
  await c.flush();
  const sent = JSON.parse(calls[0].init.body).events;
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].properties, { order_id: "o1", utm_source: "meta", fr_click_type: "gclid" });
  for (const value of Object.values(V)) assert.equal(calls[0].init.body.includes(value), false, `değer gönderilmemeli: ${value}`);
  // Yeniden izin: saklanan değer geri gelmez (silinmişti); adreste de yoksa alan yoktur. Çerezler o an yeniden okunur.
  c.setConsent({ analytics: true, advertising: true });
  assert.deepEqual(adKeysOf(c.track("order_completed")), ["fbp", "sc_cookie1", "ttp"]);
});

test("optOut ve reset saklanan değeri siler; izin bildirilmeden açılan örnek saklanana dokunmaz", (t) => {
  const browser = withBrowser(t, `https://site.example/?gclid=${V.gclid}`);
  const storage = spyStorage();
  const c = client(storage, { analytics: true, advertising: true });
  c.track("page_view");
  browser.go("https://site.example/b");
  // İzin henüz bildirilmedi (CMP yanıtı bekleniyor): saklanan değer silinmez, izin gelince kullanılır.
  const waiting = client(storage, undefined);
  assert.ok(storage.map.has(STORE_KEY));
  waiting.setConsent({ analytics: true, advertising: true });
  assert.equal(waiting.track("x").properties.gclid, V.gclid);
  waiting.reset();
  assert.equal(storage.map.has(STORE_KEY), false, "reset saklananı silmeli");
  browser.go(`https://site.example/?gclid=${V.gclid}`);
  waiting.track("page_view");
  assert.ok(storage.map.has(STORE_KEY));
  waiting.optOut();
  assert.equal(storage.map.has(STORE_KEY), false, "optOut saklananı silmeli");
  // Açıkça reklam izni olmadan açılan sayfa da önceki oturumdan kalan değeri siler.
  storage.map.set(STORE_KEY, JSON.stringify({ gclid: [V.gclid, Date.now()] }));
  client(storage, { analytics: true });
  assert.equal(storage.map.has(STORE_KEY), false);
});

test("izin sonradan gelirse: aynı sayfada adres hâlâ kimliği taşıyorsa alınır; izinden önce ayrılınan sayfanınki alınmaz", (t) => {
  const browser = withBrowser(t, `https://site.example/?gclid=${V.gclid}`);
  const storage = spyStorage();
  // İniş anında izin yok: hiçbir şey okunmaz ve saklanmaz.
  const c = new sdk.Feralin({ ...OPTS, autoTrack: true, consent: { analytics: false }, fetch: fakeFetch().f, storage });
  assert.equal(storage.map.has(STORE_KEY), false);
  // Ziyaretçi aynı sayfada izin verir: adres çubuğundaki kimlik o an okunur ve otomatik page_view'a girer.
  c.setConsent({ analytics: true, advertising: true });
  const queue = JSON.parse(storage.map.get(QUEUE_KEY));
  assert.equal(queue.length, 1);
  assert.equal(queue[0].properties.gclid, V.gclid);
  assert.ok(storage.map.has(STORE_KEY));
  c.destroy();

  // İzin verilmeden başka sayfaya geçildiyse iniş sayfasının kimliği hatırlanmaz (izinsiz bellekte de tutulmaz).
  const other = spyStorage();
  browser.go(`https://site.example/?gclid=${V.gclid}`);
  const d = client(other, { analytics: true });
  d.track("page_view");
  browser.go("https://site.example/ikinci");
  d.setConsent({ analytics: true, advertising: true });
  assert.equal(d.track("order_completed").properties, undefined);
  assert.equal(other.map.has(STORE_KEY), false);
});

test("geçersiz değer atılır: boşluk, yüzde kaçışı, çok kısa, çok uzun, bozuk çerez ve bozuk depo", (t) => {
  const long = "a".repeat(513);
  withBrowser(t, `https://site.example/?gclid=a%20b&gbraid=abc&wbraid=${long}&ttclid=x%25y&ScCid=%3Cscript%3E&epik=a=b&fbclid=${"f".repeat(500)}`, "_fbp=bozuk deger; _ttp=a;b; _scid=%7Bx%7D; _fbc=");
  const storage = spyStorage();
  storage.map.set(STORE_KEY, "{bozuk json");
  const c = client(storage, { analytics: true, advertising: true });
  const e = c.track("page_view");
  // fbclid tek başına kurala uyar ama kurulan fbc 512 karakteri aşar: o da atılır. Yalnız tür kalır.
  assert.deepEqual(e.properties, { fr_click_type: "gclid" });
  assert.equal(storage.map.has(STORE_KEY), false);
  // Depodaki değer de aynı kuraldan geçer: biçim dışı ya da zamanı bozuk kayıt kullanılmaz.
  withBrowser(t, "https://site.example/");
  storage.map.set(STORE_KEY, JSON.stringify({ gclid: ["a b", Date.now()], gbraid: [12345, Date.now()], wbraid: [V.wbraid, "dun"], ttclid: "dizi-degil", epik: [V.epik, Date.now()] }));
  assert.deepEqual(client(storage, { analytics: true, advertising: true }).track("x").properties, { epik: V.epik });
  assert.deepEqual(Object.keys(JSON.parse(storage.map.get(STORE_KEY))), ["epik"]);
  // Adı boş parametre (`?=deger`) çerezden okunan anahtarlara (fbp, ttp, sc_cookie1) değer olarak sızamaz.
  withBrowser(t, "https://site.example/?=fb.1.1764300000000.1116446470");
  assert.equal(client(spyStorage(), { analytics: true, advertising: true }).track("x").properties, undefined);
});

test("açıkça verilen özellik ezilmez; reklam izni yokken açıkça verilen kimlik de gönderilmez; 100 özellik sınırı aşılmaz", (t) => {
  withBrowser(t, `https://site.example/?gclid=${V.gclid}`, `_fbp=${V.fbp}`);
  const c = client(spyStorage(), { analytics: true, advertising: true });
  assert.equal(c.track("order", { gclid: "ACIK_verilen-1" }).properties.gclid, "ACIK_verilen-1");
  const many = Object.fromEntries(Array.from({ length: 99 }, (_, i) => [`k${i}`, i]));
  assert.equal(Object.keys(c.track("order", many).properties).length, 100);
  c.setConsent({ analytics: true, advertising: false });
  assert.deepEqual(c.track("order", { gclid: "ACIK_verilen-1", fbc: "fb.1.1.x", plan: "pro" }).properties, { plan: "pro", fr_click_type: "gclid" });
});

test("kapalı gövdeli fr_ sistem olaylarına kimlik eklenmez", (t) => {
  withBrowser(t, "https://site.example/", COOKIES);
  const c = client(spyStorage(), { analytics: true, advertising: true });
  assert.deepEqual(c.track("fr_web_vital", { metric: "LCP", value: 1200 }).properties, { metric: "LCP", value: 1200 });
  assert.deepEqual(c.group("acme-team").properties, { group_id: "acme-team" });
  assert.deepEqual(adKeysOf(c.track("signup_completed")), ["fbp", "sc_cookie1", "ttp"]);
});

test("adClickIds: false özelliği kapatır: reklam izni olsa da değer okunmaz ve saklanmaz, tür gider", (t) => {
  withBrowser(t, LANDING, COOKIES);
  const storage = spyStorage();
  const e = client(storage, { analytics: true, advertising: true }, { adClickIds: false }).track("page_view");
  assert.deepEqual(e.properties, { utm_source: "meta", fr_click_type: "gclid" });
  assert.equal(storage.map.has(STORE_KEY), false);
  // Seçenek kapalıyken geliştiricinin açıkça verdiği özellik (reklam izniyle) kuyrukta da korunur.
  const c = client(storage, { analytics: true, advertising: true }, { adClickIds: false });
  c.track("order", { gclid: "ACIK_verilen-1" });
  c.setConsent({ analytics: true, advertising: true });
  assert.equal(JSON.parse(storage.map.get(QUEUE_KEY)).at(-1).properties.gclid, "ACIK_verilen-1");
  // Önce açıkken saklanan değer, site seçeneği kapatınca tarayıcıda da kalmaz.
  const later = spyStorage();
  client(later, { analytics: true, advertising: true }).track("page_view");
  assert.equal(later.map.has(STORE_KEY), true);
  client(later, { analytics: true, advertising: true }, { adClickIds: false }).track("page_view");
  assert.equal(later.map.has(STORE_KEY), false);
});

test("Snap ScCid parametresi tür olarak da tanınır (fr_click_type: sccid)", (t) => {
  withBrowser(t, `https://site.example/?ScCid=${V.sccid}`);
  assert.deepEqual(client(spyStorage(), { analytics: true }).track("page_view").properties, { fr_click_type: "sccid" });
});

test("pencere yokken (SSR) kimlik okunmaz ve depoya dokunulmaz", () => {
  const storage = spyStorage();
  const c = client(storage, { analytics: true, advertising: true });
  assert.equal(c.track("order_completed").properties, undefined);
  assert.equal(storage.map.has(STORE_KEY), false);
});

test("sözleşme: özellik adları ve değer kuralı dönüşüm gönderimiyle (saas-api ad-networks.ts) aynıdır", (t) => {
  assert.deepEqual([...sdk.AD_CLICK_KEYS], KEYS);
  const source = join(root, "../../services/saas-api/src/modules/ad-conversions/ad-networks.ts");
  // Herkese açık SDK deposunda saas-api yoktur; orada yalnız SDK'nın kendi listesi denetlenir.
  if (!existsSync(source)) { t.diagnostic("ad-networks.ts yok: karşılaştırma atlandı"); return; }
  const text = readFileSync(source, "utf8");
  const keys = /const CLICK_KEYS = \[([^\]]+)\] as const;/.exec(text);
  assert.ok(keys, "CLICK_KEYS bulunamadı");
  assert.deepEqual(keys[1].split(",").map((k) => k.trim().replace(/'/g, "")), KEYS);
  const pattern = /const CLICK_ID = \/(.+)\/;/.exec(text);
  assert.ok(pattern, "CLICK_ID bulunamadı");
  assert.equal(pattern[1], SERVER_VALUE.source);
});
