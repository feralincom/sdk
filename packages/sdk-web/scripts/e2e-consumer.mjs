// Temiz kurulumdan çalışan @feralin/web tüketicisi: npm pack çıktısı boş dizine kurulur, paket adıyla içe aktarılır (ESM ve
// CommonJS, alt yollar, IIFE dosyası), jsdom penceresinde gerçek services/collect'e olay gönderilir. Gerçek tarayıcı değildir;
// gerçek tarayıcı akışı Playwright ve canlı duman testindedir.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { env, installDom, runWebScenarios } from "./web-scenarios.mjs";

const require = createRequire(import.meta.url);

// CommonJS girişi ve paket haritası: kurulu paket kaynak ağaca değil node_modules altına çözülmeli.
const cjs = require("@feralin/web");
assert.equal(typeof cjs.initialize, "function");
const entry = require.resolve("@feralin/web");
assert.ok(/node_modules[\\/]@feralin[\\/]web[\\/]dist[\\/]/.test(entry), `paket node_modules altından çözülmeli: ${entry}`);
// package.json paket haritasında dışa açık değildir; kurulu kopyanın dosyası doğrudan okunur.
const manifest = JSON.parse(readFileSync(new URL("./node_modules/@feralin/web/package.json", import.meta.url), "utf8"));
assert.ok(existsSync(require.resolve("@feralin/web/snippet")), "IIFE dosyası pakette olmalı");
console.log(`  OK cjs-esm-paket: ${manifest.name}@${manifest.version}`);

// Window yokken (SSR, Node) kurulum olay üretmez ve atmaz.
const { collectUrl, projectKey } = env();
const web = await import("@feralin/web");
assert.equal(web.version, manifest.version);
const headless = web.initialize({ projectKey, collectUrl, consent: { analytics: true }, flushIntervalMs: 0 });
assert.equal(headless.getStatus().queued, 0);
headless.destroy();
console.log("  OK window-yok-sayfa-goruntulemesi-yok");

// Alt modüller ayrı giriş noktalarıdır; pakette gerçekten bulunmalı.
for (const sub of ["auto", "errors", "vitals", "flags", "replay"]) {
  const mod = await import(`@feralin/web/${sub}`);
  assert.ok(Object.keys(mod).length > 0, `@feralin/web/${sub} boş`);
}
console.log("  OK alt-moduller: auto errors vitals flags replay");

const dom = installDom();

/**
 * Reklam ağı eşleştirme kimlikleri uçtan uca: iniş sayfasının adresindeki tıklama kimliği ve ağ çerezi reklam izniyle olaya girer,
 * sonraki sayfadaki dönüşüm olayına taşınır, gerçek toplayıcıdan outbox'a ve (SDK_E2E_CLICKHOUSE_URL verildiyse) ClickHouse
 * `events.properties` alanına değişmeden ulaşır; reklam izni olmayan olayda değer hiçbir aşamada yoktur. Dönüşüm gönderimi
 * (saas-api ad-networks.ts `clickIds`) bu alanı aynı adlarla okur. Kurulu paket özelliği taşımıyorsa senaryo açıkça atlanır.
 */
async function adClickScenario() {
  if (!Array.isArray(web.AD_CLICK_KEYS)) {
    console.log(`  ATLANDI reklam-eslestirme-kimlikleri: kurulu @feralin/web@${manifest.version} bu özelliği taşımıyor`);
    return;
  }
  const { out } = env();
  const profileOut = process.env.FERALIN_E2E_PROFILE_CHECKS;
  assert.ok(profileOut, "FERALIN_E2E_PROFILE_CHECKS zorunlu");
  const expect = (line) => appendFileSync(out, line + "\n");
  // Aynı satır iki depoda denetlenir: outbox (profile_check.go) ve ClickHouse (run.mjs verifyClickHouse, `<checks>.clickhouse`).
  const expectStored = (line) => { appendFileSync(profileOut, line + "\n"); appendFileSync(`${out}.clickhouse`, line + "\n"); };
  const expectClickHouse = (line) => appendFileSync(`${out}.clickhouse`, line + "\n");
  const ids = { gclid: "Cj0KCQiA_e2e-GCLID123", fbclid: "IwAR2e2e_FBCLID-123", ttclid: "E.C.P.e2e_TTCLID-1", sccid: "5d2c7a1e-0b6f-4c1d-9a3e-7f1b2c3d4e5f", fbp: "fb.1.1764300000000.1116446470", ttp: "2bBmMeAGBUIRhWyZ6vnZCXQfVM1" };
  const origin = "https://uygulama.example.test";

  // İniş sayfası: reklam izni var. Adresteki kimlikler ve ağ çerezleri olaya girer; sayfa adresi sorgusuz gider.
  dom.reconfigure({ url: `${origin}/kampanya?gclid=${ids.gclid}&fbclid=${ids.fbclid}&ttclid=${ids.ttclid}&ScCid=${ids.sccid}&token=GIZLI` });
  document.cookie = `_fbp=${ids.fbp}; path=/`;
  document.cookie = `_ttp=${ids.ttp}; path=/`;
  const options = { projectKey, collectUrl, flushIntervalMs: 0, autoTrack: false };
  const feralin = await mount({ ...options, consent: { analytics: true, advertising: true } });
  const landing = feralin.track("page_view");
  assert.equal(landing.properties.gclid, ids.gclid);
  assert.match(landing.properties.fbc, new RegExp(`^fb\\.1\\.\\d{13}\\.${ids.fbclid}$`));
  assert.equal(landing.context.page_url, `${origin}/kampanya`);

  // Sonraki sayfa: adreste kimlik yok; saklanan değer dönüşüm olayına ulaşır, tür (fr_click_type) eklenmez.
  dom.reconfigure({ url: `${origin}/odeme/tamam` });
  const order = feralin.track("order_completed", { order_id: "ord_web_adclick_1" });
  const expected = { gclid: ids.gclid, fbc: landing.properties.fbc, fbp: ids.fbp, ttclid: ids.ttclid, ttp: ids.ttp, sc_click_id: ids.sccid };
  for (const [key, value] of Object.entries(expected)) assert.equal(order.properties[key], value, key);
  assert.equal("fr_click_type" in order.properties, false);
  let r = await feralin.flush();
  assert.deepEqual([r.status, r.accepted, r.rejected], [202, 2, 0]);
  for (const e of [landing, order]) {
    expect(`once ${e.event_id}`);
    for (const [key, value] of Object.entries(expected)) expectStored(`prop ${e.event_id} ${key}=${JSON.stringify(value)}`);
  }
  // Kaynak sınıflaması: iniş sayfası reklam tıklamasıdır; saklanan kimliği taşıyan sonraki olay o tıklamayla gelmemiştir.
  expectClickHouse(`prop ${landing.event_id} fr_click_type="gclid"`);
  expectClickHouse(`prop ${landing.event_id} fr_channel="paid_search"`);
  expectClickHouse(`noprop ${order.event_id} fr_click_type`);
  expectClickHouse(`prop ${order.event_id} fr_channel="direct"`);

  // Reklam izni geri çekilir: saklanan değer silinir, yeni olay kimlik taşımaz.
  feralin.setConsent({ analytics: true, advertising: false });
  const denied = feralin.track("order_completed", { order_id: "ord_web_adclick_2" });
  for (const key of web.AD_CLICK_KEYS) assert.equal(key in denied.properties, false, key);
  r = await feralin.flush();
  assert.deepEqual([r.status, r.accepted], [202, 1]);
  expect(`once ${denied.event_id}`);
  for (const key of Object.keys(expected)) expectStored(`noprop ${denied.event_id} ${key}`);
  expectStored(`prop ${denied.event_id} order_id="ord_web_adclick_2"`);
  await release({ projectKey, collectUrl });

  // SDK dışı istemci reklam izni olmadan kimlik gönderirse toplayıcı olayı kabul eder ama değeri olay deposuna yazmaz.
  const rawId = `01JD${Date.now().toString(36).toUpperCase().padStart(22, "0")}`.slice(0, 26);
  const raw = { event_id: rawId, event_name: "order_completed", occurred_at: new Date().toISOString(), platform: "web", schema_version: 1, consent: { analytics: true }, context: { page_url: `${origin}/odeme/tamam` }, properties: { order_id: "ord_web_adclick_ham", gclid: ids.gclid, fbp: ids.fbp } };
  const res = await fetch(`${collectUrl}/v1/batch`, { method: "POST", headers: { "content-type": "application/json", "x-feralin-project-key": projectKey, "idempotency-key": `adclick-${rawId}` }, body: JSON.stringify({ events: [raw] }) });
  assert.equal(res.status, 202);
  assert.equal((await res.json()).accepted, 1);
  expect(`once ${rawId}`);
  expectClickHouse(`noprop ${rawId} gclid`);
  expectClickHouse(`noprop ${rawId} fbp`);
  expectClickHouse(`prop ${rawId} order_id="ord_web_adclick_ham"`);
  console.log(`  OK reklam-eslestirme-kimlikleri: ${JSON.stringify({ landing: landing.event_id, order: order.event_id, izinsiz: denied.event_id, ham: rawId, anahtarlar: Object.keys(expected) })}`);
}

// Çekirdek tekil örnek kullanır: yeniden initialize öncekini yok eder. `active` bağdaştırıcılardaki tutamağın karşılığıdır.
let current;
async function mount(options) {
  const client = web.initialize(options);
  current = client;
  Object.defineProperty(client, "active", { get: () => current === client });
  return client;
}
async function release() {
  current?.destroy();
  current = undefined;
}

await runWebScenarios({ mount, release, label: "web" });
await adClickScenario();
console.log("web tüketici: tüm senaryolar geçti");
process.exit(0);
