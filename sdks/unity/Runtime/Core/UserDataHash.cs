using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

namespace Feralin.Unity
{
    /// <summary>
    /// Reklam ağı eşleşmesi için düz e-posta/telefon (<see cref="FeralinClient.Identify(string, UserData)"/>). Değer cihazda normalize edilip
    /// SHA-256 ile özetlenir ve atılır: kuyruğa, diske, günlüğe ve ağa yazılmaz. Telefon ülke koduyla (<c>+90…</c>) verilmelidir.
    /// </summary>
    public sealed class UserData
    {
        /// <summary>Girdi oluşturur; verilmeyen alan <c>null</c> kalır.</summary>
        public UserData(string email = null, string phone = null)
        {
            Email = email;
            Phone = phone;
        }

        internal string Email { get; }
        internal string Phone { get; }

        /// <summary>Düz değer günlüklere ve hata dökümlerine düşmesin.</summary>
        public override string ToString() => "UserData";
    }

    /// <summary>
    /// Açık izinli e-posta/telefon özeti (saas-api migrasyonu 0239). Web SDK (<c>packages/sdk-web/src/userdata.ts</c>) ve Node SDK ile aynı
    /// normalize kuralı ve aynı SHA-256 özeti; ortak vektörler <c>packages/sdk-web/test/user-data-vectors.json</c>.
    /// <c>em</c>: kırpılmış küçük harfli e-posta; <c>em_google</c>: gmail.com / googlemail.com'da <c>@</c> öncesi nokta ve <c>+</c> sonrası
    /// atılmış biçim (öteki alan adlarında yoktur); <c>ph</c>: E.164 (<c>+</c> ile); <c>ph_digits</c>: <c>+</c> atılmış E.164.
    /// </summary>
    internal static class UserDataHash
    {
        /// <summary>Olay özelliği: toplayıcı onu olay deposuna yazmaz, yalnız reklam ağına giden teslim gövdesine geçirir.</summary>
        public const string PropertyName = "fr_user_data";

        private const int MaxEmailLength = 254;
        private const string Hex = "0123456789abcdef";

        /// <summary>Geçerli değer yoksa <c>null</c>. Dönüşte düz değer yoktur.</summary>
        public static Dictionary<string, object> Hash(UserData input)
        {
            var result = new Dictionary<string, object>(StringComparer.Ordinal);
            var email = NormalizeEmail(input?.Email);
            if (email != null)
            {
                result["em"] = Sha256(email);
                var google = GoogleEmail(email);
                if (google != null && google != email)
                {
                    result["em_google"] = Sha256(google);
                }
            }
            var phone = NormalizePhone(input?.Phone);
            if (phone != null)
            {
                result["ph"] = Sha256(phone);
                result["ph_digits"] = Sha256(phone.Substring(1));
            }
            return result.Count == 0 ? null : result;
        }

        /// <summary>Biçim: tek <c>@</c>, boşluk yok, yerel kısım 1-64, alan adında nokta ve son parça 2-24 karakter (Web <c>EMAIL_SHAPE</c>).</summary>
        public static string NormalizeEmail(string raw)
        {
            if (raw == null)
            {
                return null;
            }
            var start = 0;
            var end = raw.Length;
            while (start < end && IsSpace(raw[start]))
            {
                start++;
            }
            while (end > start && IsSpace(raw[end - 1]))
            {
                end--;
            }
            // ToLowerInvariant İ harfini küçültmez; JavaScript i + birleşen nokta (U+0307) üretir. Özet aynı kalsın diye burada açılır.
            var value = raw.Substring(start, end - start).Replace("\u0130", "i\u0307").ToLowerInvariant();
            if (value.Length > MaxEmailLength || value.Any(IsSpace))
            {
                return null;
            }
            var at = value.IndexOf('@');
            if (at < 1 || at > 64 || value.IndexOf('@', at + 1) >= 0)
            {
                return null;
            }
            var domain = value.Substring(at + 1);
            var dot = domain.LastIndexOf('.');
            var tail = domain.Length - dot - 1;
            return dot >= 1 && tail >= 2 && tail <= 24 ? value : null;
        }

        /// <summary>Google biçimi; yerel kısım boş kalırsa <c>null</c>.</summary>
        public static string GoogleEmail(string email)
        {
            var at = email.LastIndexOf('@');
            var domain = email.Substring(at + 1);
            if (domain != "gmail.com" && domain != "googlemail.com")
            {
                return email;
            }
            var local = email.Substring(0, at).Split('+')[0].Replace(".", "");
            return local.Length == 0 ? null : local + "@" + domain;
        }

        /// <summary>Ülke kodsuz numara telefon sayılmaz (ülke uydurulmaz).</summary>
        public static string NormalizePhone(string raw)
        {
            if (raw == null)
            {
                return null;
            }
            var value = new string(raw.Where(c => !IsSpace(c) && c != '(' && c != ')' && c != '.' && c != '-').ToArray());
            if (value.Length < 9 || value.Length > 16 || value[0] != '+' || value[1] < '1' || value[1] > '9')
            {
                return null;
            }
            for (var i = 2; i < value.Length; i++)
            {
                if (value[i] < '0' || value[i] > '9')
                {
                    return null;
                }
            }
            return value;
        }

        public static string Sha256(string text)
        {
            byte[] digest;
            using (var algorithm = SHA256.Create())
            {
                digest = algorithm.ComputeHash(Encoding.UTF8.GetBytes(text));
            }
            var hex = new StringBuilder(64);
            foreach (var value in digest)
            {
                hex.Append(Hex[value >> 4]).Append(Hex[value & 0x0f]);
            }
            return hex.ToString();
        }

        /// <summary>JavaScript boşluk kümesi: platformların boşluk tanımı farklıdır, özet Web ile aynı kalmalıdır.</summary>
        private static bool IsSpace(char c) =>
            (c >= '\u0009' && c <= '\u000d') || c == ' ' || c == '\u00a0' || c == '\u1680' || (c >= '\u2000' && c <= '\u200a')
            || c == '\u2028' || c == '\u2029' || c == '\u202f' || c == '\u205f' || c == '\u3000' || c == '\ufeff';
    }
}
