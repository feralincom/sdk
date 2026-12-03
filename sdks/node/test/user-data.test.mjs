// E-posta/telefon eşleşmesi (saas-api 0239): özet bu süreçte üretilir, düz değer olaya ve kuyruğa girmez; yalnız reklam izniyle; Web SDK
// ve saas-api normalize kurallarıyla aynı vektörler.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { FeralinClient, hashUserData, normalizeEmail, normalizePhone } from "../dist/esm/index.js";

const sha = (text) => createHash("sha256").update(text, "utf8").digest("hex");
function fakeFetch() {
  const calls = [];
  return { calls, impl: async (url, init) => { calls.push(JSON.parse(init.body)); return new Response(JSON.stringify({ batch_id: "b1", accepted: 1, rejected: 0 }), { status: 202 }); } };
}

test("normalize ve dört özet: gmail biçimi yalnız Google için, telefon E.164 ve + işaretsiz", () => {
  assert.deepEqual(hashUserData({ email: " Jane.Doe+Haber@GMail.com", phone: "+90 (555) 111-22-33" }), {
    em: sha("jane.doe+haber@gmail.com"),
    em_google: sha("janedoe@gmail.com"),
    ph: sha("+905551112233"),
    ph_digits: sha("905551112233"),
  });
  assert.deepEqual(hashUserData({ email: "ali@example.com", phone: "05551112233" }), { em: sha("ali@example.com") });
  assert.equal(hashUserData({ email: "x" }), null);
});

test("özet yalnız reklam izniyle gider; düz değer hiçbir istekte yok; çağıranın fr_user_data değeri düşer", async () => {
  const { calls, impl } = fakeFetch();
  const client = new FeralinClient({ projectKey: "pk_test_node_unit_0001", collectUrl: "http://collector.test", fetch: impl, flushIntervalMs: 0, consent: { analytics: true } });
  client.track("sign_up", { plan: "pro" }, { userId: "uye-1", userData: { email: "Ayse@Example.com", phone: "+905551112233" }, consent: { analytics: true, advertising: true } });
  client.track("sign_up", { fr_user_data: { em: "duz@example.com" } }, { userId: "uye-2", userData: { email: "veli@example.com" } });
  client.track("fr_flag_exposure", { flag_key: "x", variant: "", enabled: true }, { userData: { email: "x@example.com" }, consent: { analytics: true, advertising: true } });
  await client.flush();
  const events = calls.flatMap((b) => b.events);
  assert.deepEqual(events[0].properties.fr_user_data, { em: sha("ayse@example.com"), ph: sha("+905551112233"), ph_digits: sha("905551112233") });
  assert.ok(!("fr_user_data" in (events[1].properties ?? {})));
  assert.ok(!("fr_user_data" in (events[2].properties ?? {})));
  assert.doesNotMatch(JSON.stringify(calls), /ayse@example\.com|veli@example|duz@example|5551112233"/i);
  await client.close?.();
});

test("ortak vektörler (Web SDK ile aynı dosya): aynı girdi aynı normalize değeri ve aynı özeti verir", () => {
  const vectors = JSON.parse(readFileSync(new URL("../../../packages/sdk-web/test/user-data-vectors.json", import.meta.url), "utf8"));
  for (const v of vectors.emails) {
    assert.equal(normalizeEmail(v.input), v.em, v.input);
    assert.deepEqual(hashUserData({ email: v.input }), v.em ? { em: sha(v.em), ...(v.em_google ? { em_google: sha(v.em_google) } : {}) } : null, v.input);
  }
  for (const v of vectors.phones) {
    assert.equal(normalizePhone(v.input), v.ph, v.input);
    assert.deepEqual(hashUserData({ phone: v.input }), v.ph ? { ph: sha(v.ph), ph_digits: sha(v.ph.slice(1)) } : null, v.input);
  }
});
