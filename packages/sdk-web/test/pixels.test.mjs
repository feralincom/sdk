// Tarayıcı pikseli modülü (saas-api 0239) birim testleri: izin yokken hiçbir istek (yapılandırma dahil) ve betik yok; izin verilince
// yapılandırma proje anahtarıyla okunur, resmî yükleyici adresleri eklenir, olaylar aynı event_id ile `fbq` / `ttq` kuyruğuna girer;
// izin geri çekilince yeni olay gitmez ve kitaplıklara iznin geri çekildiği bildirilir; sitenin kendi pikseline dokunulmaz.
// Gerçek ağ isteği yoktur: betik eklenir ama yüklenmez, çağrılar resmî temel kodun kuyruğunda kalır (Playwright testi aynı kuyruğu sınar).
import test from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { stdio: "pipe" });
const url = (file) => join(root, file).replace(/\\/g, "/").replace(/^([A-Za-z]):/, "file:///$1:");
const sdk = await import(url("dist/feralin.mjs"));
const pixels = await import(url("dist/feralin-pixels.mjs"));

const mem = () => { const m = new Map(); return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), remove: (k) => m.delete(k) }; };
const OPTS = { projectKey: "pk_test_abc", collectUrl: "http://c", flushIntervalMs: 0, autoTrack: false, pageEngagement: false, fetch: async () => ({ status: 202, json: async () => ({}) }) };
const CONFIG = {
  pixels: [
    { network: "meta_capi", pixel_id: "112233445566", events: { sign_up: "CompleteRegistration", feralin_purchase: "Purchase" }, send_value: true },
    { network: "tiktok_events", pixel_id: "CPIXELBROWSER01", events: { sign_up: "CompleteRegistration" }, send_value: false },
  ],
};

/** Sahte pencere ve belge: eklenen betiklerin adresi kaydedilir, yüklenmez. */
function world() {
  const scripts = [];
  const head = { appendChild: (el) => scripts.push(el.src) };
  const noop = () => undefined;
  globalThis.window = { addEventListener: noop, removeEventListener: noop, innerWidth: 1280, innerHeight: 800 };
  globalThis.document = { head, documentElement: head, createElement: () => ({}), addEventListener: noop, removeEventListener: noop, visibilityState: "visible", title: "Kayıt", referrer: "", cookie: "" };
  globalThis.location = new URL("https://site.test/kayit");
  return { scripts, win: globalThis.window };
}
function api(body = CONFIG) {
  const calls = [];
  return { calls, f: async (u, init) => { calls.push({ url: u, init }); return { status: 200, json: async () => body }; } };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("izin yokken yapılandırma okunmaz, betik eklenmez; izin verilince Meta ve TikTok resmî yükleyicisi eklenir", async () => {
  const { scripts, win } = world();
  const { f, calls } = api();
  const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true }, storage: mem() });
  const handle = pixels.mountPixels({ client, apiUrl: "https://feralin.test/api/", projectKey: "pk_test_abc", fetch: f, storage: null });
  client.track("sign_up");
  await tick();
  assert.equal(calls.length, 0);
  assert.deepEqual(scripts, []);
  assert.equal(win.fbq, undefined);

  client.setConsent({ analytics: true, advertising: true });
  assert.equal((await handle.ready()).length, 2);
  await tick();
  assert.equal(calls[0].url, "https://feralin.test/api/v1/ad-pixels");
  assert.equal(calls[0].init.headers.authorization, "Bearer pk_test_abc");
  assert.deepEqual(scripts, [pixels.META_PIXEL_SRC, `${pixels.TIKTOK_PIXEL_SRC}?sdkid=CPIXELBROWSER01&lib=ttq`]);
  // Meta: otomatik toplama kapalı, init, sayfa görüntülemesi; TikTok: load ve page.
  assert.deepEqual(win.fbq.queue.slice(0, 3), [["set", "autoConfig", false, "112233445566"], ["init", "112233445566"], ["track", "PageView", {}]]);
  assert.deepEqual(win.ttq.filter((x) => x[0] === "page"), [["page"]]);
  handle.stop();
});

test("eşlenen olay aynı event_id ile gider; tutar yalnız send_value açıkken; eşlenmeyen olay gitmez; SPA sayfa görüntülemesi kimliğiyle", async () => {
  const { win } = world();
  const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
  const handle = pixels.mountPixels({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", fetch: api().f, storage: null });
  await handle.ready();
  await tick();
  const signup = client.track("sign_up");
  const purchase = client.trackRevenue({ transactionId: "tx-1", amountMinor: 4990, currency: "TRY" });
  client.track("unmapped_event");
  const page = client.page();
  await tick();
  const metaTracks = win.fbq.queue.filter((x) => x[0] === "track");
  assert.deepEqual(metaTracks, [
    ["track", "PageView", {}],
    ["track", "CompleteRegistration", {}, { eventID: signup.event_id }],
    ["track", "Purchase", { value: 49.9, currency: "TRY" }, { eventID: purchase.event_id }],
    ["track", "PageView", {}, { eventID: page.event_id }],
  ]);
  const ttTracks = win.ttq.filter((x) => x[0] === "track");
  assert.deepEqual(ttTracks, [["track", "CompleteRegistration", {}, { event_id: signup.event_id }]]);
  handle.stop();
});

test("izin geri çekilince yeni olay gitmez ve kitaplıklara bildirilir; yeniden verilince devam eder", async () => {
  const { win } = world();
  const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
  const handle = pixels.mountPixels({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", fetch: api().f, storage: null });
  await handle.ready();
  client.setConsent({ analytics: true, advertising: false });
  client.track("sign_up");
  await tick();
  assert.deepEqual(win.fbq.queue.filter((x) => x[0] === "consent"), [["consent", "revoke"]]);
  assert.ok(win.ttq.some((x) => x[0] === "revokeConsent"));
  assert.equal(win.fbq.queue.filter((x) => x[1] === "CompleteRegistration").length, 0);
  client.setConsent({ analytics: false });
  client.setConsent({ analytics: true, advertising: true });
  const again = client.track("sign_up");
  await tick();
  assert.deepEqual(win.fbq.queue.filter((x) => x[0] === "consent"), [["consent", "revoke"], ["consent", "grant"]]);
  assert.deepEqual(win.fbq.queue.filter((x) => x[1] === "CompleteRegistration"), [["track", "CompleteRegistration", {}, { eventID: again.event_id }]]);
  handle.stop();
});

test("yapılandırma beklenirken izin geri çekilirse betik eklenmez; boş liste (COPPA) betik eklemez; sitenin kendi fbq'su korunur", async () => {
  {
    const { scripts } = world();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
    const handle = pixels.mountPixels({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", fetch: async () => { await gate; return { status: 200, json: async () => CONFIG }; } });
    const pending = handle.ready();
    client.setConsent({ analytics: true, advertising: false });
    release();
    assert.deepEqual(await pending, []);
    await tick();
    assert.deepEqual(scripts, []);
  }
  {
    const { scripts, win } = world();
    const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
    const handle = pixels.mountPixels({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", fetch: api({ pixels: [] }).f, storage: null });
    assert.deepEqual(await handle.ready(), []);
    client.track("sign_up");
    await tick();
    assert.deepEqual(scripts, []);
    assert.equal(win.fbq, undefined);
  }
  {
    const { scripts, win } = world();
    const own = () => undefined;
    win.fbq = own;
    const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
    const handle = pixels.mountPixels({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", fetch: api().f, storage: null });
    const active = await handle.ready();
    assert.deepEqual(active.map((p) => p.network), ["tiktok_events"]);
    assert.equal(win.fbq, own);
    assert.deepEqual(scripts, [`${pixels.TIKTOK_PIXEL_SRC}?sdkid=CPIXELBROWSER01&lib=ttq`]);
  }
  assert.throws(() => pixels.mountPixels({ client: {}, apiUrl: "x", projectKey: "sk_live_x" }));
});

function memStore() {
  const map = new Map();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
}

test("yapılandırma sessionStorage'da önbelleğe alınır: süre içinde yeni sayfa sunucuya sormaz; süre dolunca If-None-Match ve 304 önbelleği tazeler", async () => {
  const store = memStore();
  const calls = [];
  let status = 200;
  const f = async (u, init) => {
    calls.push(init.headers);
    if (status === 304) return { status: 304, headers: { get: () => '"v1"' }, json: async () => ({}) };
    return { status: 200, headers: { get: (h) => (h === "etag" ? '"v1"' : null) }, json: async () => CONFIG };
  };
  const mount = () => {
    world();
    const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
    return pixels.mountPixels({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", fetch: f, storage: store });
  };
  assert.equal((await mount().ready()).length, 2);
  // İkinci ve üçüncü "sayfa": önbellekten, istek yok.
  assert.equal((await mount().ready()).length, 2);
  assert.equal((await mount().ready()).length, 2);
  assert.equal(calls.length, 1);
  const key = [...store.map.keys()][0];
  assert.equal(key, `${pixels.PIXEL_CONFIG_CACHE_PREFIX}pk_test_abc`);
  // Süre doldu: koşullu istek, 304 önbelleği tazeler ve aynı pikseller kullanılır.
  const stale = JSON.parse(store.map.get(key));
  store.map.set(key, JSON.stringify({ ...stale, at: Date.now() - pixels.PIXEL_CONFIG_TTL_MS - 1 }));
  status = 304;
  assert.equal((await mount().ready()).length, 2);
  assert.equal(calls.length, 2);
  assert.equal(calls[1]["if-none-match"], '"v1"');
  assert.ok(Date.now() - JSON.parse(store.map.get(key)).at < 1000);
  // Sınır aşımı (429) ya da ağ hatası: eski önbellek kullanılır, piksel kapanmaz.
  store.map.set(key, JSON.stringify({ ...stale, at: Date.now() - pixels.PIXEL_CONFIG_TTL_MS - 1 }));
  const limited = async () => ({ status: 429, headers: { get: () => null }, json: async () => ({}) });
  world();
  const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
  assert.equal((await pixels.mountPixels({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", fetch: limited, storage: store }).ready()).length, 2);
});

test("eşleme doğrulanır ve yalnız kendi anahtarı okunur: constructor gibi adlar piksele gitmez, bozuk değer düşer", async () => {
  const { win } = world();
  const hostile = { pixels: [{ network: "meta_capi", pixel_id: "112233445566", events: { sign_up: "CompleteRegistration", bad_value: "x y", nested: { a: 1 }, "Kötü Ad": "Lead" }, send_value: "evet" }, { network: "baska_ag", pixel_id: "1234567" }, { network: "tiktok_events", pixel_id: "../kotu" }] };
  assert.deepEqual(pixels.sanitizePixels(hostile.pixels).map((p) => ({ ...p, events: { ...p.events } })), [{ network: "meta_capi", pixel_id: "112233445566", events: { sign_up: "CompleteRegistration" }, send_value: false }]);
  const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
  const handle = pixels.mountPixels({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", fetch: api(hostile).f, storage: memStore() });
  await handle.ready();
  for (const name of ["constructor", "to_string", "has_own_property", "bad_value"]) client.track(name);
  client.track("sign_up");
  await tick();
  const tracks = win.fbq.queue.filter((x) => x[0] === "track" && x[1] !== "PageView");
  assert.deepEqual(tracks.map((x) => x[1]), ["CompleteRegistration"]);
  handle.stop();
});
