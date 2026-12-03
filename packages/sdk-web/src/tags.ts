// Feralin Web SDK — site pikselleri modülü (`@feralin/web/tags`, ayrı giriş noktası; çekirdeğin 8 KB bütçesine girmez).
//
// Müşteri bir reklam ağının piksel kodunu Feralin'e verir (panel, MCP ya da yapay zekâ asistanı). Sunucu koddan yalnız ağın adını ve herkese
// açık piksel kimliğini saklar; bu modül o listeyi okur ve iki iş yapar:
// 1. SAYAR: sitede kurulu pikselin çağrılarını dinler ve her çağrıyı `fr_pixel_event` olarak yazar (yalnız ağ, olay adı ve kaynak). Çağrının
//    parametreleri (tutar, e-posta, telefon, ürün) okunmaz. Gelire ve satın alma sayısına karışmaz.
// 2. YÜKLER: `load: true` olan ağın resmî betiğini kendi sabit yükleyicisiyle ekler ve sayfa görüntüleme, kayıt ve satın almayı iletir.
//
// İlkeler:
// - Müşterinin yapıştırdığı kod hiçbir zaman çalışmaz; betik adresleri bu dosyada sabittir.
// - Analitik izni yoksa hiçbir şey yapılmaz; betik ancak reklam izni de varsa eklenir. İzin geri çekilince iletim ve sayım durur.
// - Sitede aynı ağ zaten kuruluysa ikinci kez yüklenmez. Kontrol sayfa yüklendikten sonra yapılır ki sitenin geç gelen etiketi de görülsün.
// - Feralin'in kendi ilettiği çağrı dinleyicide ikinci kez sayılmaz (`ownCall`).
// - Sayfa görüntüleme ve "kurulu" bilgisi ziyaret (sekme oturumu) başına bir kez yazılır: olay kotasını ikiye katlamasın.
import type { Consent, FeralinListener, UtpEvent } from "./index";
import { addScript, asOwn, loadPixelConfig, ownCall, ownGlobals, purchaseValue } from "./pixel-config";
import type { PixelConfigOptions, SitePixel } from "./pixel-config";
import { installMeta, installTiktok, mountPixels } from "./pixels";
import type { FbqStub, PixelWindow, TtqStub } from "./pixels";

export const PIXEL_EVENT_NAME = "fr_pixel_event";
/** Betik eklenmeden önce sitenin kendi etiketine tanınan süre (sayfa yüklendikten sonra). */
export const TAG_LOAD_DELAY_MS = 1_000;
/** Sayfa başına en çok bu kadar piksel olayı yazılır: döngüye giren bir etiket olay kotasını tüketmesin. */
export const PIXEL_EVENTS_PER_PAGE = 100;
/** Sonradan gelen etiketleri yakalamak için yeniden bakma anları (ms). */
const RESCAN_MS = [0, 250, 1_000, 2_500, 5_000, 10_000, 20_000];
const SEEN_PREFIX = "fr_pxs_";

type Args = unknown[];
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Win = Window & Record<string, Any>;
type Reader = (args: Args) => unknown;

export interface TagsClient {
  track(eventName: string, properties?: Record<string, unknown>): unknown;
  subscribe(listener: FeralinListener): () => void;
  getStatus(): { consent: Consent } | null;
}

export interface TagsOptions extends PixelConfigOptions {
  client: TagsClient;
  /** Testler içindir. */
  loadDelayMs?: number;
}

const PAGE = "page_view";
const verb = (name: string, index = 1): Reader => (a) => (a[0] === name ? a[index] : null);
/** Ağ → [genel nesne, nesnenin türü, çağrıdan olay adını okuyan işlev]. Tür: `fn` işlev, `push` dizi, `methods` yöntemli nesne. */
const WATCH: Readonly<Record<string, readonly [string, "fn" | "push" | "methods", Reader]>> = {
  meta: ["fbq", "fn", (a) => (/^track(Custom)?$/.test(String(a[0])) ? a[1] : /^trackSingle/.test(String(a[0])) ? a[2] : null)],
  tiktok: ["ttq", "methods", (a) => (a[0] === "page" ? PAGE : a[0] === "track" ? a[1] : null)],
  kwai: ["kwaiq", "methods", (a) => (a[0] === "page" ? PAGE : a[0] === "track" ? a[1] : null)],
  // gtag çağrısı dataLayer'a `arguments` olarak girer; GTM olayı `{event: …}` nesnesidir.
  google_tag: ["dataLayer", "push", (a) => { const c = a[0] as Any; return c?.[0] === "event" ? c[1] : c?.[0] === "config" ? PAGE : null; }],
  google_tag_manager: ["dataLayer", "push", (a) => { const name = (a[0] as Any)?.event; return typeof name !== "string" ? null : name === "gtm.js" ? "detected" : name.startsWith("gtm.") ? null : name; }],
  snap: ["snaptr", "fn", verb("track")],
  pinterest: ["pintrk", "fn", (a) => (a[0] === "page" ? PAGE : a[0] === "track" ? a[1] : null)],
  x: ["twq", "fn", (a) => (a[0] === "config" ? PAGE : a[0] === "event" || a[0] === "track" ? a[1] : null)],
  linkedin: ["lintrk", "fn", (a) => (a[0] === "track" ? "conversion" : null)],
  microsoft_uet: ["uetq", "push", (a) => (a[0] === "pageLoad" ? PAGE : a[0] === "event" ? a[1] : null)],
  reddit: ["rdt", "fn", verb("track")],
  yandex_metrica: ["ym", "fn", (a) => (a[1] === "hit" || a[1] === "init" ? PAGE : a[1] === "reachGoal" ? a[2] : null)],
  taboola: ["_tfa", "push", (a) => ((a[0] as Any)?.notify === "event" ? (a[0] as Any).name : null)],
  criteo: ["criteo_q", "push", (a) => a.map((x) => (x as Any)?.event).find((e) => typeof e === "string" && /^(view|track)/.test(e))],
  amazon: ["amzn", "fn", verb("trackEvent")],
  spotify: ["spdt", "fn", (a) => (a[0] === "conf" || a[0] === "consent" || a[0] === "init" ? null : a[0])],
  openai: ["oaiq", "fn", verb("measure")],
  axon: ["axon", "fn", verb("track")],
  quora: ["qp", "fn", verb("track")],
  vk: ["_tmr", "push", (a) => { const c = a[0] as Any; return c?.type === "reachGoal" ? c.goal : c?.type; }],
  outbrain: ["obApi", "fn", verb("track")],
};

/** Ağların sayfa görüntülemeye verdiği adlar tek ada iner. */
const PAGE_NAMES = /^(page_?view(ed)?|page|page_?visit|page_?load|view|viewpage)$/i;

/** Olay adı: yalnız güvenli karakterler. Uzun sayı ya da tanınmayan biçim (kişi verisi olabilir) `custom` olur. */
export function pixelEventName(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  if (PAGE_NAMES.test(raw)) return PAGE;
  return /^[A-Za-z][A-Za-z0-9 _.:-]{0,63}$/.test(raw) && raw.replace(/\D/g, "").length < 6 ? raw : "custom";
}

const argsOf = (item: Any): Args => {
  const list: Args = item && typeof item === "object" && typeof item.length === "number" ? Array.from(item as ArrayLike<unknown>) : [item];
  // Amazon kuyruğu `[arguments, zaman]` tutar.
  const first = list[0] as Any;
  return first && typeof first === "object" && typeof first.length === "number" && typeof first[0] === "string" ? Array.from(first as ArrayLike<unknown>) : list;
};

// ---------------------------------------------------------------------------------------------------------------- yükleyiciler

type Kind = "page" | "signup" | "purchase";
type Money = { value: number; currency: string } | null;
interface Loaded {
  /** İzin geri çekildi ya da yeniden verildi. */
  consent?: (granted: boolean) => void;
  send(kind: Kind, id: string, money: Money): void;
}

/** Ağların ortak temel kodu: çağrıları betik gelene kadar kuyruklayan işlev. `call`: betiğin işlevi üstlendiği alan. */
function stub(w: Win, name: string, queue: string, call?: string): Any {
  const fn: Any = (...args: Args) => (call && fn[call] ? fn[call](...args) : (fn[queue] = fn[queue] || []).push(args));
  fn[queue] = [];
  w[name] = fn;
  return (...args: Args) => w[name](...args);
}

const KIND = { page: 0, signup: 1, purchase: 2 } as const;

const LOADERS: Readonly<Record<string, (w: Win, ids: string[]) => Loaded>> = {
  meta(w, ids) {
    installMeta(w as unknown as PixelWindow);
    const fbq: FbqStub = ((...a: Args) => w["fbq"](...a)) as FbqStub;
    for (const id of ids) { fbq("set", "autoConfig", false, id); fbq("init", id); }
    fbq("track", "PageView");
    return {
      consent: (on) => fbq("consent", on ? "grant" : "revoke"),
      send: (kind, id, money) => { if (kind !== "purchase" || money) fbq("track", ["PageView", "CompleteRegistration", "Purchase"][KIND[kind]], money ?? {}, { eventID: id }); },
    };
  },
  tiktok(w, ids) {
    const base = installTiktok(w as unknown as PixelWindow);
    for (const id of ids) base.load(id);
    const ttq = () => w["ttq"] as TtqStub & Any;
    ttq().page();
    return {
      consent: (on) => (on ? ttq().grantConsent() : ttq().revokeConsent()),
      send: (kind, id, money) => { if (kind === "page") ttq().page(); else if (kind === "signup" || money) ttq().track(kind === "signup" ? "CompleteRegistration" : "Purchase", money ?? {}, { event_id: id }); },
    };
  },
  google_tag(w, ids) {
    w["dataLayer"] = w["dataLayer"] || [];
    // Google etiketi dizi değil `arguments` nesnesi bekler.
    const gtag: (...a: Args) => void = function () { w["dataLayer"].push(arguments); }; // eslint-disable-line prefer-rest-params
    w["gtag"] = w["gtag"] || gtag;
    const consent = (mode: string, v: string) => gtag("consent", mode, { ad_storage: v, ad_user_data: v, ad_personalization: v, analytics_storage: v });
    // Sitenin kendi izin aracı (GTM ile) karar yazmışsa ona dokunulmaz.
    const managed = (w["dataLayer"] as Any[]).some((c) => c?.[0] === "consent");
    if (!managed) consent("default", "granted");
    gtag("js", new Date());
    for (const id of ids) gtag("config", id);
    addScript(`https://www.googletagmanager.com/gtag/js?id=${ids[0]}`);
    // Sayfa görüntülemeyi (tek sayfalı uygulamada da) Google etiketi kendi yapar.
    return {
      consent: (on) => { if (!managed || !on) consent("update", on ? "granted" : "denied"); },
      send: (kind, id, money) => { if (kind === "signup") gtag("event", "sign_up", { send_to: ids }); else if (kind === "purchase" && money) gtag("event", "purchase", { ...money, transaction_id: id, send_to: ids }); },
    };
  },
  snap(w, ids) {
    const s = stub(w, "snaptr", "queue", "handleRequest");
    addScript("https://sc-static.net/scevent.min.js");
    for (const id of ids) s("init", id);
    s("track", "PAGE_VIEW");
    return { send: (kind, id, money) => { if (kind !== "purchase" || money) s("track", ["PAGE_VIEW", "SIGN_UP", "PURCHASE"][KIND[kind]], { ...(money ? { price: money.value, currency: money.currency, transaction_id: id } : {}), client_dedup_id: id }); } };
  },
  pinterest(w, ids) {
    const p = stub(w, "pintrk", "queue");
    w["pintrk"].version = "3.0";
    addScript("https://s.pinimg.com/ct/core.js");
    p("load", ids[0]);
    p("page");
    return {
      consent: (on) => p("setconsent", on),
      send: (kind, id, money) => { if (kind === "page") p("page"); else if (kind === "signup" || money) p("track", kind === "signup" ? "signup" : "checkout", { ...money, event_id: id }); },
    };
  },
  x(w, ids) {
    const t = stub(w, "twq", "queue", "exe");
    w["twq"].version = "1.1";
    addScript("https://static.ads-twitter.com/uwt.js");
    for (const id of ids) t("config", id);
    // X dönüşümü panelde üretilen olay kodu ister; yalnız kimlikle sayfa görüntüleme ölçülür.
    return { send: () => undefined };
  },
  linkedin(w, ids) {
    w["_linkedin_partner_id"] = ids[0];
    w["_linkedin_data_partner_ids"] = [...(w["_linkedin_data_partner_ids"] ?? []), ...ids];
    stub(w, "lintrk", "q");
    addScript("https://snap.licdn.com/li.lms-analytics/insight.min.js");
    return { send: () => undefined };
  },
  microsoft_uet(w, ids) {
    w["uetq"] = w["uetq"] || [];
    let allowed = true;
    addScript("https://bat.bing.com/bat.js").onload = () => {
      // İzin, betik inerken geri çekilmiş olabilir.
      if (!allowed) return;
      w["uetq"] = new w["UET"]({ ti: ids[0], enableAutoSpaTracking: false, q: w["uetq"] });
      asOwn(() => w["uetq"].push("pageLoad"));
    };
    return {
      consent: (on) => { allowed = on; w["uetq"].push("consent", "update", { ad_storage: on ? "granted" : "denied" }); },
      send: (kind, id, money) => { if (kind === "signup") w["uetq"].push("event", "sign_up", { event_id: id }); else if (kind === "purchase" && money) w["uetq"].push("event", "purchase", { revenue_value: money.value, currency: money.currency, event_id: id }); },
    };
  },
  reddit(w, ids) {
    const r = stub(w, "rdt", "callQueue", "sendEvent");
    addScript(`https://www.redditstatic.com/ads/pixel.js?pixel_id=${ids[0]}`);
    r("init", ids[0], { useDecimalCurrencyValues: true });
    r("track", "PageVisit");
    return { send: (kind, id, money) => { if (kind !== "purchase" || money) r("track", ["PageVisit", "SignUp", "Purchase"][KIND[kind]], { ...money, conversionId: id }); } };
  },
  yandex_metrica(w, ids) {
    const y = stub(w, "ym", "a");
    w["ym"].l = Date.now();
    addScript("https://mc.yandex.ru/metrika/tag.js");
    // Oturum kaydı, tıklama haritası ve bağlantı izleme kapalıdır: yalnız sayfa ve hedef gider.
    const start = () => { for (const id of ids) y(Number(id), "init", { webvisor: false, clickmap: false, trackLinks: false, accurateTrackBounce: false }); };
    start();
    return {
      // Sayaç izin çekilince sökülür, yeniden verilince kurulur.
      consent: (on) => { if (on) start(); else for (const id of ids) y(Number(id), "destruct"); },
      send: (kind, _id, money) => { for (const id of ids) { if (kind === "page") y(Number(id), "hit", location.href.split(/[?#]/)[0]); else if (kind === "signup" || money) y(Number(id), "reachGoal", kind === "signup" ? "sign_up" : "purchase", money ? { order_price: money.value, currency: money.currency } : {}); } },
    };
  },
  taboola(w, ids) {
    w["_tfa"] = w["_tfa"] || [];
    const t = (name: string, extra: object = {}) => w["_tfa"].push({ notify: "event", name, id: Number(ids[0]), ...extra });
    t(PAGE);
    addScript(`https://cdn.taboola.com/libtrc/unip/${ids[0]}/tfa.js`);
    return { send: (kind, id, money) => { if (kind === "page") t(PAGE); else if (kind === "signup") t("complete_registration"); else if (money) t("make_purchase", { revenue: money.value, currency: money.currency, orderid: id }); } };
  },
  spotify(w, ids) {
    const s = stub(w, "spdt", "q");
    addScript("https://pixel.byspotify.com/ping.min.js");
    s("conf", { key: ids[0] });
    s("view", {});
    return { send: (kind, id, money) => { if (kind === "page") s("view", {}); else if (kind === "purchase" && money) s("purchase", { ...money, event_id: id }); } };
  },
  openai(w, ids) {
    const o = stub(w, "oaiq", "q");
    addScript("https://bzrcdn.openai.com/sdk/oaiq.min.js");
    o("init", { pixelId: ids[0] });
    o("measure", "page_viewed");
    return { send: (kind) => { if (kind === "page") o("measure", "page_viewed"); } };
  },
  axon(w, ids) {
    const a = stub(w, "axon", "operationQueue", "performOperation");
    w["axon"].eventKey = ids[0];
    w["axon"].ts = Date.now();
    addScript("https://s.axon.ai/pixel.js");
    a("init");
    a("track", PAGE);
    return { send: (kind) => { if (kind !== "purchase") a("track", kind === "page" ? PAGE : "sign_up"); } };
  },
};

/** SDK'nın yükleyebildiği ağlar; sunucudaki katalogla (`support: 'load'`) aynı kümedir, test eşler. */
export const LOADABLE_SYSTEMS: readonly string[] = Object.keys(LOADERS);
export const WATCHABLE_SYSTEMS: readonly string[] = Object.keys(WATCH);

const SIGNUP = /^(sign_?up|register|registration|complete_registration)$/;
const kindOf = (e: UtpEvent): Kind | null => (e.event_name === PAGE ? "page" : e.event_name === "feralin_purchase" ? (e.properties?.["purchase_type"] === "subscription_cancel" ? null : "purchase") : SIGNUP.test(e.event_name) ? "signup" : null);

export interface TagsHandle {
  /** Yapılandırma okununca projenin piksel listesi; izin yoksa boş. */
  ready(): Promise<SitePixel[]>;
  stop(): void;
}

/** Modülü bağlar. Tarayıcı pikseli açık reklam dönüşüm hedeflerini (`mountPixels`) de aynı anda bağlar. */
export function mountTags(options: TagsOptions): TagsHandle {
  const { client } = options;
  const conversions = mountPixels(options);
  const w = (typeof window !== "undefined" ? window : undefined) as Win | undefined;
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  const wrapped = new WeakSet<object>();
  const backlogRead = new Set<string>();
  const loaded = new Map<string, Loaded>();
  let config: Promise<SitePixel[]> | null = null;
  let stopped = false;
  let granted = false;
  let sent = 0;

  const consent = () => client.getStatus()?.consent;
  const analytics = () => consent()?.analytics === true;
  const ads = () => analytics() && consent()?.advertising === true;

  /** Sekme oturumunda bir kez yazılan olaylar; depo engelliyse sayfa başına bir kez. */
  const seen = new Set<string>();
  const firstTime = (key: string): boolean => {
    if (seen.has(key)) return false;
    seen.add(key);
    try {
      const store = options.storage ?? (typeof sessionStorage !== "undefined" ? sessionStorage : null);
      if (store?.getItem(SEEN_PREFIX + key)) return false;
      store?.setItem(SEEN_PREFIX + key, "1");
    } catch { /* depo engelli: sayfa başına bir kez */ }
    return true;
  };

  const count = (system: string, name: unknown, source: "site" | "feralin") => {
    const event = pixelEventName(name);
    if (!event || stopped || !analytics() || sent >= PIXEL_EVENTS_PER_PAGE) return;
    if ((event === PAGE || event === "detected") && !firstTime(`${system}_${event}_${source}`)) return;
    sent++;
    client.track(PIXEL_EVENT_NAME, { system, pixel_event: event, source });
  };

  const observe = (systems: readonly string[], args: Args) => {
    if (ownCall.depth > 0) return;
    // Sayım hiçbir koşulda sitenin kendi pikselini bozmaz.
    try { for (const system of systems) count(system, WATCH[system]![2](args), "site"); } catch { /* yok sayılır */ }
  };

  /** Sitede kurulu pikselin genel nesnesini sarar; nesne betik gelince değişirse yeniden sarılır. */
  const wrap = (global: string, kind: "fn" | "push" | "methods", systems: readonly string[]) => {
    const target = w?.[global];
    if (!target || (typeof target !== "function" && typeof target !== "object")) return;
    const note = (args: Args) => observe(systems, args);
    if (!backlogRead.has(global)) {
      backlogRead.add(global);
      const own = ownGlobals.has(global) || systems.some((s) => loaded.has(s));
      if (global !== "dataLayer" && !own) for (const system of systems) count(system, "detected", "site");
      const queue = kind === "fn" ? target.queue ?? target.callQueue ?? target.operationQueue ?? target.q ?? target.a : target;
      // UET kuyruğu çağrıyı düz parçalar hâlinde tutar; geriye dönük okunamaz.
      if (Array.isArray(queue) && global !== "uetq" && !own) for (const item of [...queue]) note(kind === "push" ? [item] : argsOf(item));
    }
    const hook = (owner: Any, key: string, prefix: Args) => {
      const original = owner[key];
      if (typeof original !== "function" || wrapped.has(original)) return;
      const proxy = new Proxy(original, { apply(fn, self, args: Args) { note([...prefix, ...args]); return Reflect.apply(fn, self, args); } });
      wrapped.add(proxy);
      try { owner[key] = proxy; } catch { /* salt okunur nesne: sayılamaz */ }
    };
    if (kind === "fn") hook(w, global, []);
    else if (kind === "push") hook(target, "push", []);
    else for (const method of ["page", "track"]) hook(target, method, [method]);
  };

  const load = (list: readonly SitePixel[]) => {
    if (!w || stopped || !ads()) return;
    granted = true;
    for (const [system, start] of Object.entries(LOADERS)) {
      const ids = list.filter((p) => p.system === system && p.load).map((p) => p.pixel_id);
      const global = WATCH[system]![0];
      // Sitede aynı ağ zaten kurulu: yalnız sayılır. dataLayer başka Google ürününde de bulunur; gtag işlevine bakılır.
      const present = system === "google_tag" ? w["gtag"] : system === "linkedin" ? w["lintrk"] ?? w["_linkedin_data_partner_ids"] : w[global];
      if (ids.length === 0 || loaded.has(system) || present) continue;
      asOwn(() => loaded.set(system, start(w, ids)));
      count(system, PAGE, "feralin");
    }
  };

  const scan = (list: readonly SitePixel[]) => {
    const groups = new Map<string, string[]>();
    for (const system of new Set(list.map((p) => p.system))) {
      const watch = WATCH[system];
      if (watch) groups.set(watch[0], [...(groups.get(watch[0]) ?? []), system]);
    }
    for (const [global, systems] of groups) wrap(global, WATCH[systems[0]!]![1], systems);
  };

  const begin = () => {
    if (config || stopped || !w || typeof document === "undefined") return;
    config = loadPixelConfig(options).then(({ sitePixels }) => {
      if (stopped || !analytics()) { config = null; return []; }
      if (sitePixels.length === 0) return sitePixels;
      for (const ms of RESCAN_MS) timers.push(setTimeout(() => { if (!stopped) scan(sitePixels); }, ms));
      const schedule = () => timers.push(setTimeout(() => { load(sitePixels); scan(sitePixels); }, options.loadDelayMs ?? TAG_LOAD_DELAY_MS));
      if (document.readyState === "complete") schedule();
      else w.addEventListener("load", schedule, { once: true });
      return sitePixels;
    });
  };

  const unsubscribe = client.subscribe((e, c) => {
    if (stopped) return;
    const on = c?.analytics === true && c.advertising === true;
    if (on !== granted && loaded.size > 0) {
      granted = on;
      for (const item of loaded.values()) asOwn(() => item.consent?.(on));
    }
    if (c?.analytics !== true) return;
    const first = !config;
    begin();
    // Reklam izni sonradan verildi: betikler o anda eklenir.
    if (!first && !e && on && loaded.size === 0) void config?.then(load);
    const kind = e && on ? kindOf(e) : null;
    if (!e || !kind) return;
    for (const [system, item] of loaded) {
      asOwn(() => item.send(kind, e.event_id, kind === "purchase" ? purchaseValue(e.properties) : null));
      if (kind !== "page") setTimeout(() => count(system, kind === "signup" ? "sign_up" : "purchase", "feralin"), 0);
    }
  });
  if (analytics()) begin();

  return {
    ready: () => config ?? Promise.resolve([]),
    stop() {
      stopped = true;
      for (const t of timers) clearTimeout(t);
      unsubscribe();
      conversions.stop();
    },
  };
}
