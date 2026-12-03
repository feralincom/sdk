<?php

declare(strict_types=1);

namespace Feralin;

/**
 * Açık izinli e-posta/telefon özeti (reklam ağı sunucu dönüşümü, saas-api migrasyonu 0239). Web ve Node SDK ile aynı kurallar; ortak
 * vektörler `packages/sdk-web/test/user-data-vectors.json`. Düz değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya,
 * kuyruğa, günlüğe ve ağa yalnız özet (`fr_user_data`) girer.
 *
 * - `em`: kırpılmış küçük harfli e-posta; `em_google`: gmail.com / googlemail.com'da `@` öncesi nokta ve `+` sonrası atılmış biçim.
 * - `ph`: E.164 (`+` ile); `ph_digits`: `+` atılmış E.164. Ülke kodsuz numara telefon sayılmaz.
 */
final class UserDataHash
{
    private const MAX_EMAIL_LENGTH = 254;
    // JavaScript `\s` kümesi; PCRE `\s` /u kipinde bile U+00A0 ve U+FEFF gibi boşlukları saymaz.
    private const SPACE = '\x{0009}-\x{000D}\x{0020}\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}';
    private const CASED = '\p{Lu}\p{Ll}\p{Lt}';
    // Unicode Case_Ignorable: sözcük sonundaki Σ kararında atlanan işaretler.
    private const CASE_IGNORABLE = '\p{Mn}\p{Me}\p{Cf}\p{Lm}\p{Sk}\x27.:\x{00B7}\x{0387}\x{055F}\x{05F4}\x{2018}\x{2019}\x{2024}\x{2027}\x{FE13}\x{FE52}\x{FE55}\x{FF07}\x{FF0E}\x{FF1A}';

    public static function normalizeEmail(mixed $raw): ?string
    {
        if (!is_string($raw) || !mb_check_encoding($raw, 'UTF-8')) {
            return null;
        }
        $space = self::SPACE;
        $value = (string) preg_replace("/^[{$space}]+|[{$space}]+$/Du", '', $raw);
        // PHP 8.3 öncesinde mb_strtolower sözcük sonundaki Σ harfini ς yapmaz; özet bütün sürümlerde aynı kalsın.
        $cased = self::CASED;
        $ignorable = self::CASE_IGNORABLE;
        $value = (string) preg_replace("/([{$cased}][{$ignorable}]*)Σ(?![{$ignorable}]*[{$cased}])/u", '$1ς', $value);
        $value = mb_strtolower($value, 'UTF-8');
        if (self::utf16Length($value) > self::MAX_EMAIL_LENGTH
            || preg_match("/^([^{$space}@]+)@[^{$space}@]+\\.([^{$space}@.]+)$/Du", $value, $match) !== 1
            || self::utf16Length($match[1]) > 64) {
            return null;
        }
        $tail = self::utf16Length($match[2]);
        return $tail >= 2 && $tail <= 24 ? $value : null;
    }

    /** Google biçimi; yerel kısım boş kalırsa null, öteki alan adlarında değer aynen döner. */
    public static function googleEmail(string $email): ?string
    {
        $at = (int) strrpos($email, '@');
        $domain = substr($email, $at + 1);
        if ($domain !== 'gmail.com' && $domain !== 'googlemail.com') {
            return $email;
        }
        $local = str_replace('.', '', explode('+', substr($email, 0, $at), 2)[0]);
        return $local === '' ? null : $local . '@' . $domain;
    }

    public static function normalizePhone(mixed $raw): ?string
    {
        if (!is_string($raw) || !mb_check_encoding($raw, 'UTF-8')) {
            return null;
        }
        $stripped = (string) preg_replace('/[' . self::SPACE . '().\-]/u', '', $raw);
        return preg_match('/^\+[1-9][0-9]{7,14}$/D', $stripped) === 1 ? $stripped : null;
    }

    /**
     * Normalize eder ve özetler; geçerli değer yoksa null. Dönüşte düz değer yoktur.
     *
     * @return null|array{em?: string, em_google?: string, ph?: string, ph_digits?: string}
     */
    public static function hash(mixed $input): ?array
    {
        if (!is_array($input)) {
            return null;
        }
        $out = [];
        $email = self::normalizeEmail($input['email'] ?? null);
        if ($email !== null) {
            $out['em'] = hash('sha256', $email);
            $google = self::googleEmail($email);
            if ($google !== null && $google !== $email) {
                $out['em_google'] = hash('sha256', $google);
            }
        }
        $phone = self::normalizePhone($input['phone'] ?? null);
        if ($phone !== null) {
            $out['ph'] = hash('sha256', $phone);
            $out['ph_digits'] = hash('sha256', substr($phone, 1));
        }
        return $out === [] ? null : $out;
    }

    /** JavaScript `length`: sınırlar bütün SDK'larda UTF-16 birimiyle sayılır. */
    private static function utf16Length(string $value): int
    {
        return intdiv(strlen(mb_convert_encoding($value, 'UTF-16LE', 'UTF-8')), 2);
    }
}
