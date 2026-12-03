/// Sözleşmedeki `properties.attribution_source` değerleri.
abstract final class AttributionSource {
  static const String playInstallReferrer = 'play_install_referrer';
  static const String huaweiInstallReferrer = 'huawei_install_referrer';
  static const String appLink = 'app_link';
  static const String universalLink = 'universal_link';
  static const String none = 'none';
}

/// Kurulum mağazası (`properties.install_store`): Android'de uygulamayı kuran paketten yerel tarafta türetilir. Kapalı listedir;
/// kurucu paket adı Dart'a hiç gelmez. Liste Android SDK ile aynıdır.
abstract final class InstallStore {
  static const Set<String> values = {
    'google_play',
    'samsung_galaxy_store',
    'huawei_appgallery',
    'amazon_appstore',
    'xiaomi_getapps',
    'oppo_app_market',
    'vivo_app_store',
    'honor_app_market',
    'sideload',
    'unknown',
    'other',
  };

  /// Yerel kanaldan gelen değeri kapalı listeden yeniden geçirir; liste dışı değer (ör. paket adı) olaya yazılmaz.
  static String? sanitize(Object? value) =>
      value is String && values.contains(value) ? value : null;
}

const Set<String> _utmKeys = {
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
};
const String _frClick = 'fr_click';
const String _frDeepLink = 'fr_dl';
const int _maxDeepLinkLength = 200;
// Link-router ve saas-api ile aynı kural: şema ve host taşıyamaz, yalnız uygulama içi yol.
final RegExp _deepLinkPattern = RegExp(r"^/[A-Za-z0-9._~!$'()*+,;=:@%/?&-]*$");

// Kodlanmış nokta, bölü, ters bölü, kontrol karakteri ya da bozuk kaçış: `%2e%2e` URL birleştirmede üst dizine çıkar.
final RegExp _deepLinkUnsafeEscape = RegExp(
  r'%(?:2e|2f|5c|0[0-9a-f]|1[0-9a-f]|7f|[^0-9a-f]|[0-9a-f](?:[^0-9a-f]|$)|$)',
  caseSensitive: false,
);

bool _isValidDeepLinkPath(String path) =>
    path.length <= _maxDeepLinkLength &&
    _deepLinkPattern.hasMatch(path) &&
    !path.startsWith('//') &&
    !_deepLinkUnsafeEscape.hasMatch(path) &&
    !path.split('?').first.split('/').contains('..');
const int _maxValueLength = 256;
final RegExp _frClickPattern = RegExp(r'^[A-Za-z0-9._~-]{1,256}$');

/// Google Ads tıklama kimlikleri; ad ve desen toplayıcıdaki reklam ağı eşleştirme kimlikleriyle aynıdır.
const Set<String> googleClickIdKeys = {'gclid', 'gbraid', 'wbraid'};

/// Install Referrer API'nin tıklama ve kurulum başlangıcı zamanları (saniye, cihaz saati); yalnız Google kimliğiyle birlikte yazılır.
const String referrerClickTsKey = 'referrer_click_ts';
const String installBeginTsKey = 'install_begin_ts';

/// Reklam izni yokken atıf olayından düşen Play referrer Google özellikleri: kimlikler ve onlara bağlı zamanlar.
const Set<String> googleReferrerKeys = {
  ...googleClickIdKeys,
  referrerClickTsKey,
  installBeginTsKey,
};
final RegExp _referrerSecondsPattern = RegExp(r'^[1-9][0-9]{0,11}$');
final RegExp _googleClickIdPattern = RegExp(r'^[A-Za-z0-9._~-]{4,512}$');

/// Referrer veya URL'den alınmasına izin verilen tek veri: `fr_click`, standart `utm_*` ve yalnız Play Install Referrer'dan
/// Google Ads tıklama kimlikleri (`gclid`, `gbraid`, `wbraid`).
class AttributionParams {
  const AttributionParams({
    this.frClick,
    this.utm = const {},
    this.deepLinkPath,
    this.source = AttributionSource.playInstallReferrer,
    this.googleClickIds = const {},
    this.referrerTimestamps = const {},
  });

  static const AttributionParams empty = AttributionParams();

  final String? frClick;
  final Map<String, String> utm;

  /// Ertelenmiş derin bağlantı yolu. Kanıt değildir, olaya yazılmaz.
  final String? deepLinkPath;

  /// Yönlendiricinin okunduğu mağaza; olayın `attribution_source` değeri olur.
  final String source;

  /// Google Ads uygulama kampanyasının referrer'a koyduğu tıklama kimlikleri; yalnız Play bağlamında dolar.
  final Map<String, String> googleClickIds;

  /// Play Install Referrer API'nin `referrer_click_ts` ve `install_begin_ts` değerleri (saniye); yalnız Google kimliği varken yazılır.
  final Map<String, int> referrerTimestamps;

  /// Aynı kanıt, başka kaynak adıyla (ör. AppGallery'den okunan yönlendirici).
  AttributionParams withSource(String source) => AttributionParams(
    frClick: frClick,
    utm: utm,
    deepLinkPath: deepLinkPath,
    source: source,
    googleClickIds: googleClickIds,
    referrerTimestamps: referrerTimestamps,
  );

  /// Aynı kanıt, ertelenmiş derin bağlantı yolu olmadan.
  AttributionParams withoutDeepLinkPath() => AttributionParams(
    frClick: frClick,
    utm: utm,
    source: source,
    googleClickIds: googleClickIds,
    referrerTimestamps: referrerTimestamps,
  );

  bool get isEmpty => frClick == null && utm.isEmpty && googleClickIds.isEmpty;

  /// Play'in tıklama yokken döndürdüğü varsayılan (`organic` / `(not set)`) kanıt sayılmaz; Google tıklama kimliği kanıttır.
  bool get isPlayOrganicDefault =>
      frClick == null &&
      googleClickIds.isEmpty &&
      (utm['utm_medium']?.toLowerCase() == 'organic' ||
          utm['utm_source'] == '(not set)');

  void writeTo(Map<String, Object?> target) {
    if (frClick != null) target[_frClick] = frClick;
    target.addAll(utm);
    target.addAll(googleClickIds);
    if (googleClickIds.isNotEmpty) target.addAll(referrerTimestamps);
  }

  /// Sorgu dizgisini izin listesiyle ayrıştırır. Bilinmeyen parametre okunmaz ve saklanmaz.
  /// Bozuk kodlanmış parça yok sayılır; aynı anahtarın ilk değeri geçerlidir.
  /// [googleClickIds] yalnız Play Install Referrer için açılır: Google Ads kimliği yalnız Play'in referrer'ında anlamlıdır;
  /// AppGallery referrer'ında ve derin bağlantı adresinde okunmaz.
  static AttributionParams parseQuery(
    String? raw, {
    bool googleClickIds = false,
  }) {
    if (raw == null || raw.trim().isEmpty) return empty;
    var text = raw;
    // Bazı kampanya araçları referrer'ın tamamını bir kez daha kodlar.
    if (!text.contains('=') && text.toLowerCase().contains('%3d')) {
      text = _decode(text) ?? text;
    }
    String? frClick;
    String? deepLinkPath;
    final utm = <String, String>{};
    final google = <String, String>{};
    final seenGoogle = <String>{};
    for (final pair in text.split('&')) {
      final eq = pair.indexOf('=');
      if (eq <= 0) continue;
      final key = _decode(pair.substring(0, eq));
      if (key == null) continue;
      final isGoogle = googleClickIds && googleClickIdKeys.contains(key);
      if (key != _frClick &&
          key != _frDeepLink &&
          !_utmKeys.contains(key) &&
          !isGoogle) {
        continue;
      }
      final value = _decode(pair.substring(eq + 1))?.trim() ?? '';
      if (isGoogle) {
        // Web SDK ile aynı: aynı anahtarın ilk değeri geçerlidir; boş ya da desene uymayan ilk değer düşer.
        if (seenGoogle.add(key) && _googleClickIdPattern.hasMatch(value)) {
          google[key] = value;
        }
        continue;
      }
      if (value.isEmpty) continue;
      if (key == _frClick) {
        if (frClick == null && _frClickPattern.hasMatch(value)) {
          frClick = value;
        }
      } else if (key == _frDeepLink) {
        if (deepLinkPath == null && _isValidDeepLinkPath(value)) {
          deepLinkPath = value;
        }
      } else if (!utm.containsKey(key)) {
        utm[key] = value.length > _maxValueLength
            ? value.substring(0, _maxValueLength)
            : value;
      }
    }
    // Yol tıklama kimliğiyle birlikte gelir; kimliksiz değer Feralin linkinden gelmemiştir.
    return AttributionParams(
      frClick: frClick,
      utm: utm,
      deepLinkPath: frClick == null ? null : deepLinkPath,
      googleClickIds: google,
    );
  }

  /// Yerel kanaldan gelen haritayı aynı izin listesinden yeniden geçirir; [googleClickIds] yalnız Play okumasında açılır.
  static AttributionParams fromMap(
    Map<Object?, Object?> map, {
    bool googleClickIds = false,
  }) {
    final query = <String>[];
    map.forEach((key, value) {
      if (key is String && value is String) {
        query.add(
          '${Uri.encodeQueryComponent(key)}=${Uri.encodeQueryComponent(value)}',
        );
      }
    });
    final parsed = parseQuery(query.join('&'), googleClickIds: googleClickIds);
    if (!googleClickIds || parsed.googleClickIds.isEmpty) return parsed;
    // Yerel katman Install Referrer API zamanlarını rakam dizgisi olarak verir; biçime uymayan ya da sıfır değer yazılmaz.
    final stamps = <String, int>{};
    for (final key in const [referrerClickTsKey, installBeginTsKey]) {
      final value = map[key];
      if (value is String && _referrerSecondsPattern.hasMatch(value)) {
        stamps[key] = int.parse(value);
      }
    }
    if (stamps.isEmpty) return parsed;
    return AttributionParams(
      frClick: parsed.frClick,
      utm: parsed.utm,
      deepLinkPath: parsed.deepLinkPath,
      source: parsed.source,
      googleClickIds: parsed.googleClickIds,
      referrerTimestamps: stamps,
    );
  }

  static String? _decode(String text) {
    try {
      return Uri.decodeQueryComponent(text);
    } on ArgumentError {
      return null;
    } on FormatException {
      return null;
    }
  }
}

/// Temizlenmiş derin bağlantı: yalnız scheme+host+path ile izin listesindeki parametreler kalır.
class DeepLink {
  const DeepLink(this.cleanUrl, this.params);

  static const int _maxUrlLength = 2048;
  static final RegExp _validHost = RegExp(r'^[a-z0-9.\-:]+$');

  final String cleanUrl;
  final AttributionParams params;

  /// Yalnız http(s) kabul edilir; özel şemalar başka uygulamalarca taklit edilebildiği için kanıt sayılmaz.
  static DeepLink? parse(String? raw) {
    if (raw == null || raw.trim().isEmpty) return null;
    final Uri uri;
    try {
      uri = Uri.parse(raw);
    } on FormatException {
      return null;
    }
    final scheme = uri.scheme.toLowerCase();
    if (scheme != 'https' && scheme != 'http') return null;
    // Uri.parse geçersiz karakteri kodlayıp kabul eder; Android'deki java.net.URI ile aynı sonuç için reddedilir.
    if (!_validHost.hasMatch(uri.host)) return null;
    final port = uri.hasPort ? ':${uri.port}' : '';
    final clean = '$scheme://${uri.host}$port${uri.path}';
    if (clean.length > _maxUrlLength) return null;
    return DeepLink(clean, AttributionParams.parseQuery(uri.query));
  }
}
