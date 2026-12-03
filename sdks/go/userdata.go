package feralin

import (
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// UserDataProperty açık izinli e-posta/telefon özetinin olay özelliğidir (reklam ağı sunucu dönüşümü, saas-api migrasyonu 0239).
const UserDataProperty = "fr_user_data"

const maxEmailLength = 254

var phoneRe = regexp.MustCompile(`^\+[1-9][0-9]{7,14}$`)

// UserData reklam ağı eşleşmesi için düz e-posta/telefondur. Değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya, kuyruğa,
// günlüğe ve ağa düz değer girmez. Telefon ülke koduyla (`+90…`) verilir.
type UserData struct {
	Email string
	Phone string
}

// String düz değerin günlüklere düşmesini önler.
func (UserData) String() string { return "UserData" }

// GoString %#v çıktısında da düz değeri gizler.
func (UserData) GoString() string { return "feralin.UserData" }

// MarshalJSON düz değerin yanlışlıkla JSON'a yazılmasını önler.
func (UserData) MarshalJSON() ([]byte, error) { return []byte("{}"), nil }

// HashUserData normalize eder ve özetler; geçerli değer yoksa nil döner. Dönüşte düz değer yoktur. Kurallar Web ve Node SDK ile aynıdır
// (ortak vektörler packages/sdk-web/test/user-data-vectors.json): `em` kırpılmış küçük harfli e-posta, `em_google` gmail.com ve
// googlemail.com'da nokta ve `+` sonrası atılmış biçim, `ph` E.164, `ph_digits` `+` atılmış E.164.
func HashUserData(data UserData) map[string]string {
	out := make(map[string]string, 4)
	if email, ok := NormalizeEmail(data.Email); ok {
		out["em"] = sha256Hex(email)
		if google, ok := GoogleEmail(email); ok && google != email {
			out["em_google"] = sha256Hex(google)
		}
	}
	if phone, ok := NormalizePhone(data.Phone); ok {
		out["ph"] = sha256Hex(phone)
		out["ph_digits"] = sha256Hex(phone[1:])
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// NormalizeEmail kırpılmış küçük harfli e-postayı döner; biçime uymayan değerde ok false'tur.
func NormalizeEmail(raw string) (string, bool) {
	if !utf8.ValidString(raw) {
		return "", false
	}
	value := lowerLikeJavaScript(strings.TrimFunc(raw, isJavaScriptSpace))
	if utf16Length(value) > maxEmailLength || strings.IndexFunc(value, isJavaScriptSpace) >= 0 {
		return "", false
	}
	local, domain, found := strings.Cut(value, "@")
	if !found || local == "" || utf16Length(local) > 64 || strings.Contains(domain, "@") {
		return "", false
	}
	dot := strings.LastIndexByte(domain, '.')
	if dot < 1 {
		return "", false
	}
	tail := utf16Length(domain[dot+1:])
	return value, tail >= 2 && tail <= 24
}

// GoogleEmail Google biçimini döner; yerel kısım boş kalırsa ok false'tur, öteki alan adlarında değer aynen döner.
func GoogleEmail(email string) (string, bool) {
	at := strings.LastIndexByte(email, '@')
	domain := email[at+1:]
	if at < 0 || (domain != "gmail.com" && domain != "googlemail.com") {
		return email, true
	}
	local, _, _ := strings.Cut(email[:at], "+")
	local = strings.ReplaceAll(local, ".", "")
	if local == "" {
		return "", false
	}
	return local + "@" + domain, true
}

// NormalizePhone E.164 telefonu döner; ülke kodsuz değer telefon sayılmaz.
func NormalizePhone(raw string) (string, bool) {
	if !utf8.ValidString(raw) {
		return "", false
	}
	stripped := strings.Map(func(r rune) rune {
		if isJavaScriptSpace(r) || strings.ContainsRune("().-", r) {
			return -1
		}
		return r
	}, raw)
	if !phoneRe.MatchString(stripped) {
		return "", false
	}
	return stripped, true
}

func sha256Hex(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

// isJavaScriptSpace JavaScript `\s` kümesidir; unicode.IsSpace U+0085'i fazladan sayar, U+FEFF'i saymaz.
func isJavaScriptSpace(r rune) bool {
	switch {
	case r >= '\t' && r <= '\r', r == ' ', r == 0x00A0, r == 0x1680, r >= 0x2000 && r <= 0x200A,
		r == 0x2028, r == 0x2029, r == 0x202F, r == 0x205F, r == 0x3000, r == 0xFEFF:
		return true
	}
	return false
}

// lowerLikeJavaScript String.prototype.toLowerCase ile aynı sonucu verir. strings.ToLower'dan iki farkı vardır: İ, i ile birleşen
// noktaya (U+0307) açılır ve sözcük sonundaki Σ, ς olur.
func lowerLikeJavaScript(value string) string {
	if !strings.ContainsAny(value, "İΣ") {
		return strings.ToLower(value)
	}
	runes := []rune(value)
	var out strings.Builder
	for i, r := range runes {
		switch {
		case r == 'İ':
			out.WriteString("i̇")
		case r == 'Σ' && casedNeighbor(runes, i, -1) && !casedNeighbor(runes, i, 1):
			out.WriteRune('ς')
		default:
			out.WriteRune(unicode.ToLower(r))
		}
	}
	return out.String()
}

// casedNeighbor verilen yönde, yok sayılan işaretler atlanınca gelen ilk karakterin büyük/küçük harf olup olmadığını söyler.
func casedNeighbor(runes []rune, index, step int) bool {
	for i := index + step; i >= 0 && i < len(runes); i += step {
		r := runes[i]
		if unicode.In(r, unicode.Mn, unicode.Me, unicode.Cf, unicode.Lm, unicode.Sk) || strings.ContainsRune("'.:··՟״‘’․‧︓﹒﹕＇．：", r) {
			continue
		}
		return unicode.In(r, unicode.Lu, unicode.Ll, unicode.Lt)
	}
	return false
}

func utf16Length(value string) int {
	n := 0
	for _, r := range value {
		n++
		if r > 0xFFFF {
			n++
		}
	}
	return n
}
