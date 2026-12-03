using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Feralin;

/// <summary>
/// Reklam ağı eşleşmesi için açık izinli e-posta ve telefon. Değerler bu süreçte normalize edilip SHA-256 ile özetlenir; olaya,
/// kuyruğa, günlüğe ve ağa yalnız özet (<c>fr_user_data</c>) girer ve yalnız <c>consent.advertising == true</c> iken.
/// </summary>
public sealed class UserData
{
    /// <summary>E-posta. Okunamaz: düz değer günlüğe ya da JSON'a yazılmasın.</summary>
    public string? Email { internal get; init; }
    /// <summary>Ülke kodlu telefon (<c>+90…</c>); ülke kodsuz numara telefon sayılmaz. Okunamaz.</summary>
    public string? Phone { internal get; init; }

    /// <summary>Düz değer içermez.</summary>
    public override string ToString() => "UserData { gizli }";
}

/// <summary>
/// E-posta/telefon özeti (saas-api migrasyonu 0239). Web ve Node SDK ile aynı kurallar; ortak vektörler
/// <c>packages/sdk-web/test/user-data-vectors.json</c>.
/// </summary>
internal static partial class UserDataRules
{
    public const string Property = "fr_user_data";
    private const int MaxEmailLength = 254;
    private const int MaxLocalLength = 64;

    // JavaScript \s kümesi; .NET \s sınıfı U+0085 karakterini de boşluk sayar, U+FEFF karakterini saymaz.
    private const string Space = @"\t\n\v\f\r    -     　﻿";
    private const string Cased = @"\p{Lu}\p{Ll}\p{Lt}";
    private const string CaseIgnorable =
        @"\p{Mn}\p{Me}\p{Cf}\p{Lm}\p{Sk}'.:··՟״‘’․‧︓﹒﹕＇．：";

    private static readonly UTF8Encoding StrictUtf8 = new(false, true);

    [GeneratedRegex(@"\A[" + Space + @"]+|[" + Space + @"]+\z", RegexOptions.CultureInvariant)]
    private static partial Regex TrimPattern();

    [GeneratedRegex(@"\A([^" + Space + @"@]+)@[^" + Space + @"@]+\.([^" + Space + @"@.]+)\z", RegexOptions.CultureInvariant)]
    private static partial Regex EmailPattern();

    [GeneratedRegex("[" + Space + @"().\-]", RegexOptions.CultureInvariant)]
    private static partial Regex PhoneNoisePattern();

    [GeneratedRegex(@"\A\+[1-9][0-9]{7,14}\z", RegexOptions.CultureInvariant)]
    private static partial Regex PhonePattern();

    // .NET sözcük sonundaki Σ harfini σ yapar, JavaScript ς yapar. Unicode Final_Sigma kuralı: öncesinde harf var, sonrasında yok;
    // aradaki yok sayılan işaretler (Case_Ignorable) atlanır.
    [GeneratedRegex("(?<=[" + Cased + "][" + CaseIgnorable + "]*)Σ(?![" + CaseIgnorable + "]*[" + Cased + "])", RegexOptions.CultureInvariant)]
    private static partial Regex FinalSigmaPattern();

    public static string? NormalizeEmail(string? raw)
    {
        if (raw is null || !WellFormed(raw))
        {
            return null;
        }
        var value = FinalSigmaPattern().Replace(TrimPattern().Replace(raw, ""), "ς").Replace("İ", "i̇", StringComparison.Ordinal).ToLowerInvariant();
        if (value.Length > MaxEmailLength)
        {
            return null;
        }
        var match = EmailPattern().Match(value);
        if (!match.Success || match.Groups[1].Length > MaxLocalLength)
        {
            return null;
        }
        return match.Groups[2].Length is >= 2 and <= 24 ? value : null;
    }

    /// <summary>gmail.com ve googlemail.com: yerel kısımda nokta ve <c>+</c> sonrası atılır; boş kalırsa null, öteki alan adında aynen döner.</summary>
    public static string? GoogleEmail(string normalized)
    {
        var at = normalized.LastIndexOf('@');
        var domain = normalized[(at + 1)..];
        if (domain is not ("gmail.com" or "googlemail.com"))
        {
            return normalized;
        }
        var local = normalized[..at];
        var plus = local.IndexOf('+');
        local = (plus < 0 ? local : local[..plus]).Replace(".", "", StringComparison.Ordinal);
        return local.Length == 0 ? null : $"{local}@{domain}";
    }

    public static string? NormalizePhone(string? raw)
    {
        if (raw is null)
        {
            return null;
        }
        var stripped = PhoneNoisePattern().Replace(raw, "");
        return PhonePattern().IsMatch(stripped) ? stripped : null;
    }

    /// <summary>Özetler (em, em_google, ph, ph_digits); geçerli değer yoksa null. Dönüşte düz değer yoktur.</summary>
    public static Dictionary<string, string>? Digest(UserData? input)
    {
        if (input is null)
        {
            return null;
        }
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        if (NormalizeEmail(input.Email) is { } email)
        {
            result["em"] = Sha256(email);
            if (GoogleEmail(email) is { } google && google != email)
            {
                result["em_google"] = Sha256(google);
            }
        }
        if (NormalizePhone(input.Phone) is { } phone)
        {
            result["ph"] = Sha256(phone);
            result["ph_digits"] = Sha256(phone[1..]);
        }
        return result.Count > 0 ? result : null;
    }

    public static string Sha256(string value) => Convert.ToHexString(SHA256.HashData(StrictUtf8.GetBytes(value))).ToLowerInvariant();

    // Eşsiz vekil (surrogate) UTF-8'e çevrilemez; yedek karakterle yanlış özet üretmek yerine geçersiz sayılır.
    private static bool WellFormed(string value)
    {
        for (var i = 0; i < value.Length; i++)
        {
            if (char.IsSurrogate(value[i]) && (i + 1 >= value.Length || !char.IsSurrogatePair(value[i], value[++i])))
            {
                return false;
            }
        }
        return true;
    }
}
