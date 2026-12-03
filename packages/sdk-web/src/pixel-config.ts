// Feralin Web SDK — piksel yapılandırması (`GET /v1/ad-pixels`): `pixels`, `tags` ve `autoload` modüllerinin ortak okuyucusu.
// Yanıt yalnız herkese açık değerler taşır (ağ adı, piksel kimliği, olay eşlemesi). Aynı sayfadaki modüller tek istek paylaşır.

const FERALIN_EVENT = /^[a-z][a-z0-9_]{0,99}$/;
const NETWORK_EVENT = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const SITE_SYSTEM = /^[a-z][a-z0-9_]{0,31}$/;
const SITE_PIXEL_ID = /^[A-Za-z0-9._-]{2,128}$/;
/** Yapılandırmanın sessionStorage önbellek süresi; sunucunun `Cache-Control: private, max-age=300` değeriyle aynı. */
export const PIXEL_CONFIG_TTL_MS = 300_000;
/** Önbellek anahtarı öneki; proje anahtarının ilk 12 karakteri eklenir (çekirdeğin kuyruk anahtarı gibi). */
export const PIXEL_CONFIG_CACHE_PREFIX = "fr_px_";

export interface BrowserPixel {
  network: "meta_capi" | "tiktok_events";
  pixel_id: string;
  /** Feralin olay adı → ağın web olay adı. */
  events: Record<string, string>;
  /** Satın alma tutarı piksele de gider mi (hedefin gelir kuralı `measured`); değilse yalnız olay adı gider. */
  send_value: boolean;
}

/** Müşterinin panele ya da asistana verdiği piksel (saas-api 0265). `load`: betiği SDK eklesin mi. */
export interface SitePixel {
  system: string;
  pixel_id: string;
  load: boolean;
}

export interface PixelConfig {
  pixels: BrowserPixel[];
  sitePixels: SitePixel[];
}

export interface PixelConfigOptions {
  /** saas-api kökü, ör. https://feralin.com/api */
  apiUrl: string;
  /** Herkese açık proje anahtarı (pk_…). */
  projectKey: string;
  fetch?: typeof fetch;
  /** Testler içindir; verilmezse `sessionStorage` (yoksa önbelleksiz). */
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

type CachedConfig = PixelConfig & { at: number; etag: string | null };

/**
 * Sunucu yanıtının doğrulaması: yalnız bilinen ağ, Pixel kimliği biçimi ve olay eşlemesinde yalnız kendi anahtarları (prototip zinciri
 * değil), Feralin olay adı ve ağ olay adı biçimindeki dize değerler kalır. Eşleme prototipsiz nesnedir: `constructor` gibi bir olay adı
 * Object.prototype üyesine düşmez.
 */
export function sanitizePixels(raw: unknown): BrowserPixel[] {
  if (!Array.isArray(raw)) return [];
  const out: BrowserPixel[] = [];
  for (const item of raw as Array<Record<string, unknown>>) {
    if (!item || typeof item !== "object") continue;
    const network = item["network"];
    const pixelId = item["pixel_id"];
    if ((network !== "meta_capi" && network !== "tiktok_events") || typeof pixelId !== "string" || !/^[A-Za-z0-9]{5,40}$/.test(pixelId)) continue;
    const events = Object.create(null) as Record<string, string>;
    const source = item["events"];
    if (source && typeof source === "object" && !Array.isArray(source)) {
      for (const key of Object.keys(source)) {
        const value = (source as Record<string, unknown>)[key];
        if (FERALIN_EVENT.test(key) && typeof value === "string" && NETWORK_EVENT.test(value)) events[key] = value;
      }
    }
    out.push({ network, pixel_id: pixelId, events, send_value: item["send_value"] === true });
  }
  return out;
}

/** Site piksellerinin doğrulaması: ağ adı ve kimlik güvenli karakterlerden oluşur (kimlik betik adresine girer); en çok 20 satır. */
export function sanitizeSitePixels(raw: unknown): SitePixel[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>)
    .filter((item) => item && typeof item["system"] === "string" && SITE_SYSTEM.test(item["system"]) && typeof item["pixel_id"] === "string" && SITE_PIXEL_ID.test(item["pixel_id"]))
    .slice(0, 20)
    .map((item) => ({ system: item["system"] as string, pixel_id: item["pixel_id"] as string, load: item["load"] === true }));
}

const inflight = new Map<string, Promise<PixelConfig>>();

/**
 * Yapılandırma sekme oturumu boyunca sessionStorage'da tutulur (kişi verisi yok): süre (`PIXEL_CONFIG_TTL_MS`) dolmadan sunucuya sorulmaz.
 * Süre dolunca `If-None-Match` ile sorulur, 304 önbelleği tazeler. Böylece her sayfa görüntülemesi proje anahtarının oran kovasını
 * tüketmez. 429 ve ağ hatasında eski önbellek (varsa) kullanılır.
 */
export function loadPixelConfig(options: PixelConfigOptions): Promise<PixelConfig> {
  const key = options.projectKey.trim();
  const cacheKey = `${PIXEL_CONFIG_CACHE_PREFIX}${key.slice(0, 12)}`;
  const storage = options.storage ?? (() => { try { return typeof sessionStorage !== "undefined" ? sessionStorage : null; } catch { return null; } })();
  let cached: CachedConfig | null = null;
  try {
    const raw = JSON.parse(storage?.getItem(cacheKey) ?? "null") as (CachedConfig & { at?: unknown }) | null;
    if (raw && typeof raw.at === "number") cached = { at: raw.at, etag: typeof raw.etag === "string" ? raw.etag : null, pixels: sanitizePixels(raw.pixels), sitePixels: sanitizeSitePixels(raw.sitePixels) };
  } catch { /* bozuk önbellek yok sayılır */ }
  const write = (value: CachedConfig): CachedConfig => {
    try { storage?.setItem(cacheKey, JSON.stringify(value)); } catch { /* kota ya da engelli depolama: önbelleksiz sürer */ }
    return value;
  };
  const old = cached;
  const fallback: PixelConfig = old ?? { pixels: [], sitePixels: [] };
  const age = old ? Date.now() - old.at : -1;
  if (old && age >= 0 && age < PIXEL_CONFIG_TTL_MS) return Promise.resolve(old);
  const fetchImpl = options.fetch ?? (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  if (!fetchImpl) return Promise.resolve(fallback);
  const url = `${options.apiUrl.replace(/\/$/, "")}/v1/ad-pixels`;
  const running = options.fetch ? undefined : inflight.get(url + key);
  if (running) return running;
  const headers: Record<string, string> = { authorization: `Bearer ${key}` };
  if (old?.etag) headers["if-none-match"] = old.etag;
  const request = fetchImpl(url, { headers })
    .then(async (res): Promise<PixelConfig> => {
      if (res.status === 304 && old) return write({ ...old, at: Date.now() });
      // Anahtar iptal edildi: eski listeyle betik yüklenmez.
      if (res.status === 401 || res.status === 403) return write({ at: Date.now(), etag: null, pixels: [], sitePixels: [] });
      if (res.status !== 200) return fallback;
      const body = (await res.json()) as { pixels?: unknown; site_pixels?: unknown };
      return write({ at: Date.now(), etag: res.headers?.get?.("etag") ?? null, pixels: sanitizePixels(body?.pixels), sitePixels: sanitizeSitePixels(body?.site_pixels) });
    })
    .catch(() => fallback)
    .finally(() => inflight.delete(url + key));
  if (!options.fetch) inflight.set(url + key, request);
  return request;
}

/** Para biriminin küçük birim basamağı (TRY 2, JPY 0, KWD 3); tarayıcı bilmiyorsa 2. */
function fractionDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Sözleşmeye uyan satın alma olayının ana birim tutarı; değilse null. */
export function purchaseValue(properties: Record<string, unknown> | undefined): { value: number; currency: string } | null {
  const amount = properties?.["amount_minor"];
  const currency = properties?.["currency"];
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  const digits = fractionDigits(currency);
  return { value: Number((amount / 10 ** digits).toFixed(digits)), currency };
}

export function addScript(src: string): HTMLScriptElement {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  (document.head ?? document.documentElement).appendChild(script);
  return script;
}

/** Feralin'in kendi piksel çağrısı sürüyor mu: `tags` dinleyicisi bu çağrıları sitenin çağrısı saymaz (aynı pakette derlendiğinde). */
export const ownCall = { depth: 0 };
export function asOwn(run: () => void): void {
  ownCall.depth++;
  try { run(); } finally { ownCall.depth--; }
}

/** Feralin'in kurduğu genel nesneler (`fbq`, `ttq`): sitede kurulu sayılmaz, kuyruktaki çağrıları sitenin çağrısı sayılmaz. */
export const ownGlobals = new Set<string>();
