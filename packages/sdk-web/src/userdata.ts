// Feralin Web SDK — e-posta/telefon eşleşme modülü (`@feralin/web/user-data`, ayrı giriş noktası; çekirdeğin 8 KB bütçesine girmez).
// Reklam ağı sunucu dönüşümü için (saas-api migrasyonu 0239): `identify(client, userId, { email, phone })` değeri CİHAZDA normalize eder
// ve SHA-256 ile özetler, düz değeri atar ve çekirdeğe yalnız özeti verir (`client.setUserData`). Düz değer depoya yazılmaz, Feralin'e hiç
// gitmez. Çekirdek özetleri olaya `fr_user_data` olarak yalnız `consent.advertising === true` iken ekler; toplayıcı bu özelliği olay
// deposuna yazmaz, yalnız reklam ağına giden şifreli teslim gövdesine geçirir.
//
// Ağlar özetten önce farklı biçim ister; kurallar saas-api `identifier-hash.ts` ve `ad-networks.ts` ile aynıdır:
// - `em`: kenar boşlukları atılmış, küçük harfli e-posta (Meta, TikTok, Snap, Pinterest).
// - `em_google`: Google biçimi; gmail.com / googlemail.com adresinde `@` öncesindeki noktalar ve `+` ile sonrası atılır. Öteki alan
//   adlarında `em` ile aynıdır ve gönderilmez.
// - `ph`: E.164, `+` ile (TikTok, Google). Boşluk, parantez, nokta ve tire atılır; ülke kodsuz numara telefon sayılmaz (uydurulmaz).
// - `ph_digits`: E.164'ten `+` atılmış rakamlar (Meta, Snap, Pinterest).
// E-posta biçimi sunucudakinden gevşektir (yalnız `ad@alan.uzantı`): sunucu özeti açamaz, yalnız biçimini (64 onaltılı karakter) denetler.
import type { HashedUserData } from "./index";

export type { HashedUserData };
export type UserDataInput = { email?: string; phone?: string };

/** Çekirdek SDK örneğinin bu modülün kullandığı yüzü (`initialize` dönüşü). */
export interface UserDataClient {
  identify(userId: string): void;
  setUserData(data?: HashedUserData | null): void;
  getStatus(): { user_id: string | null } | null;
}

/**
 * Tek e-posta kuralı (Node SDK `sdks/node/src/user-data.ts` ile birebir; ortak vektörler `test/user-data-vectors.json`): kırp + küçük harf,
 * yerel kısım ve alan adı boşluk ve `@` içermez, alan adında en az bir nokta ve 2-24 karakterlik son parça. Ağların belgelediği normalize
 * kuralı yalnız kırp + küçük harftir; biçim denetimi yalnız e-posta olmayan değerin özetlenmesini önler.
 */
export const EMAIL_SHAPE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@.]{2,24}$/;

export function normalizeEmail(raw: unknown): string | null {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return value.length <= 254 && EMAIL_SHAPE.test(value) ? value : null;
}

/** Google biçimi: yalnız gmail.com ve googlemail.com adreslerinde `@` öncesi nokta ve `+` sonrası atılır; yerel kısım boş kalırsa null. */
export function googleEmail(email: string): string | null {
  const [local = "", domain] = email.split("@");
  if (domain !== "gmail.com" && domain !== "googlemail.com") return email;
  const stripped = (local.split("+")[0] as string).replace(/\./g, "");
  return stripped ? `${stripped}@${domain}` : null;
}

export function normalizePhone(raw: unknown): string | null {
  const value = typeof raw === "string" ? raw.trim().replace(/[\s().-]/g, "") : "";
  return /^\+[1-9]\d{7,14}$/.test(value) ? value : null;
}

/** Web Crypto SHA-256, küçük harfli onaltılı. Güvenli bağlam (https) yoksa `crypto.subtle` yoktur: hata yutulur, özet üretilmez. */
async function sha256(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Normalize eder ve özetler; geçerli değer yoksa null. Düz değer dönüşte yoktur. `digest` testler içindir. */
export async function hashUserData(input: UserDataInput | undefined, digest: (text: string) => Promise<string> = sha256): Promise<HashedUserData | null> {
  const out: HashedUserData = {};
  const email = normalizeEmail(input?.email);
  const phone = normalizePhone(input?.phone);
  if (email) {
    out.em = await digest(email);
    const google = googleEmail(email);
    if (google && google !== email) out.em_google = await digest(google);
  }
  if (phone) {
    out.ph = await digest(phone);
    out.ph_digits = await digest(phone.slice(1));
  }
  return email || phone ? out : null;
}

/**
 * Kimliği bildirir ve e-posta/telefonun özetini çekirdeğe verir. Özet asenkron hesaplanır: dönen söz bitmeden üretilen olaylar özetsiz
 * gider. Güvenli bağlam (https) yoksa özet üretilmez ve söz `false` ile biter. Telefon ülke koduyla (`+90…`) verilmelidir.
 */
export async function identify(client: UserDataClient, userId: string, input?: UserDataInput): Promise<boolean> {
  client.identify(userId);
  // Güvenli bağlam yoksa `crypto.subtle` yoktur: hata yutulur, özet üretilmez.
  const hashed = await hashUserData(input).catch((): HashedUserData | null => null);
  // Özet hesaplanırken çıkış (`reset`) ya da başka kullanıcı girişi olduysa özet yeni kimliğe yazılmaz.
  if (client.getStatus()?.user_id !== userId) return false;
  client.setUserData(hashed);
  return hashed !== null;
}
