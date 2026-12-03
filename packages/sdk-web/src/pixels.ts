// Feralin Web SDK — isteğe bağlı reklam pikseli modülü (`@feralin/web/pixels`, ayrı giriş noktası; çekirdeğin 8 KB bütçesine girmez).
//
// Varsayılan yol sunucudan sunucuya gönderimdir (Meta Conversions API, TikTok Events API): siteye ağın betiği gerekmez. Proje sahibi reklam
// hedefinde "tarayıcı pikselini de yükle" seçeneğini açarsa (saas-api 0239, varsayılan kapalı) bu modül Meta Pixel (`fbq`) ve TikTok Pixel
// (`ttq`) resmî yükleyicisini sayfaya ekler ve Feralin olaylarını piksele AYNI `event_id` ile iletir; ağ pikselden ve sunucudan gelen
// aynı olayı tek sayar (Meta: `event_name` + `eventID`; TikTok: Pixel kodu + `event` + `event_id`).
//
// İlkeler:
// - Hiçbir ağ isteği (Feralin yapılandırması dahil) analitik ve reklam izni (`consent.advertising === true`) verilmeden yapılmaz.
// - İzin geri çekilince yeni olay iletilmez ve yüklü kitaplıklara iznin geri çekildiği bildirilir (`fbq('consent','revoke')`,
//   `ttq.revokeConsent()`); yüklenmiş betik sayfadan kaldırılamaz, sayfa yenilenince yüklenmez.
// - Yapılandırma (`GET /v1/ad-pixels`, herkese açık proje anahtarıyla) yalnız Pixel kimliği ve olay eşlemesi taşır; erişim anahtarı yoktur.
//   Proje çocuklara yönelik uygulama kipindeyse (COPPA) liste boştur ve hiçbir betik yüklenmez.
// - Meta'nın otomatik olay toplaması (düğme tıklamaları, sayfa üst verisi) kapatılır (`fbq('set','autoConfig',false,…)`): piksele yalnız
//   Feralin'in eşlediği olaylar gider. Sayfada zaten `fbq` ya da `ttq` varsa (site kendi pikselini kuruyorsa) o ağ için hiçbir şey yapılmaz.
// - E-posta/telefon özeti piksele gitmez (çekirdek dinleyiciye özetsiz olay verir).
import type { Consent, FeralinListener, UtpEvent } from "./index";
import { addScript, asOwn, loadPixelConfig, ownGlobals, purchaseValue } from "./pixel-config";
import type { BrowserPixel, PixelConfigOptions } from "./pixel-config";

export { PIXEL_CONFIG_CACHE_PREFIX, PIXEL_CONFIG_TTL_MS, sanitizePixels } from "./pixel-config";
export type { BrowserPixel } from "./pixel-config";

export const META_PIXEL_SRC = "https://connect.facebook.net/en_US/fbevents.js";
export const TIKTOK_PIXEL_SRC = "https://analytics.tiktok.com/i18n/pixel/events.js";
const PURCHASE_EVENT = "feralin_purchase";

export interface PixelsClient {
  subscribe(listener: FeralinListener): () => void;
  getStatus(): { consent: Consent } | null;
}

export interface PixelsOptions extends PixelConfigOptions {
  /** Çekirdek SDK örneği (`initialize` dönüşü). */
  client: PixelsClient;
}

type Queued = unknown[];
export type FbqStub = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue: Queued[]; push: unknown; loaded: boolean; version: string };
export type PixelWindow = Window & { fbq?: FbqStub; _fbq?: FbqStub; ttq?: TtqStub; TiktokAnalyticsObject?: string };
export type TtqStub = Queued[] & Record<string, unknown> & { methods: string[]; setAndDefer: (target: Record<string, unknown>, method: string) => void; load: (code: string, options?: Record<string, unknown>) => void; _i?: Record<string, unknown>; _t?: Record<string, number>; _o?: Record<string, unknown> };

const allowed = (c: Consent | null | undefined): boolean => c?.analytics === true && c.advertising === true;

/** Meta Pixel resmî temel kodunun yaptığı: `fbq` kuyruğu, `_fbq` takma adı ve `fbevents.js` betiği (asenkron). */
export function installMeta(w: PixelWindow): FbqStub {
  const n = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod(...args);
    else n.queue.push(args);
  } as FbqStub;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  w.fbq = n;
  ownGlobals.add("fbq");
  if (!w._fbq) w._fbq = n;
  addScript(META_PIXEL_SRC);
  return n;
}

const TTQ_METHODS = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie", "holdConsent", "revokeConsent", "grantConsent"];

/** TikTok Pixel resmî temel kodunun yaptığı: `ttq` kuyruğu, yöntem sarmalayıcıları ve `events.js?sdkid=<kod>&lib=ttq` betiği. */
export function installTiktok(w: PixelWindow): TtqStub {
  w.TiktokAnalyticsObject = "ttq";
  ownGlobals.add("ttq");
  const ttq = (w.ttq = (w.ttq ?? []) as TtqStub);
  ttq.methods = TTQ_METHODS;
  ttq.setAndDefer = (target, method) => {
    target[method] = (...args: unknown[]) => { (target as unknown as Queued[]).push([method, ...args]); };
  };
  for (const method of TTQ_METHODS) ttq.setAndDefer(ttq, method);
  ttq["instance"] = (code: string) => {
    const instance = (ttq._i?.[code] ?? []) as Record<string, unknown>;
    for (const method of TTQ_METHODS) ttq.setAndDefer(instance, method);
    return instance;
  };
  ttq.load = (code, options) => {
    ttq._i = ttq._i ?? {};
    const queue: Queued[] & { _u?: string } = [];
    queue._u = TIKTOK_PIXEL_SRC;
    ttq._i[code] = queue;
    ttq._t = ttq._t ?? {};
    ttq._t[code] = Date.now();
    ttq._o = ttq._o ?? {};
    ttq._o[code] = options ?? {};
    addScript(`${TIKTOK_PIXEL_SRC}?sdkid=${encodeURIComponent(code)}&lib=ttq`);
  };
  return ttq;
}

/** Satın alma olayının tutarı (yalnız `send_value` açıkken ve sözleşmeye uyan `feralin_purchase` olayında). */
function valueOf(pixel: BrowserPixel, e: UtpEvent): { value: number; currency: string } | null {
  if (!pixel.send_value || e.event_name !== PURCHASE_EVENT) return null;
  return purchaseValue(e.properties);
}

export interface PixelsHandle {
  /** Etkin pikseller: yapılandırma okunup betikler eklendiğinde biten söz; izin henüz yoksa boş liste. */
  ready(): Promise<BrowserPixel[]>;
  /** Dinleyiciyi kaldırır; yüklü betik sayfada kalır, yeni olay iletilmez. */
  stop(): void;
}

/**
 * Modülü bağlar. Reklam izni varsa (ya da verildiğinde) yapılandırmayı okur, ağın betiğini yükler ve o sayfanın görüntülenmesini bildirir;
 * sonra kuyruğa giren her eşlenmiş Feralin olayını aynı `event_id` ile piksele iletir.
 */
export function mountPixels(options: PixelsOptions): PixelsHandle {
  if (!options?.client || !options?.apiUrl || !/^pk_/.test(String(options?.projectKey ?? "").trim())) throw new Error("feralin pixels: client, apiUrl ve pk_ ile başlayan projectKey zorunlu");
  const w = (typeof window !== "undefined" ? window : undefined) as PixelWindow | undefined;
  let pixels: BrowserPixel[] = [];
  let meta: FbqStub | null = null;
  let tiktok: TtqStub | null = null;
  let granted = false;
  let stopped = false;
  let config: Promise<BrowserPixel[]> | null = null;
  /** Yükleme anındaki sayfa görüntülemesi bir sonraki görevde bildirilir; o arada çekirdeğin `page_view` olayı gelirse onun kimliği kullanılır. */
  let pagePending = false;

  const sendPage = (eventId?: string) => {
    asOwn(() => {
      if (meta) meta("track", "PageView", {}, ...(eventId ? [{ eventID: eventId }] : []));
      if (tiktok) (tiktok["page"] as (...a: unknown[]) => void)();
    });
  };

  const start = () => {
    if (stopped || !w || typeof document === "undefined") return;
    if (config) {
      // Yeniden verilen izin: yüklü kitaplıklara bildirilir.
      void config.then(() => {
        if (granted || !allowed(options.client.getStatus()?.consent) || stopped || pixels.length === 0) return;
        granted = true;
        if (meta) meta("consent", "grant");
        if (tiktok) (tiktok["grantConsent"] as () => void)();
      });
      return;
    }
    config = loadPixelConfig(options).then(({ pixels: list }) => {
      // Yapılandırma beklenirken izin geri çekilmiş olabilir: o zaman hiçbir betik yüklenmez; izin yeniden verilince yeniden okunur.
      if (stopped || !allowed(options.client.getStatus()?.consent)) {
        config = null;
        return [];
      }
      pixels = list;
      for (const pixel of list) {
        if (pixel.network === "meta_capi" && !meta && !w.fbq) {
          meta = installMeta(w);
          meta("set", "autoConfig", false, pixel.pixel_id);
          meta("init", pixel.pixel_id);
        } else if (pixel.network === "tiktok_events" && !tiktok && !w.ttq) {
          tiktok = installTiktok(w);
          tiktok.load(pixel.pixel_id);
        }
      }
      pixels = list.filter((p) => (p.network === "meta_capi" ? meta : tiktok) !== null);
      granted = pixels.length > 0;
      if (granted) {
        pagePending = true;
        setTimeout(() => { if (pagePending && granted) sendPage(); pagePending = false; }, 0);
      }
      return pixels;
    });
  };

  const forward = (e: UtpEvent) => {
    if (e.event_name === "page_view") {
      pagePending = false;
      sendPage(e.event_id);
    }
    for (const pixel of pixels) {
      // Yalnız eşlemenin kendi anahtarı: prototip zincirindeki ad (`constructor`, `toString`) olay adı sayılmaz.
      const name = Object.prototype.hasOwnProperty.call(pixel.events, e.event_name) ? pixel.events[e.event_name] : undefined;
      if (!name) continue;
      const value = valueOf(pixel, e);
      asOwn(() => {
        if (pixel.network === "meta_capi" && meta) meta("track", name, value ?? {}, { eventID: e.event_id });
        if (pixel.network === "tiktok_events" && tiktok) (tiktok["track"] as (...a: unknown[]) => void)(name, value ?? {}, { event_id: e.event_id });
      });
    }
  };

  const listener: FeralinListener = (e, consent) => {
    if (stopped) return;
    if (!allowed(consent)) {
      // Geri çekilen izin: yeni olay iletilmez, yüklü kitaplık bilgilendirilir.
      if (granted) {
        granted = false;
        if (meta) meta("consent", "revoke");
        if (tiktok) (tiktok["revokeConsent"] as () => void)();
      }
      return;
    }
    if (!config || !granted) start();
    // Olay yalnız kendi anındaki reklam izniyle iletilir; yapılandırma henüz yüklenmediyse yükleme bitince gider.
    if (e && config) {
      const event = e;
      void config.then(() => { if (granted && !stopped) forward(event); });
    }
  };

  const unsubscribe = options.client.subscribe(listener);
  if (allowed(options.client.getStatus()?.consent)) start();

  return {
    ready: () => config ?? Promise.resolve([]),
    stop() {
      stopped = true;
      unsubscribe();
    },
  };
}
