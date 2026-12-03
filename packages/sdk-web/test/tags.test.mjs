// Site pikselleri modülü (saas-api 0265) birim testleri: izin kapısı, sitede kurulu pikselin sayımı, eksik pikselin yüklenmesi, çift sayım
// ve çift yükleme olmaması, sunucudaki katalogla eşitlik ve sunulan snippet'in kendiliğinden yükleyicisi. Gerçek ağ isteği yoktur.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import vm from "node:vm";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { stdio: "pipe" });
const url = (file) => join(root, file).replace(/\\/g, "/").replace(/^([A-Za-z]):/, "file:///$1:");
const sdk = await import(url("dist/feralin.mjs"));
const tags = await import(url("dist/feralin-tags.mjs"));

const mem = () => { const m = new Map(); return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), remove: (k) => m.delete(k) }; };
const session = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const OPTS = { projectKey: "pk_test_abc", collectUrl: "http://c", flushIntervalMs: 0, autoTrack: false, pageEngagement: false, fetch: async () => ({ status: 202, json: async () => ({}) }) };
const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

function world(win = {}) {
  const scripts = [];
  const head = { appendChild: (el) => { scripts.push(el.src); } };
  const noop = () => undefined;
  globalThis.window = { addEventListener: noop, removeEventListener: noop, innerWidth: 1280, innerHeight: 800, ...win };
  globalThis.document = { head, documentElement: head, createElement: () => ({}), addEventListener: noop, removeEventListener: noop, visibilityState: "visible", readyState: "complete", title: "Kayıt", referrer: "", cookie: "" };
  globalThis.location = new URL("https://site.test/kayit?gizli=1");
  return { scripts, win: globalThis.window };
}
function setup({ sitePixels, consent = { analytics: true, advertising: true }, win, store = session() }) {
  const env = world(win);
  const calls = [];
  const client = new sdk.Feralin({ ...OPTS, consent, storage: mem() });
  const events = [];
  client.subscribe((e) => { if (e?.event_name === "fr_pixel_event") events.push(`${e.properties.system}:${e.properties.pixel_event}:${e.properties.source}`); });
  const handle = tags.mountTags({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", storage: store, loadDelayMs: 1, fetch: async (u) => { calls.push(u); return { status: 200, json: async () => ({ pixels: [], site_pixels: sitePixels }) }; } });
  return { ...env, client, events, calls, handle };
}
/** Sitenin kendi kurduğu, betiği gelmiş piksel. */
const siteFbq = () => { const seen = []; const fbq = Object.assign((...a) => { seen.push(a); return "ok"; }, { queue: [] }); return { fbq, seen }; };

test("analitik izni yoksa istek, betik ve olay yok; yalnız analitik izniyle sayılır ama betik eklenmez", async () => {
  const none = setup({ sitePixels: [{ system: "meta", pixel_id: "112233445566", load: true }], consent: { analytics: false } });
  await wait();
  assert.deepEqual([none.calls, none.scripts, none.events], [[], [], []]);
  none.handle.stop();

  const { fbq } = siteFbq();
  const only = setup({ sitePixels: [{ system: "meta", pixel_id: "112233445566", load: true }, { system: "snap", pixel_id: "1a2b3c4d-1111-2222-3333-abcdefabcdef", load: true }], consent: { analytics: true }, win: { fbq } });
  await wait();
  only.win.fbq("track", "Lead");
  assert.deepEqual(only.scripts, []);
  assert.deepEqual(only.events, ["meta:detected:site", "meta:Lead:site"]);
  // Reklam izni sonradan gelince yalnız sitede olmayan ağ yüklenir.
  only.client.setConsent({ analytics: true, advertising: true });
  await wait();
  assert.deepEqual(only.scripts, ["https://sc-static.net/scevent.min.js"]);
  only.handle.stop();
});

test("sitede kurulu piksel: çağrı bozulmadan geçer, parametre okunmaz, sayfa görüntüleme ziyarette bir kez, ikinci kez yüklenmez", async () => {
  const { fbq, seen } = siteFbq();
  const store = session();
  const a = setup({ sitePixels: [{ system: "meta", pixel_id: "112233445566", load: true }], win: { fbq }, store });
  await wait();
  assert.equal(a.win.fbq("track", "PageView"), "ok");
  a.win.fbq("track", "PageView");
  a.win.fbq("track", "Purchase", { value: 10, currency: "TRY", em: "kisi@ornek.test" }, { eventID: "1" });
  a.win.fbq("trackCustom", "kisi@ornek.test");
  a.win.fbq("init", "998877665544");
  assert.equal(seen.length, 5);
  assert.deepEqual(a.scripts, []);
  assert.deepEqual(a.events, ["meta:detected:site", "meta:page_view:site", "meta:Purchase:site", "meta:custom:site"]);
  a.handle.stop();
  a.win.fbq("track", "Lead");
  assert.equal(a.events.length, 4);
  // Aynı sekme oturumunda yeni sayfa: "kurulu" ve sayfa görüntüleme yeniden yazılmaz.
  const second = siteFbq();
  const b = setup({ sitePixels: [{ system: "meta", pixel_id: "112233445566", load: false }], win: { fbq: second.fbq }, store });
  await wait();
  b.win.fbq("track", "PageView");
  b.win.fbq("track", "Lead");
  assert.deepEqual(b.events, ["meta:Lead:site"]);
  b.handle.stop();
});

test("her ağın çağrı biçimi okunur; kuyruktaki ve sonradan değişen nesnedeki çağrılar da sayılır", async () => {
  const fn = (queue, items = []) => Object.assign(() => undefined, { [queue]: items });
  const ttq = Object.assign([["page"], ["track", "Contact"]], { page() {}, track() {} });
  const win = {
    ttq, snaptr: fn("queue", [["track", "ADD_CART"]]), pintrk: fn("queue"), twq: fn("queue"), lintrk: fn("q"), uetq: [], rdt: fn("callQueue"), ym: fn("a"), _tfa: [], criteo_q: [],
    amzn: fn("q", [[["trackEvent", "Signup"], 1]]), spdt: fn("q"), oaiq: fn("q"), axon: fn("operationQueue"), qp: fn("qp"), _tmr: [], obApi: fn("q"), kwaiq: Object.assign([], { page() {}, track() {} }), dataLayer: [{ event: "gtm.js" }],
  };
  const names = tags.WATCHABLE_SYSTEMS.filter((s) => s !== "meta");
  const t = setup({ sitePixels: names.map((system) => ({ system, pixel_id: "abc123", load: false })), win });
  await wait();
  const w = t.win;
  w.ttq.track("SubmitForm"); w.kwaiq.track("purchase"); w.pintrk("track", "checkout"); w.twq("event", "tw-abc-def"); w.lintrk("track", { conversion_id: 5 });
  w.uetq.push("event", "signup", {}); w.rdt("track", "SignUp"); w.ym(123456, "reachGoal", "satin-al"); w._tfa.push({ notify: "event", name: "lead" });
  w.criteo_q.push({ event: "setAccount", account: 1 }, { event: "trackTransaction" }); w.spdt("lead"); w.oaiq("measure", "order_created", { amount: 5 }); w.axon("track", "purchase");
  w.qp("track", "Generic"); w._tmr.push({ type: "reachGoal", goal: "kayit" }); w.obApi("track", "Kayit"); w.dataLayer.push({ event: "sepete_ekle" });
  (function gtag() { w.dataLayer.push(arguments); })("event", "generate_lead", { value: 1 });
  const got = new Set(t.events);
  for (const expected of [
    "tiktok:page_view:site", "tiktok:Contact:site", "tiktok:SubmitForm:site", "kwai:purchase:site", "snap:ADD_CART:site", "pinterest:checkout:site", "x:tw-abc-def:site", "linkedin:conversion:site",
    "microsoft_uet:signup:site", "reddit:SignUp:site", "yandex_metrica:satin-al:site", "taboola:lead:site", "criteo:trackTransaction:site", "amazon:Signup:site", "spotify:lead:site", "openai:order_created:site",
    "axon:purchase:site", "quora:Generic:site", "vk:kayit:site", "outbrain:Kayit:site", "google_tag:generate_lead:site", "google_tag_manager:detected:site", "google_tag_manager:sepete_ekle:site",
  ]) assert.ok(got.has(expected), `${expected} yok: ${[...got].join(" ")}`);
  assert.ok(![...got].some((e) => e.startsWith("google_tag:sepete")));
  // Betik gelince nesne değişir (UET): yeniden bakışta yeni nesne de sarılır.
  w.uetq = { push() {} };
  await wait(300);
  w.uetq.push("event", "yeni_hedef", {});
  assert.ok(t.events.includes("microsoft_uet:yeni_hedef:site"));
  t.handle.stop();
});

test("eksik piksel resmî adresten yüklenir; kayıt ve satın alma aynı kimlikle iletilir, Feralin'in çağrısı sitenin çağrısı sayılmaz", async () => {
  const ids = { meta: "112233445566", tiktok: "C4ABCDEFGHIJ0123", google_tag: "AW-123456789", reddit: "a2_abc123", taboola: "1654321", yandex_metrica: "98765432" };
  const t = setup({ sitePixels: Object.entries(ids).map(([system, pixel_id]) => ({ system, pixel_id, load: true })) });
  await wait();
  assert.deepEqual(t.scripts.sort(), [
    "https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=C4ABCDEFGHIJ0123&lib=ttq", "https://cdn.taboola.com/libtrc/unip/1654321/tfa.js", "https://connect.facebook.net/en_US/fbevents.js",
    "https://mc.yandex.ru/metrika/tag.js", "https://www.googletagmanager.com/gtag/js?id=AW-123456789", "https://www.redditstatic.com/ads/pixel.js?pixel_id=a2_abc123",
  ]);
  const sign = t.client.track("sign_up");
  t.client.trackRevenue({ transactionId: "t1", amountMinor: 1250, currency: "TRY" });
  t.client.trackRevenue({ transactionId: "t2", amountMinor: 0, currency: "TRY", purchaseType: "subscription_cancel" });
  await wait();
  const q = t.win.fbq.queue;
  assert.deepEqual(q.find((c) => c[1] === "CompleteRegistration"), ["track", "CompleteRegistration", {}, { eventID: sign.event_id }]);
  assert.equal(q.filter((c) => c[1] === "Purchase").length, 1);
  const purchase = q.find((c) => c[1] === "Purchase");
  assert.deepEqual(purchase[2], { value: 12.5, currency: "TRY" });
  assert.ok(t.events.includes("meta:sign_up:feralin") && t.events.includes("tiktok:purchase:feralin"));
  assert.ok(!t.events.some((e) => e.endsWith(":site")), t.events.join(" "));
  // İzin geri çekilince yeni olay gitmez, ağa bildirilir.
  t.client.setConsent({ analytics: true, advertising: false });
  const before = q.length;
  assert.deepEqual(q[before - 1], ["consent", "revoke"]);
  t.client.track("sign_up");
  await wait();
  assert.equal(q.length, before);
  t.handle.stop();
});

test("izin çekilince: inen UET betiği başlamaz, Yandex sayacı sökülür, sitenin kendi Google izin kaydı ezilmez", async () => {
  const dataLayer = [["consent", "default", { ad_storage: "denied" }]];
  const t = setup({ sitePixels: [{ system: "microsoft_uet", pixel_id: "97012345", load: true }, { system: "yandex_metrica", pixel_id: "98765432", load: true }, { system: "google_tag", pixel_id: "AW-123456789", load: true }], win: { dataLayer } });
  const elements = [];
  globalThis.document.createElement = () => { const el = {}; elements.push(el); return el; };
  await wait();
  let started = 0;
  t.win.UET = class { constructor() { started++; } push() {} };
  t.client.setConsent({ analytics: true, advertising: false });
  elements.find((el) => String(el.src).includes("bat.bing.com")).onload();
  assert.equal(started, 0);
  assert.ok(t.win.ym.a.some((call) => call[0] === 98765432 && call[1] === "destruct"));
  const consentCalls = t.win.dataLayer.filter((call) => call[0] === "consent");
  assert.ok(!consentCalls.some((call) => call[1] === "default" && call[2].ad_storage === "granted"));
  assert.ok(consentCalls.some((call) => call[1] === "update" && call[2].ad_storage === "denied"));
  t.handle.stop();
});

test("iptal edilmiş anahtarda eski piksel listesi kullanılmaz", async () => {
  const env = world();
  const store = session();
  store.setItem("fr_px_pk_test_abc", JSON.stringify({ at: 1, etag: null, pixels: [], sitePixels: [{ system: "meta", pixel_id: "112233445566", load: true }] }));
  const client = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, storage: mem() });
  const handle = tags.mountTags({ client, apiUrl: "https://feralin.test/api", projectKey: "pk_test_abc", storage: store, loadDelayMs: 1, fetch: async () => ({ status: 401 }) });
  await wait();
  assert.deepEqual(env.scripts, []);
  handle.stop();
});

test("sayfa başına olay sınırı; bozuk yapılandırma düşer; olay adı kuralı", async () => {
  const { fbq } = siteFbq();
  const t = setup({ sitePixels: [{ system: "meta", pixel_id: "112233445566" }, { system: "x", pixel_id: "a b\"><script>", load: true }, { system: "../", pixel_id: "abc", load: true }, null], win: { fbq } });
  await wait();
  for (let i = 0; i < 300; i++) t.win.fbq("track", "Lead");
  assert.equal(t.events.length, tags.PIXEL_EVENTS_PER_PAGE);
  assert.deepEqual(t.scripts, []);
  t.handle.stop();
  assert.equal(tags.pixelEventName("PAGE_VIEW"), "page_view");
  assert.equal(tags.pixelEventName("tel 05321234567"), "custom");
  assert.equal(tags.pixelEventName("tel 0532 123 45 67"), "custom");
  assert.equal(tags.pixelEventName("<b>"), "custom");
  assert.equal(tags.pixelEventName(5), null);
});

test("yüklenebilen ve sayılabilen ağlar sunucu kataloğuyla aynıdır", () => {
  const source = readFileSync(join(root, "../../services/saas-api/src/modules/ad-conversions/pixel-catalog.ts"), "utf8");
  const rows = [...source.matchAll(/\bid: '([a-z_]+)', label: '[^']+', support: '(load|watch)'/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map((r) => r[0]).sort(), [...tags.WATCHABLE_SYSTEMS].sort());
  assert.deepEqual(rows.filter((r) => r[1] === "load").map((r) => r[0]).sort(), [...tags.LOADABLE_SYSTEMS].sort());
});

test("sunulan snippet: piksel tanımlı projede tags modülü iner, tanımsızda ve tags:false iken inmez", async () => {
  const code = readFileSync(join(root, "dist/feralin-autoload.iife.js"), "utf8");
  const run = async (sitePixels, options = {}) => {
    const scripts = [];
    let listener;
    const client = { consent: { analytics: false }, getStatus() { return { consent: this.consent }; }, subscribe(l) { listener = l; return () => undefined; } };
    const mounted = [];
    const win = { feralin: { initialize: () => client, track: () => "t" } };
    const ctx = vm.createContext({ window: win, URL, setTimeout, fetch: async (u) => { scripts.push(`GET ${u}`); return { status: 200, json: async () => ({ pixels: [], site_pixels: sitePixels }) }; }, document: { currentScript: { src: "https://feralin.test/sdk/feralin.iife.js" }, head: { appendChild: (el) => { scripts.push(el.src); win.feralinTags = { mountTags: (o) => { mounted.push(o); return { stop() {} }; } }; el.onload?.(); setTimeout(() => el.onload?.(), 0); } }, createElement: () => ({}) } });
    vm.runInContext(code, ctx);
    assert.equal(win.feralin.track(), "t");
    win.feralin.initialize({ projectKey: "pk_test_abc", ...options });
    await wait(10);
    assert.deepEqual(scripts, []);
    client.consent = { analytics: true };
    listener?.(null, client.consent);
    await wait(20);
    return { scripts, mounted };
  };
  const on = await run([{ system: "meta", pixel_id: "112233445566", load: true }]);
  assert.deepEqual(on.scripts, ["GET https://feralin.test/api/v1/ad-pixels", "https://feralin.test/sdk/feralin-tags.iife.js"]);
  assert.equal(on.mounted.length, 1);
  assert.equal(on.mounted[0].projectKey, "pk_test_abc");
  assert.deepEqual((await run([])).scripts, ["GET https://feralin.test/api/v1/ad-pixels"]);
  assert.deepEqual((await run([{ system: "meta", pixel_id: "112233445566", load: true }], { tags: false })).scripts, []);
});
