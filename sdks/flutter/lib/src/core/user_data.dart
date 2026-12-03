import 'dart:convert';

import 'event_signer.dart' show EventSigner, sha256;
import 'types.dart';

/// Açık izinli e-posta/telefon özeti (saas-api migrasyonu 0239). Web SDK (`packages/sdk-web/src/userdata.ts`) ve Node SDK ile aynı normalize
/// kuralı ve aynı SHA-256 özeti; ortak vektörler `packages/sdk-web/test/user-data-vectors.json`. Düz değer yalnız bu çağrının yerel
/// değişkenlerindedir: alana, kuyruğa, diske ve loga yazılmaz.
///
/// - `em`: kırpılmış küçük harfli e-posta; `em_google`: gmail.com / googlemail.com'da `@` öncesi nokta ve `+` sonrası atılmış biçim
///   (öteki alan adlarında yoktur); `ph`: E.164 (`+` ile); `ph_digits`: `+` atılmış E.164.

/// Olay özelliği: toplayıcı onu olay deposuna yazmaz, yalnız reklam ağına giden teslim gövdesine geçirir.
const String userDataProperty = 'fr_user_data';
const int _maxEmailLength = 254;

/// Geçerli değer yoksa `null`. Dönüşte düz değer yoktur.
Map<String, String>? hashUserData(UserData input) {
  final out = <String, String>{};
  final email = normalizeEmail(input.email);
  if (email != null) {
    out['em'] = sha256Hex(email);
    final google = googleEmail(email);
    if (google != null && google != email) out['em_google'] = sha256Hex(google);
  }
  final phone = normalizePhone(input.phone);
  if (phone != null) {
    out['ph'] = sha256Hex(phone);
    out['ph_digits'] = sha256Hex(phone.substring(1));
  }
  return out.isEmpty ? null : out;
}

/// Biçim: tek `@`, boşluk yok, yerel kısım 1-64, alan adında nokta ve son parça 2-24 karakter (Web `EMAIL_SHAPE`).
String? normalizeEmail(String? raw) {
  if (raw == null) return null;
  var start = 0;
  var end = raw.length;
  while (start < end && _isSpace(raw.codeUnitAt(start))) {
    start++;
  }
  while (end > start && _isSpace(raw.codeUnitAt(end - 1))) {
    end--;
  }
  // Dart VM `İ` harfini tek `i`ye indirir; JavaScript `i` + birleşen nokta üretir. Özet aynı kalsın diye burada açılır.
  final value = raw
      .substring(start, end)
      .replaceAll('\u0130', 'i\u0307')
      .toLowerCase();
  if (value.length > _maxEmailLength || value.codeUnits.any(_isSpace)) {
    return null;
  }
  final at = value.indexOf('@');
  if (at < 1 || at > 64 || value.indexOf('@', at + 1) >= 0) return null;
  final domain = value.substring(at + 1);
  final dot = domain.lastIndexOf('.');
  final tail = domain.length - dot - 1;
  return dot >= 1 && tail >= 2 && tail <= 24 ? value : null;
}

/// Google biçimi; yerel kısım boş kalırsa `null`.
String? googleEmail(String email) {
  final at = email.lastIndexOf('@');
  final domain = email.substring(at + 1);
  if (domain != 'gmail.com' && domain != 'googlemail.com') return email;
  final local = email.substring(0, at).split('+').first.replaceAll('.', '');
  return local.isEmpty ? null : '$local@$domain';
}

/// Ülke kodsuz numara telefon sayılmaz (ülke uydurulmaz).
String? normalizePhone(String? raw) {
  if (raw == null) return null;
  final value = String.fromCharCodes(
    raw.codeUnits.where((c) => !_isSpace(c) && !_phoneSeparators.contains(c)),
  );
  return _phonePattern.hasMatch(value) ? value : null;
}

/// UTF-8 metnin SHA-256 özeti, küçük harfli onaltılı.
String sha256Hex(String text) => EventSigner.hex(sha256(utf8.encode(text)));

final RegExp _phonePattern = RegExp(r'^\+[1-9][0-9]{7,14}$');
const Set<int> _phoneSeparators = {0x28, 0x29, 0x2e, 0x2d};

/// JavaScript boşluk kümesi: platformların boşluk tanımı farklıdır, özet Web ile aynı kalmalıdır.
bool _isSpace(int c) =>
    (c >= 0x09 && c <= 0x0d) ||
    c == 0x20 ||
    c == 0xa0 ||
    c == 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c == 0x2028 ||
    c == 0x2029 ||
    c == 0x202f ||
    c == 0x205f ||
    c == 0x3000 ||
    c == 0xfeff;
