// Reklam ağı eşleştirme kimlikleri: sunucudan sunucuya dönüşüm gönderiminin (Meta, Google, TikTok, Snap, Pinterest) istediği tıklama
// kimliği DEĞERLERİ. Yalnız `consent.advertising === true` iken okunur, saklanır ve olaya eklenir; izin yokken bu dosyadaki hiçbir işlev
// çağrılmaz (adres çubuğu ve çerez okunmaz). Özellik adları toplayıcı ve dönüşüm gönderimiyle aynıdır
// (services/saas-api/src/modules/ad-conversions/ad-networks.ts `CLICK_KEYS`); değer biçimi de aynı kuraldan geçer.
//
// Kaynaklar (resmî belgeler 28 Kasım 2026'da okundu; adresler packages/sdk-web/README.md içinde):
// - `fbc`: `_fbc` çerezi; yoksa adresteki `fbclid`'den `fb.1.<ilk görülme anı, ms>.<fbclid>` kurulur. Meta: çerez yazılmıyorsa alt alan
//   dizini 1, zaman kimliğin ilk görüldüğü andır; `fbclid` olduğu gibi kullanılır (büyük küçük harf değişmez).
// - `fbp`: yalnız `_fbp` çerezi. Meta belgesi rastgele sayıyı Meta Pixel'in ürettiğini söyler; pikselsiz sitede Feralin değer uydurmaz.
// - `gclid`, `gbraid`, `wbraid`: adres parametresi. `ttclid`: adres parametresi, yoksa `ttclid` çerezi. `ttp`: `_ttp` çerezi.
// - `sc_click_id`: `ScCid` adres parametresi. `sc_cookie1`: `_scid` çerezi.
// - `epik`: `_epik` çerezi, yoksa `epik` adres parametresi (Pinterest çerezi önerir).
// Tıklama kimliği yalnız iniş sayfasının adresindedir; dönüşüm sonraki sayfada olur. Adresten okunan değer SDK deposunda (`fr_adc`)
// saklanır: Meta ve Google 90 gün (`_fbc` ve `_gcl_*` çerez süreleri), ötekiler 30 gün. Ağın kendi çerezi her olayda yeniden okunur,
// kopyası saklanmaz. Değerler günlüğe ve hata iletisine yazılmaz.
import type { QueueStorage } from "./queue";

/** Saklanan tıklama kimliklerinin depo anahtarı. */
export const AD_CLICK_STORE_KEY = "fr_adc";
const VALUE = /^[A-Za-z0-9._~-]{4,512}$/;
const DAY_MS = 86_400_000;
/** Özellik adı, adres parametresi (küçük harf), çerez adı, adresten okunan değerin saklama günü. */
const SOURCES: ReadonlyArray<readonly [string, string, string, number]> = [
  ["fbc", "fbclid", "_fbc", 90],
  ["fbp", "", "_fbp", 0],
  ["gclid", "gclid", "", 90],
  ["gbraid", "gbraid", "", 90],
  ["wbraid", "wbraid", "", 90],
  ["ttclid", "ttclid", "ttclid", 30],
  ["ttp", "", "_ttp", 0],
  ["sc_click_id", "sccid", "", 30],
  ["sc_cookie1", "", "_scid", 0],
  ["epik", "epik", "_epik", 30],
];

/** Olaya eklenen özellik adları: fbc, fbp, gclid, gbraid, wbraid, ttclid, ttp, sc_click_id, sc_cookie1, epik. */
export const AD_CLICK_KEYS: readonly string[] = SOURCES.map((source) => source[0]);

/** Google'ın üç kimliği aynı tıklamanın biçimleridir: adreste yenisi görülünce saklanan ötekiler (eski tıklama) bırakılır. */
const GOOGLE = ["gclid", "gbraid", "wbraid"];

type Saved = Record<string, [string, number] | undefined>;

const valid = (value: unknown): string | undefined => (typeof value === "string" && VALUE.test(value) ? value : undefined);

/**
 * O anki adres, çerezler ve depodan eşleştirme kimliklerini çıkarır; adresten gelen yeni değeri depoya yazar, süresi dolanı siler.
 * Biçim dışı değer (boşluk, `=`, `%`, 4'ten kısa, 512'den uzun) atılır ve sıradaki kaynağa bakılır. Depolama hatası değeri düşürmez.
 */
export function adClickIds(href: string, cookies: string, storage: QueueStorage, now: number = Date.now()): Record<string, string> {
  const query = new Map<string, string>();
  try {
    // Parametre adı büyük küçük harfe bakmadan eşlenir (Snap `ScCid` yazar); ilk değer geçerlidir.
    new URL(href).searchParams.forEach((value, name) => {
      if (!query.has(name.toLowerCase())) query.set(name.toLowerCase(), value.trim());
    });
  } catch { /* ayrıştırılamayan adres: yalnız çerez ve depo */ }
  const jar = new Map<string, string>();
  for (const part of cookies.split(";")) {
    const at = part.indexOf("=");
    if (at > 0) jar.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  let raw: string | null = null;
  let saved: Saved = {};
  try {
    raw = storage.get(AD_CLICK_STORE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object") saved = parsed as Saved;
  } catch { /* bozuk ya da engelli depo: saklanan değer yok sayılır */ }

  const out: Record<string, string> = {};
  const keep: Saved = {};
  const newGoogleClick = GOOGLE.some((key) => valid(query.get(key)));
  for (const [key, param, cookieName, days] of SOURCES) {
    // Kaynağı olmayan satırda ad boştur: adı boş parametre ya da çerez (`?=x`) kimlik sayılmaz.
    const fromUrl = valid(param && query.get(param));
    const fromCookie = valid(cookieName && jar.get(cookieName));
    const entry = saved[key];
    // Yeni bir Google tıklamasıyla gelindiyse önceki tıklamanın saklanan kimliği gönderilmez ve silinir (en son tıklama geçerlidir).
    const superseded = newGoogleClick && !fromUrl && GOOGLE.includes(key);
    const fromStore = !superseded && Array.isArray(entry) && now - entry[1] < days * DAY_MS ? valid(entry[0]) : undefined;
    let value: string | undefined;
    if (key === "fbc") {
      // Aynı `fbclid` daha önce görüldüyse ilk görülme anı korunur; yeni tıklama yeni değer üretir.
      value = fromUrl ? valid([fromCookie, fromStore].find((known) => known?.endsWith(`.${fromUrl}`)) ?? `fb.1.${now}.${fromUrl}`) : (fromCookie ?? fromStore);
    } else {
      value = key === "epik" ? (fromCookie ?? fromUrl ?? fromStore) : (fromUrl ?? fromCookie ?? fromStore);
    }
    // Saklanan kayıt yalnız kullanılan değer oysa korunur: ağın çerezi ya da yeni tıklama onun yerine geçtiyse silinir.
    if (fromStore && value === fromStore) keep[key] = entry;
    // Çerezden de depodan da gelmeyen değer adresten gelmiştir: görüldüğü anla saklanır.
    if (value && value !== fromCookie && value !== fromStore) keep[key] = [value, now];
    if (value) out[key] = value;
  }
  try {
    const next = Object.keys(keep).length ? JSON.stringify(keep) : null;
    if (next !== raw) {
      if (next) storage.set(AD_CLICK_STORE_KEY, next);
      else storage.remove(AD_CLICK_STORE_KEY);
    }
  } catch { /* kota ya da engelli depolama */ }
  return out;
}
