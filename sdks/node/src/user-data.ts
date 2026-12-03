// Açık izinli e-posta/telefon eşleşmesi (reklam ağı sunucu dönüşümü, saas-api migrasyonu 0239; Web SDK `@feralin/web/user-data` ile aynı
// kurallar). `track(..., { userData: { email, phone } })` ile verilen değer BU SÜREÇTE normalize edilip SHA-256 ile özetlenir; düz değer
// kuyruğa, diske ve Feralin'e hiç gitmez. Özet olaya `fr_user_data` olarak yalnız `consent.advertising === true` iken eklenir.
//
// Ağlar özetten önce farklı biçim ister (saas-api `identifier-hash.ts`, `ad-networks.ts`):
// - `em`: kenar boşlukları atılmış, küçük harfli e-posta; `em_google`: gmail.com / googlemail.com'da `@` öncesi nokta ve `+` sonrası atılmış
//   (öteki alan adlarında gönderilmez); `ph`: E.164 (`+` ile; boşluk, parantez, nokta, tire atılır; ülke kodsuz numara telefon sayılmaz);
//   `ph_digits`: `+` atılmış E.164.
import { createHash } from "node:crypto";

export const USER_DATA_PROPERTY = "fr_user_data";

export interface UserDataInput {
  email?: string;
  phone?: string;
}

export interface HashedUserData {
  em?: string;
  em_google?: string;
  ph?: string;
  ph_digits?: string;
}

/** Tek e-posta kuralı (Web SDK `packages/sdk-web/src/userdata.ts` `EMAIL_SHAPE` ile birebir; ortak vektörler `packages/sdk-web/test/user-data-vectors.json`). */
export const EMAIL_SHAPE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@.]{2,24}$/;
const sha256 = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  return value.length <= 254 && EMAIL_SHAPE.test(value) ? value : null;
}

export function googleEmail(email: string): string | null {
  const at = email.lastIndexOf("@");
  const domain = email.slice(at + 1);
  if (domain !== "gmail.com" && domain !== "googlemail.com") return email;
  const local = (email.slice(0, at).split("+")[0] ?? "").replace(/\./g, "");
  return local === "" ? null : `${local}@${domain}`;
}

export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const stripped = raw.trim().replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(stripped) ? stripped : null;
}

/** Normalize eder ve özetler; geçerli değer yoksa null. Dönüşte düz değer yoktur. */
export function hashUserData(input: UserDataInput | undefined | null): HashedUserData | null {
  if (!input || typeof input !== "object") return null;
  const out: HashedUserData = {};
  const email = normalizeEmail(input.email);
  if (email) {
    out.em = sha256(email);
    const google = googleEmail(email);
    if (google && google !== email) out.em_google = sha256(google);
  }
  const phone = normalizePhone(input.phone);
  if (phone) {
    out.ph = sha256(phone);
    out.ph_digits = sha256(phone.slice(1));
  }
  return Object.keys(out).length ? out : null;
}
