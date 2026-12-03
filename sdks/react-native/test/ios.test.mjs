// iOS dalları ve iki platformun ortak yeni yüzeyi (push, ESP linki, ATT, dönüşüm değeri): sahte yerel modülle. Gerçek iOS köprüsünün
// Swift mantığı test/ios/BridgeTests.swift ile (Linux'ta) sınanır; React'e bağlı katman Mac'te Xcode ile derlenir.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { createFeralin, isUninstallCheck, SDK_NAME, SDK_VERSION } = require("../dist/core.js");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const KEY = "pk_test_rn_ios_0001";
const CONFIG = { projectKey: KEY, collectUrl: "https://collect.example.com" };
const APNS = "0a".repeat(32);
const FCM = "fGcm-Token_123:APA91bExampleExampleExample";

function fakeNative(overrides = {}) {
  const calls = [];
  const resolved = (name, value) => async (...args) => {
    calls.push([name, ...args]);
    return value;
  };
  return {
    calls,
    initialize: resolved("initialize", true),
    setConsent: (...args) => void calls.push(["setConsent", ...args]),
    optOut: () => void calls.push(["optOut"]),
    track: resolved("track", "01EVENT"),
    screen: resolved("screen", "01SCREEN"),
    identify: (...args) => void calls.push(["identify", ...args]),
    reset: () => void calls.push(["reset"]),
    flush: resolved("flush", { sent: 1, accepted: 1, rejected: 0, status: 202, batchId: "b1" }),
    getStatus: resolved("getStatus", { initialized: true, sdk: SDK_NAME, version: SDK_VERSION, queued: 0, consent: { analytics: true }, anonymousId: null, sessionId: "s", userId: null }),
    consumeDeferredDeepLink: resolved("consumeDeferredDeepLink", { status: "delivered", path: "/urun/42" }),
    handleShortLink: resolved("handleShortLink", { destination: "/urun/42", linkCode: "kampanya", hasClickId: true }),
    setPushToken: resolved("setPushToken", "01PUSH"),
    trackPushOpen: resolved("trackPushOpen", "01OPEN"),
    resolveTrackedLink: resolved("resolveTrackedLink", "https://marka.fera.fly/kampanya"),
    ...overrides,
  };
}

/** iOS yerel modülü: ortak yüzey ve yalnız iOS'ta olan yöntemler. */
function iosNative(overrides = {}) {
  const native = fakeNative();
  const resolved = (name, value) => async (...args) => {
    native.calls.push([name, ...args]);
    return value;
  };
  return Object.assign(native, {
    bindInstall: resolved("bindInstall", { status: "received", installId: "ins_1" }),
    getTrackingAuthorizationStatus: resolved("getTrackingAuthorizationStatus", "authorized"),
    updateConversionValue: resolved("updateConversionValue", { adAttributionKit: "called", skAdNetwork: "not_supported" }),
    ...overrides,
  });
}

test("iOS: yerel modül varken SDK açılır; iOS'a özgü yapılandırma alanları doğrulanıp iletilir", async () => {
  const native = iosNative();
  const api = createFeralin(native, "ios");
  assert.equal(
    await api.initialize({
      ...CONFIG,
      consent: { analytics: true, advertising: true },
      attribution: { apiUrl: "https://api.example.com", projectId: "prj_1", fazla: 1 },
      skan: true,
      captureStoreKitTransactions: true,
      metaAppId: "1234567890",
    }),
    true,
  );
  assert.deepEqual(native.calls[0][1], {
    projectKey: KEY,
    collectUrl: CONFIG.collectUrl,
    wrapperName: SDK_NAME,
    wrapperVersion: SDK_VERSION,
    consent: { analytics: true, advertising: true },
    metaAppId: "1234567890",
    attribution: { apiUrl: "https://api.example.com", projectId: "prj_1" },
    skan: true,
    captureStoreKitTransactions: true,
  });
  assert.equal(await api.track("level_up", { level: 3 }), "01EVENT");
  assert.equal(await api.screen("home"), "01SCREEN");
  api.identify("u1");
  api.optOut();
  assert.equal((await api.getStatus()).unavailable, null);
  assert.deepEqual((await api.flush()).status, 202);
});

test("iOS: geçersiz attribution ve false bayraklar yüke girmez", async () => {
  const native = iosNative();
  const api = createFeralin(native, "ios");
  await api.initialize({ ...CONFIG, attribution: { apiUrl: "ftp://x", projectId: "prj_1" }, skan: false, captureStoreKitTransactions: "evet" });
  const payload = native.calls[0][1];
  assert.equal("attribution" in payload, false);
  assert.equal("skan" in payload, false);
  assert.equal("captureStoreKitTransactions" in payload, false);
});

test("iOS: bindInstall, ertelenmiş bağlantı ve kısa link yerel sonucu taşır", async () => {
  const native = iosNative();
  const api = createFeralin(native, "ios");
  assert.deepEqual(await api.bindInstall(), { status: "not_initialized", installId: null });
  await api.initialize(CONFIG);
  assert.deepEqual(await api.bindInstall(), { status: "received", installId: "ins_1" });
  assert.deepEqual(await api.consumeDeferredDeepLink(), { status: "delivered", path: "/urun/42" });
  assert.deepEqual(await api.handleShortLink("https://marka.fera.fly/kampanya"), { destination: "/urun/42", linkCode: "kampanya", hasClickId: true });

  const pending = createFeralin(iosNative({ consumeDeferredDeepLink: async () => ({ status: "not_configured", path: null }) }), "ios");
  await pending.initialize(CONFIG);
  assert.deepEqual(await pending.consumeDeferredDeepLink(), { status: "not_configured", path: null });
});

test("Android: bindInstall unsupported, ATT unavailable, dönüşüm değeri not_supported (dürüst no-op, yerel çağrı yok)", async () => {
  const native = fakeNative();
  const api = createFeralin(native, "android");
  await api.initialize(CONFIG);
  const before = native.calls.length;
  assert.deepEqual(await api.bindInstall(), { status: "unsupported", installId: null });
  assert.equal(await api.getTrackingAuthorizationStatus(), "unavailable");
  assert.deepEqual(await api.updateConversionValue({ fine: 3 }), { adAttributionKit: "not_supported", skAdNetwork: "not_supported" });
  assert.equal(native.calls.length, before);
});

test("ATT durumu: iOS yerel değeri döner, bilinmeyen değer unavailable sayılır; başlatma gerekmez", async () => {
  const api = createFeralin(iosNative({ getTrackingAuthorizationStatus: async () => "denied" }), "ios");
  assert.equal(await api.getTrackingAuthorizationStatus(), "denied");
  const odd = createFeralin(iosNative({ getTrackingAuthorizationStatus: async () => "garip" }), "ios");
  assert.equal(await odd.getTrackingAuthorizationStatus(), "unavailable");
  const broken = createFeralin(iosNative({ getTrackingAuthorizationStatus: async () => { throw new Error("x"); } }), "ios");
  assert.equal(await broken.getTrackingAuthorizationStatus(), "unavailable");
});

test("updateConversionValue: girdi doğrulanır, varsayılanlar eklenir, yerel sonuç süzülür", async () => {
  const native = iosNative();
  const api = createFeralin(native, "ios");
  assert.deepEqual(await api.updateConversionValue({ fine: 1 }), { adAttributionKit: "not_initialized", skAdNetwork: "not_initialized" });
  await api.initialize(CONFIG);
  for (const bad of [{ fine: 64 }, { fine: -1 }, { fine: 1.5 }, { fine: 1, coarse: "huge" }, null, {}]) {
    assert.deepEqual(await api.updateConversionValue(bad), { adAttributionKit: "invalid", skAdNetwork: "invalid" });
  }
  assert.deepEqual(await api.updateConversionValue({ fine: 12, coarse: "high", lock: true }), { adAttributionKit: "called", skAdNetwork: "not_supported" });
  assert.deepEqual(native.calls.at(-1), ["updateConversionValue", { fine: 12, coarse: "high", lock: true }]);
  await api.updateConversionValue({ fine: 0 });
  assert.deepEqual(native.calls.at(-1), ["updateConversionValue", { fine: 0, coarse: "low", lock: false }]);

  const odd = createFeralin(iosNative({ updateConversionValue: async () => ({ adAttributionKit: "garip" }) }), "ios");
  await odd.initialize(CONFIG);
  assert.deepEqual(await odd.updateConversionValue({ fine: 1 }), { adAttributionKit: "failed", skAdNetwork: "failed" });
});

test("setPushToken: Android FCM belirteci, iOS yalnız onaltılı APNs belirteci; kırpılır, bozuk biçim yerel katmana gitmez", async () => {
  const android = fakeNative();
  const a = createFeralin(android, "android");
  assert.equal(await a.setPushToken(FCM), null, "başlatılmadan gitmez");
  await a.initialize(CONFIG);
  assert.equal(await a.setPushToken(` ${FCM} `), "01PUSH");
  assert.deepEqual(android.calls.at(-1), ["setPushToken", FCM]);
  const before = android.calls.length;
  for (const bad of ["kısa", "boşluk var boşluk var boşluk var", "x".repeat(4097), 42, null]) assert.equal(await a.setPushToken(bad), null);
  assert.equal(android.calls.length, before);

  const ios = iosNative();
  const i = createFeralin(ios, "ios");
  await i.initialize(CONFIG);
  assert.equal(await i.setPushToken(APNS), "01PUSH");
  assert.deepEqual(ios.calls.at(-1), ["setPushToken", APNS]);
  const iosBefore = ios.calls.length;
  assert.equal(await i.setPushToken(FCM), null, "iOS'ta FCM belirteci APNs belirteci değildir");
  assert.equal(await i.setPushToken("0a".repeat(15) + "0"), null);
  assert.equal(ios.calls.length, iosBefore);
});

test("trackPushOpen: yalnız dizgi değerler köprüye gider; kaldırma ölçümü bildirimi açılış sayılmaz", async () => {
  for (const os of ["android", "ios"]) {
    const native = os === "ios" ? iosNative() : fakeNative();
    const api = createFeralin(native, os);
    assert.equal(await api.trackPushOpen({ utm_campaign: "bahar" }), null, "başlatılmadan gitmez");
    await api.initialize(CONFIG);
    assert.equal(await api.trackPushOpen({ utm_campaign: "bahar", fr_push_id: "p1", badge: 3, aps: { alert: "gizli" }, bos: null }), "01OPEN");
    assert.deepEqual(native.calls.at(-1), ["trackPushOpen", { utm_campaign: "bahar", fr_push_id: "p1" }]);
    const before = native.calls.length;
    assert.equal(await api.trackPushOpen({ fr_uninstall_check: "1", utm_campaign: "x" }), null);
    assert.equal(await api.trackPushOpen(null), null);
    assert.equal(await api.trackPushOpen("metin"), null);
    assert.equal(native.calls.length, before);
  }
  assert.equal(isUninstallCheck({ fr_uninstall_check: "1" }), true);
  assert.equal(isUninstallCheck({ fr_uninstall_check: 1 }), false);
  assert.equal(isUninstallCheck(null), false);
  assert.equal(createFeralin(undefined, "ios").isUninstallCheck({ fr_uninstall_check: "1" }), true);
});

test("resolveTrackedLink: başlatma gerektirmez; yalnız https yerel katmana gider, hata ya da boş sonuçta özgün adres döner", async () => {
  for (const os of ["android", "ios"]) {
    const native = os === "ios" ? iosNative() : fakeNative();
    const api = createFeralin(native, os);
    assert.equal(await api.resolveTrackedLink("https://click.esp.example/ls/abc"), "https://marka.fera.fly/kampanya");
    assert.deepEqual(native.calls.at(-1), ["resolveTrackedLink", "https://click.esp.example/ls/abc"]);
    const before = native.calls.length;
    assert.equal(await api.resolveTrackedLink("http://click.esp.example/a"), "http://click.esp.example/a");
    assert.equal(await api.resolveTrackedLink("uygulama://ac"), "uygulama://ac");
    assert.equal(await api.resolveTrackedLink(""), "");
    assert.equal(await api.resolveTrackedLink(42), "");
    assert.equal(native.calls.length, before);
  }
  const broken = createFeralin(fakeNative({ resolveTrackedLink: async () => { throw new Error("x"); } }), "android");
  assert.equal(await broken.resolveTrackedLink("https://a.example/x"), "https://a.example/x");
  const empty = createFeralin(fakeNative({ resolveTrackedLink: async () => null }), "android");
  assert.equal(await empty.resolveTrackedLink("https://a.example/x"), "https://a.example/x");
  assert.equal(await createFeralin(undefined, "ios").resolveTrackedLink("https://a.example/x"), "https://a.example/x");
});

// Üç kaynak aynı yüzeyi anlatmalı: TS `NativeBridge`, Android `@ReactMethod` listesi, iOS `RCT_EXTERN_METHOD` listesi.
test("köprü eşliği: iOS yöntemleri Android yöntemlerini kapsar, ikisi de NativeBridge ile aynıdır; Swift seçicileri kayıtla eşleşir", () => {
  const kotlin = readFileSync(join(root, "android/src/main/kotlin/com/feralin/reactnative/FeralinReactModule.kt"), "utf8");
  const objc = readFileSync(join(root, "ios/Module/FeralinReactNative.m"), "utf8");
  const swift = readFileSync(join(root, "ios/Module/FeralinReactNative.swift"), "utf8");
  const core = readFileSync(join(root, "src/core.ts"), "utf8");

  const androidMethods = [...kotlin.matchAll(/@ReactMethod\s+fun (\w+)\(/g)].map((m) => m[1]).sort();
  const externs = [...objc.matchAll(/RCT_EXTERN_METHOD\(([^\n]+)\)\n/g)].map((m) => m[1]);
  const iosMethods = externs.map((signature) => /^(\w+)/.exec(signature)[1]).sort();
  const bridgeBlock = /export interface NativeBridge \{([\s\S]*?)\n\}/.exec(core)[1];
  const bridgeMethods = [...bridgeBlock.matchAll(/^\s{2}(\w+)\??\(/gm)].map((m) => m[1]).sort();

  const iosOnly = ["bindInstall", "getTrackingAuthorizationStatus", "trackFirstOpen", "updateConversionValue"];
  assert.deepEqual(iosMethods, bridgeMethods, "iOS kaydı NativeBridge ile aynı olmalı");
  assert.deepEqual(androidMethods, bridgeMethods.filter((name) => !iosOnly.includes(name)), "Android, yalnız iOS'a özgü dört yöntem dışında aynı olmalı");

  // Her kayıt için Swift tarafında aynı Objective-C seçicisi bulunmalı (yanlış seçici çalışma anında "unrecognized selector" olur).
  for (const signature of externs) {
    const labels = [...signature.matchAll(/(\w+):/g)].map((m) => m[1]);
    const name = /^(\w+)/.exec(signature)[1];
    if (labels.length === 0) {
      assert.match(swift, new RegExp(`@objc\\s+func ${name}\\(\\)`), `${name} Swift'te yok`);
    } else {
      const selector = labels.map((label) => `${label}:`).join("");
      assert.ok(swift.includes(`@objc(${selector})`), `${selector} Swift'te yok`);
    }
  }
});

test("paket: iOS dosyaları yayımlanır, podspec sürümü package.json'dan okur ve Swift çekirdeğiyle aynı alt sürümü ister", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const entry of ["ios/Bridge", "ios/Module", "ios/Feralin", "feralin-react-native.podspec"]) assert.ok(pkg.files.includes(entry), entry);
  assert.equal(pkg.version, SDK_VERSION);
  const podspec = readFileSync(join(root, "feralin-react-native.podspec"), "utf8");
  assert.match(podspec, /s\.version = package\['version'\]/);
  const swiftPackage = readFileSync(join(root, "../swift/Package.swift"), "utf8");
  const minimum = /\.iOS\(\.v(\d+)\)/.exec(swiftPackage)[1];
  assert.match(podspec, new RegExp(`s\\.ios\\.deployment_target = '${minimum}\\.0'`));
  const config = require("../react-native.config.js");
  assert.notEqual(config.dependency.platforms.ios, null, "iOS autolinking açık olmalı");
});

test("çocuk kipi, izin süresi ve reklam kimliği seçenekleri yerel katmana gider; geçersiz süre yapılandırma hatasıdır", async () => {
  for (const os of ["android", "ios"]) {
    const native = fakeNative();
    const api = createFeralin(native, os);
    assert.equal(await api.initialize({ ...CONFIG, childDirected: true, consentMaxAgeDays: 180, collectAdvertisingId: true, autoTrackFirstOpen: false }), true);
    const payload = native.calls[0][1];
    assert.deepEqual([payload.childDirected, payload.consentMaxAgeDays, payload.collectAdvertisingId, payload.autoTrackFirstOpen], [true, 180, true, false]);
  }
  for (const bad of [0, 3651, 1.5, "30"]) {
    const native = fakeNative();
    const api = createFeralin(native, "android");
    assert.equal(await api.initialize({ ...CONFIG, consentMaxAgeDays: bad }), false);
    assert.equal(native.calls.length, 0);
    assert.match((await api.getStatus()).unavailable, /consentMaxAgeDays/);
  }
  const plain = fakeNative();
  await createFeralin(plain, "android").initialize({ ...CONFIG, childDirected: "evet" });
  for (const key of ["childDirected", "consentMaxAgeDays", "collectAdvertisingId", "autoTrackFirstOpen"]) assert.equal(key in plain.calls[0][1], false);
});

test("identify e-posta ve telefonu yalnız yerel çekirdeğe verir; JS özet üretmez, eski yerel modülde düz kimlik gider", async () => {
  const native = fakeNative({ identifyWithUserData: (...args) => void native.calls.push(["identifyWithUserData", ...args]) });
  const api = createFeralin(native, "android");
  api.identify("uye-0", { email: "once@example.com" });
  assert.equal(native.calls.length, 0);
  await api.initialize(CONFIG);
  api.identify("uye-1", { email: "ayse@example.com", phone: 5, baska: "x" });
  assert.deepEqual(native.calls.at(-1), ["identifyWithUserData", "uye-1", { email: "ayse@example.com" }]);
  api.identify("uye-1");
  assert.deepEqual(native.calls.at(-1), ["identify", "uye-1"]);
  const before = native.calls.length;
  api.identify("", { email: "ayse@example.com" });
  api.identify("u".repeat(129), { email: "ayse@example.com" });
  assert.equal(native.calls.length, before);
  const old = fakeNative();
  const oldApi = createFeralin(old, "android");
  await oldApi.initialize(CONFIG);
  oldApi.identify("uye-2", { email: "ayse@example.com" });
  assert.deepEqual(old.calls.at(-1), ["identify", "uye-2"]);
  const broken = fakeNative({ identifyWithUserData: () => { throw new Error("köprü"); } });
  const brokenApi = createFeralin(broken, "ios");
  await brokenApi.initialize(CONFIG);
  assert.doesNotThrow(() => brokenApi.identify("uye-3", { email: "ayse@example.com" }));
});

test("izin yeniden onayı, süre durumu ve iOS ilk açılışı", async () => {
  const native = fakeNative({
    confirmAdvertisingConsent: () => void native.calls.push(["confirmAdvertisingConsent"]),
    trackFirstOpen: async (...args) => { native.calls.push(["trackFirstOpen", ...args]); return "01FIRST"; },
    getStatus: async () => ({ initialized: true, advertisingConsentExpired: true }),
  });
  const api = createFeralin(native, "ios");
  assert.equal(await api.trackFirstOpen({ advertisingId: "x" }), null);
  assert.equal((await api.getStatus()).advertisingConsentExpired, false);
  await api.initialize(CONFIG);
  api.confirmAdvertisingConsent();
  assert.deepEqual(native.calls.at(-1), ["confirmAdvertisingConsent"]);
  assert.equal((await api.getStatus()).advertisingConsentExpired, true);
  assert.equal(await api.trackFirstOpen({ advertisingId: "38400000-8cf0-11bd-b23e-10b96e40000d", fazla: 1 }), "01FIRST");
  assert.deepEqual(native.calls.at(-1), ["trackFirstOpen", { advertisingId: "38400000-8cf0-11bd-b23e-10b96e40000d" }]);
  const android = createFeralin(fakeNative(), "android");
  await android.initialize(CONFIG);
  assert.equal(await android.trackFirstOpen(), null);
  assert.doesNotThrow(() => android.confirmAdvertisingConsent());
});
