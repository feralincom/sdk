extends RefCounted

## Açık izinli e-posta/telefon özeti (saas-api migrasyonu 0239). Web SDK (packages/sdk-web/src/userdata.ts) ve Node SDK ile aynı normalize
## kuralı ve aynı SHA-256 özeti; ortak vektörler packages/sdk-web/test/user-data-vectors.json. Düz değer yalnız bu çağrının yerel
## değişkenlerindedir: kuyruğa, diske ve günlüğe yazılmaz.
## em: kırpılmış küçük harfli e-posta; em_google: gmail.com / googlemail.com'da @ öncesi nokta ve + sonrası atılmış biçim (öteki alan
## adlarında yoktur); ph: E.164 (+ ile); ph_digits: + atılmış E.164.

const FeralinCrypto := preload("res://addons/feralin/feralin_crypto.gd")

## Olay özelliği: toplayıcı onu olay deposuna yazmaz, yalnız reklam ağına giden teslim gövdesine geçirir.
const PROPERTY := "fr_user_data"
const MAX_EMAIL_LENGTH := 254


## Geçerli değer yoksa boş sözlük. Dönüşte düz değer yoktur.
static func hash_user_data(input: Dictionary) -> Dictionary:
	var out := {}
	var email := normalize_email(input.get("email"))
	if not email.is_empty():
		out["em"] = FeralinCrypto.sha256_hex(email)
		var google := google_email(email)
		if not google.is_empty() and google != email:
			out["em_google"] = FeralinCrypto.sha256_hex(google)
	var phone := normalize_phone(input.get("phone"))
	if not phone.is_empty():
		out["ph"] = FeralinCrypto.sha256_hex(phone)
		out["ph_digits"] = FeralinCrypto.sha256_hex(phone.substr(1))
	return out


## Biçim: tek @, boşluk yok, yerel kısım 1-64, alan adında nokta ve son parça 2-24 karakter (Web EMAIL_SHAPE). Geçersizse boş metin.
static func normalize_email(raw: Variant) -> String:
	if not raw is String:
		return ""
	var text: String = raw
	var first := 0
	var last := text.length()
	while first < last and _is_space(text.unicode_at(first)):
		first += 1
	while last > first and _is_space(text.unicode_at(last - 1)):
		last -= 1
	# JavaScript İ harfini i + birleşen nokta (U+0307) yapar; motorun küçültmesi tek karaktere iner.
	var value := text.substr(first, last - first).replace(char(0x130), "i" + char(0x307)).to_lower()
	if value.is_empty() or value.length() > MAX_EMAIL_LENGTH:
		return ""
	for i in range(value.length()):
		if _is_space(value.unicode_at(i)):
			return ""
	var at := value.find("@")
	if at < 1 or at > 64 or value.find("@", at + 1) >= 0:
		return ""
	var domain := value.substr(at + 1)
	var dot := domain.rfind(".")
	var tail := domain.length() - dot - 1
	return value if dot >= 1 and tail >= 2 and tail <= 24 else ""


## Google biçimi; yerel kısım boş kalırsa boş metin.
static func google_email(email: String) -> String:
	var at := email.rfind("@")
	var domain := email.substr(at + 1)
	if domain != "gmail.com" and domain != "googlemail.com":
		return email
	var local := email.substr(0, at)
	var plus := local.find("+")
	if plus >= 0:
		local = local.substr(0, plus)
	local = local.replace(".", "")
	return "" if local.is_empty() else local + "@" + domain


## Ülke kodsuz numara telefon sayılmaz (ülke uydurulmaz). Geçersizse boş metin.
static func normalize_phone(raw: Variant) -> String:
	if not raw is String:
		return ""
	var text: String = raw
	var value := ""
	for i in range(text.length()):
		var c := text.unicode_at(i)
		# ( ) - . ayraçları ve boşluk atılır.
		if not (_is_space(c) or c == 0x28 or c == 0x29 or c == 0x2D or c == 0x2E):
			value += char(c)
	if value.length() < 9 or value.length() > 16 or value.unicode_at(0) != 0x2B or value.unicode_at(1) < 0x31 or value.unicode_at(1) > 0x39:
		return ""
	for i in range(2, value.length()):
		if value.unicode_at(i) < 0x30 or value.unicode_at(i) > 0x39:
			return ""
	return value


## JavaScript boşluk kümesi: platformların boşluk tanımı farklıdır, özet Web ile aynı kalmalıdır.
static func _is_space(c: int) -> bool:
	return (c >= 0x09 and c <= 0x0D) or c == 0x20 or c == 0xA0 or c == 0x1680 or (c >= 0x2000 and c <= 0x200A) or c == 0x2028 or c == 0x2029 or c == 0x202F or c == 0x205F or c == 0x3000 or c == 0xFEFF
