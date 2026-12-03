// E-posta/telefon eşleşmesi (saas-api 0239) birim testleri: normalize kuralları sunucuyla (identifier-hash.ts, ad-networks.ts) aynı;
// özet cihazda üretilir, düz değer hiçbir isteğe girmez; özet yalnız reklam izniyle ve yalnız kuyruktaki kopyaya eklenir; izin geri
// çekilince bekleyen olaylardan silinir; dinleyiciye özetsiz olay gider; çekirdeğe düz değer verilirse düşer.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { stdio: "pipe" });
const url = (file) => join(root, file).replace(/\\/g, "/").replace(/^([A-Za-z]):/, "file:///$1:");
const sdk = await import(url("dist/feralin.mjs"));
const userData = await import(url("dist/feralin-userdata.mjs"));

const schemasRoot = join(root, "../schemas/utp/v1");
const ajv = new Ajv2020({ strict: true, allErrors: true }); addFormats(ajv);
ajv.addSchema(JSON.parse(readFileSync(join(schemasRoot, "event.schema.json"), "utf8")));
const validateBatch = ajv.compile(JSON.parse(readFileSync(join(schemasRoot, "batch.schema.json"), "utf8")));

const sha = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const mem = () => { const m = new Map(); return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), remove: (k) => m.delete(k) }; };
const OPTS = { projectKey: "pk_test_abc", collectUrl: "http://c", flushIntervalMs: 0, autoTrack: false, pageEngagement: false };
function fakeFetch() {
  const calls = [];
  return { calls, f: async (u, init) => { calls.push({ url: u, init }); return { status: 202, json: async () => ({}) }; } };
}

test("normalize kuralları sunucuyla aynı: e-posta küçük harf/kırp, Google gmail biçimi, telefon E.164", () => {
  assert.equal(userData.normalizeEmail("  Jane.Doe+Haber@GMail.com "), "jane.doe+haber@gmail.com");
  assert.equal(userData.normalizeEmail("gecersiz"), null);
  assert.equal(userData.googleEmail("jane.doe+haber@gmail.com"), "janedoe@gmail.com");
  assert.equal(userData.googleEmail("jane.doe+haber@example.com"), "jane.doe+haber@example.com");
  assert.equal(userData.normalizePhone("+90 (555) 111-22.33"), "+905551112233");
  // Ülke kodsuz numara telefon sayılmaz: ülke uydurulmaz.
  assert.equal(userData.normalizePhone("0555 111 22 33"), null);
});

test("dört özet ağların biçimine göre üretilir; gmail dışında Google özeti ayrıca gönderilmez", async () => {
  assert.deepEqual(await userData.hashUserData({ email: " Jane.Doe+Haber@GMail.com", phone: "+90 555 111 22 33" }), {
    em: sha("jane.doe+haber@gmail.com"),
    em_google: sha("janedoe@gmail.com"),
    ph: sha("+905551112233"),
    ph_digits: sha("905551112233"),
  });
  assert.deepEqual(await userData.hashUserData({ email: "ali@example.com" }), { em: sha("ali@example.com") });
  assert.equal(await userData.hashUserData({ email: "x", phone: "123" }), null);
  assert.equal(await userData.hashUserData(undefined), null);
});

test("özet yalnız reklam izniyle gider; düz değer hiçbir istekte yok; şemaya uyar", async () => {
  const { f, calls } = fakeFetch();
  const c = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, fetch: f, storage: mem() });
  assert.equal(await userData.identify(c, "uye-42", { email: "Ayse@Example.com", phone: "+905551112233" }), true);
  const returned = c.track("sign_up", { plan: "pro" });
  // Dönüş değeri ve dinleyici özetsizdir; özet yalnız kuyruktaki kopyadadır.
  assert.ok(!("fr_user_data" in (returned.properties ?? {})));
  c.track("fr_flag_exposure", { flag_key: "x", variant: "", enabled: true });
  await c.flush();
  const body = JSON.parse(calls[0].init.body);
  assert.equal(validateBatch(body), true, JSON.stringify(validateBatch.errors));
  assert.deepEqual(body.events[0].properties.fr_user_data, { em: sha("ayse@example.com"), ph: sha("+905551112233"), ph_digits: sha("905551112233") });
  assert.equal(body.events[0].user_id, "uye-42");
  // `fr_` sistem olaylarına eklenmez.
  assert.ok(!("fr_user_data" in (body.events[1].properties ?? {})));
  assert.doesNotMatch(calls[0].init.body, /ayse@example\.com|5551112233"/i);

  // Reklam izni yok: özet eklenmez.
  const other = fakeFetch();
  const d = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: false }, fetch: other.f, storage: mem() });
  await userData.identify(d, "uye-43", { email: "veli@example.com" });
  d.track("sign_up");
  await d.flush();
  assert.ok(!JSON.parse(other.calls[0].init.body).events[0].properties?.fr_user_data);
});

test("izin geri çekilince bekleyen olaylardan özet silinir; reset ve başka kullanıcı özeti siler", async () => {
  const storage = mem();
  const { f, calls } = fakeFetch();
  const c = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, fetch: f, storage });
  await userData.identify(c, "uye-44", { email: "kemal@example.com" });
  c.track("sign_up");
  assert.match(storage.get("fr_q_pk_test_abc"), /fr_user_data/);
  c.setConsent({ analytics: true, advertising: false });
  assert.doesNotMatch(storage.get("fr_q_pk_test_abc"), /fr_user_data/);
  c.setConsent({ analytics: true, advertising: true });
  c.track("purchase_intent");
  // İzin yeniden verilince özet (bellekte) yeniden eklenir; başka kullanıcı girişi özeti siler.
  assert.match(storage.get("fr_q_pk_test_abc"), /fr_user_data/);
  c.identify("baska-uye");
  c.track("after_switch");
  const queued = JSON.parse(storage.get("fr_q_pk_test_abc"));
  assert.ok(!("fr_user_data" in (queued.at(-1).properties ?? {})));
  c.reset();
  await c.flush();
  assert.equal(calls.length, 0);
  // Çağıranın aynı adla verdiği değer ve çekirdeğe verilen düz değer düşer.
  const g = fakeFetch();
  const d = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, fetch: g.f, storage: mem() });
  d.identify("uye-45");
  d.setUserData({ em: "duz@example.com" });
  d.track("sign_up", { fr_user_data: { em: "duz@example.com" } });
  await d.flush();
  assert.doesNotMatch(g.calls[0].init.body, /duz@example\.com|fr_user_data/);
});

test("özet hesaplanırken çıkış yapılırsa özet yeni kimliğe yazılmaz", async () => {
  const c = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, fetch: fakeFetch().f, storage: mem() });
  const pending = userData.identify(c, "uye-46", { email: "zeynep@example.com" });
  c.reset();
  assert.equal(await pending, false);
  const e = c.track("sign_up");
  assert.ok(e);
});

test("dinleyici her olayı ve izin değişikliğini alır; olay özetsizdir; kaldırılınca susar", async () => {
  const c = new sdk.Feralin({ ...OPTS, consent: { analytics: true, advertising: true }, fetch: fakeFetch().f, storage: mem() });
  await userData.identify(c, "uye-47", { email: "deniz@example.com" });
  const seen = [];
  const off = c.subscribe((e, consent) => seen.push([e?.event_name ?? null, consent.advertising, e ? JSON.stringify(e) : ""]));
  c.track("sign_up");
  c.setConsent({ analytics: true, advertising: false });
  off();
  c.track("after_off");
  assert.deepEqual(seen.map(([n, a]) => [n, a]), [["sign_up", true], [null, false]]);
  assert.doesNotMatch(seen[0][2], /fr_user_data/);
});

test("ortak vektörler (Node SDK ile aynı dosya): aynı girdi aynı normalize değeri ve aynı özeti verir", async () => {
  const vectors = JSON.parse(readFileSync(join(root, "test/user-data-vectors.json"), "utf8"));
  for (const v of vectors.emails) {
    assert.equal(userData.normalizeEmail(v.input), v.em, v.input);
    const hashed = await userData.hashUserData({ email: v.input });
    assert.deepEqual(hashed, v.em ? { em: sha(v.em), ...(v.em_google ? { em_google: sha(v.em_google) } : {}) } : null, v.input);
  }
  for (const v of vectors.phones) {
    assert.equal(userData.normalizePhone(v.input), v.ph, v.input);
    assert.deepEqual(await userData.hashUserData({ phone: v.input }), v.ph ? { ph: sha(v.ph), ph_digits: sha(v.ph.slice(1)) } : null, v.input);
  }
});
