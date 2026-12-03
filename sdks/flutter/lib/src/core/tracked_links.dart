import 'transport.dart';

/// Bir adımın sonucu: durum kodu ve (varsa) `Location` başlığı.
typedef TrackedLinkHopResult = ({int status, String? location});

/// Tek adım: adresi yönlendirme izlemeden ister. Ağ hatasında fırlatabilir; çözücü yakalar.
typedef TrackedLinkHop = Future<TrackedLinkHopResult> Function(Uri url);

/// E-posta servis sağlayıcısının (ESP: SendGrid, Iterable, Braze, Klaviyo, SFMC…) tıklama izleme adresini çözer. ESP, e-postadaki
/// Feralin kısa linkini kendi tıklama alanına sarar; uygulama App Link / Universal Link ile bu sarılı adresle açılır ve hedefi bilemez.
/// Çözücü yönlendirmeleri İZLEMEDEN tek tek okur (en çok [maxHops] adım): her adımda yalnız `Location` başlığına bakılır. Yalnız https
/// adres izlenir. Çözülemezse o anki adres döner. Android ve Swift SDK'larındaki `TrackedLinkResolver` ile aynı sözleşme.
///
/// ESP tıklamayı bu istekle kaydeder: uygulama açılışı ESP raporunda da tıklama olarak görünür.
class TrackedLinkResolver {
  TrackedLinkResolver({TrackedLinkHop? open}) : _open = open ?? ioTrackedLinkHop;

  static const int maxHops = 4;

  final TrackedLinkHop _open;

  /// Hiçbir zaman fırlatmaz.
  Future<String> resolve(String url) async {
    var current = url;
    for (var i = 0; i < maxHops; i++) {
      final uri = Uri.tryParse(current);
      if (uri == null || uri.scheme != 'https' || uri.host.isEmpty) {
        return current;
      }
      try {
        final hop = await _open(uri);
        final location = hop.location?.trim() ?? '';
        if (hop.status < 300 || hop.status > 399 || location.isEmpty) {
          return current;
        }
        current = uri.resolve(location).toString();
      } on Object {
        // Ağ hatası, zaman aşımı ya da ayrıştırılamayan Location: o anki adres geçerlidir.
        return current;
      }
    }
    return current;
  }
}
