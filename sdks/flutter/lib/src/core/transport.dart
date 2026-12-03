import 'dart:async';
import 'dart:convert';
import 'dart:io';

class TransportResponse {
  const TransportResponse(this.status, this.body, this.retryAfterSeconds);

  final int status;
  final String body;
  final int? retryAfterSeconds;
}

abstract class Transport {
  /// Ağ hatasında `null` döner; asla fırlatmaz.
  Future<TransportResponse?> post(
    String url,
    Map<String, String> headers,
    String body,
  );
}

/// `dart:io` üzerinde bağımlılıksız HTTP. Yönlendirme izlenmez: anahtar başlığı başka ana makineye taşınmamalıdır.
class IoHttpTransport implements Transport {
  IoHttpTransport({
    this.connectTimeout = const Duration(seconds: 10),
    this.requestTimeout = const Duration(seconds: 25),
  });

  static const int _maxResponseBytes = 64 * 1024;

  final Duration connectTimeout;
  final Duration requestTimeout;

  @override
  Future<TransportResponse?> post(
    String url,
    Map<String, String> headers,
    String body,
  ) async {
    final client = HttpClient()
      ..connectionTimeout = connectTimeout
      // Dart'ın varsayılan User-Agent'ı yerine yalnız SDK adı/sürümü başlıktan gider.
      ..userAgent = null;
    try {
      return await _send(client, url, headers, body).timeout(requestTimeout);
    } on SocketException {
      return null;
    } on HttpException {
      return null;
    } on TlsException {
      return null;
    } on TimeoutException {
      return null;
    } on FormatException {
      return null;
    } on ArgumentError {
      return null;
    } finally {
      client.close(force: true);
    }
  }

  Future<TransportResponse> _send(
    HttpClient client,
    String url,
    Map<String, String> headers,
    String body,
  ) async {
    final request = await client.postUrl(Uri.parse(url));
    request.followRedirects = false;
    headers.forEach(request.headers.set);
    final bytes = utf8.encode(body);
    request.contentLength = bytes.length;
    request.add(bytes);
    final response = await request.close();
    final received = <int>[];
    await for (final chunk in response) {
      if (received.length < _maxResponseBytes) received.addAll(chunk);
    }
    final limited = received.length > _maxResponseBytes
        ? received.sublist(0, _maxResponseBytes)
        : received;
    return TransportResponse(
      response.statusCode,
      utf8.decode(limited, allowMalformed: true),
      int.tryParse(response.headers.value('retry-after')?.trim() ?? ''),
    );
  }
}

/// Kısa link çözümlemesi için GET isteği. Ağ hatasında `null` döner; asla fırlatmaz.
typedef ShortLinkFetcher =
    Future<TransportResponse?> Function(
      String url,
      Map<String, String> headers,
    );

/// `dart:io` üzerinde kısa link çözümlemesi: yönlendirme izlenmez (yanıt JSON değilse çözümleme yapılmamış sayılır), 5 sn sınır, 16 KB.
Future<TransportResponse?> ioShortLinkFetch(
  String url,
  Map<String, String> headers,
) async {
  const maxBytes = 16 * 1024;
  final client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 5)
    ..userAgent = null;
  try {
    return await () async {
      final request = await client.getUrl(Uri.parse(url));
      request.followRedirects = false;
      headers.forEach(request.headers.set);
      final response = await request.close();
      final received = <int>[];
      await for (final chunk in response) {
        if (received.length < maxBytes) received.addAll(chunk);
      }
      final limited = received.length > maxBytes
          ? received.sublist(0, maxBytes)
          : received;
      return TransportResponse(
        response.statusCode,
        utf8.decode(limited, allowMalformed: true),
        null,
      );
    }().timeout(const Duration(seconds: 5));
  } on SocketException {
    return null;
  } on HttpException {
    return null;
  } on TlsException {
    return null;
  } on TimeoutException {
    return null;
  } on FormatException {
    return null;
  } on ArgumentError {
    return null;
  } finally {
    client.close(force: true);
  }
}

/// ESP tıklama izleme adresinin tek adımı: GET, yönlendirme izlenmez, 5 sn sınır. Yalnız durum kodu ve `Location` okunur; gövde
/// indirilmeden bağlantı kapatılır. Ağ hatasında fırlatır; `TrackedLinkResolver` yakalar.
Future<({int status, String? location})> ioTrackedLinkHop(Uri url) async {
  const timeout = Duration(seconds: 5);
  final client = HttpClient()
    ..connectionTimeout = timeout
    ..userAgent = 'feralin-flutter-link-resolver';
  try {
    return await () async {
      final request = await client.getUrl(url);
      request.followRedirects = false;
      final response = await request.close();
      return (
        status: response.statusCode,
        location: response.headers.value(HttpHeaders.locationHeader),
      );
    }().timeout(timeout);
  } finally {
    client.close(force: true);
  }
}
