/// Push belirteci olayı (kaldırma ölçümü): Android'de FCM kayıt belirteci, iOS'ta onaltılı APNs cihaz belirteci.
const String pushTokenEventName = 'fr_push_token';
const String pushTokenProperty = 'push_token';
const String pushOpenEventName = 'fr_push_open';

/// Feralin'in kaldırma ölçümü bildirimini işaretleyen veri anahtarı.
const String uninstallCheckKey = 'fr_uninstall_check';

const int _minPushToken = 20;
const int _maxPushToken = 4096;
// Android çekirdeğindeki PUSH_TOKEN_PATTERN ile aynı; onaltılı APNs belirteci (32-200 karakter) de bu kurala uyar.
final RegExp _pushTokenPattern = RegExp(r'^[A-Za-z0-9:_\-.=]+$');

/// Belirteci kırpar ve doğrular; biçimi bozuksa `null`.
String? normalizePushToken(String token) {
  final value = token.trim();
  if (value.length < _minPushToken || value.length > _maxPushToken) return null;
  return _pushTokenPattern.hasMatch(value) ? value : null;
}

/// Gelen bildirim Feralin'in kaldırma ölçümü bildirimi mi?
bool isUninstallCheckData(Map<Object?, Object?> data) =>
    data[uninstallCheckKey] == '1';

const List<String> _pushOpenKeys = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fr_push_id',
];
const int _maxPushOpenValue = 128;
final RegExp _control = RegExp(r'\p{Cc}', unicode: true);

/// Push açılışı özellikleri: yalnız kapalı listedeki anahtarlar okunur; bildirimin başlığı, gövdesi ve öteki verisi gitmez.
/// Kaldırma ölçümü bildirimi açılış sayılmaz (`null`).
Map<String, Object?>? pushOpenProperties(Map<Object?, Object?> data) {
  if (isUninstallCheckData(data)) return null;
  final props = <String, Object?>{};
  for (final key in _pushOpenKeys) {
    final raw = data[key];
    if (raw is! String) continue;
    final value = raw.trim();
    if (value.isEmpty ||
        value.length > _maxPushOpenValue ||
        _control.hasMatch(value)) {
      continue;
    }
    props[key == 'fr_push_id' ? 'push_id' : key] = value;
  }
  // Kampanya bilgisi olmayan bildirim de açılış olarak sayılır; ortam "push" olur.
  props.putIfAbsent('utm_medium', () => 'push');
  return props;
}
