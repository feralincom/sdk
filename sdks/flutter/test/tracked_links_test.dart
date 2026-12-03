import 'dart:async';
import 'dart:io';

import 'package:feralin_flutter/src/core/tracked_links.dart';
import 'package:feralin_flutter/src/core/transport.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('çözücü', () {
    late List<String> asked;

    setUp(() => asked = []);

    TrackedLinkResolver resolver(Map<String, TrackedLinkHopResult> hops) =>
        TrackedLinkResolver(
          open: (url) async {
            asked.add(url.toString());
            final hop = hops[url.toString()];
            if (hop == null) throw const SocketException('bilinmeyen adres');
            return hop;
          },
        );

    test('iki adımlı zincir kısa linke çözülür', () async {
      final result = await resolver({
        'https://click.esp.example/ls/abc': (
          status: 302,
          location: 'https://track.esp.example/r/2',
        ),
        'https://track.esp.example/r/2': (
          status: 301,
          location: '  https://marka.fera.fly/kod  ',
        ),
        'https://marka.fera.fly/kod': (status: 200, location: null),
      }).resolve('https://click.esp.example/ls/abc');
      expect(result, 'https://marka.fera.fly/kod');
      expect(asked, hasLength(3));
    });

    test('göreli Location geçerli adrese göre çözülür', () async {
      final result = await resolver({
        'https://click.esp.example/a/b?x=1': (status: 302, location: '/r/kod?y=2'),
        'https://click.esp.example/r/kod?y=2': (status: 303, location: 'son'),
        'https://click.esp.example/r/son': (status: 204, location: null),
      }).resolve('https://click.esp.example/a/b?x=1');
      expect(result, 'https://click.esp.example/r/son');
    });

    test('https olmayan adres izlenmez', () async {
      expect(
        await resolver({}).resolve('http://click.esp.example/a'),
        'http://click.esp.example/a',
      );
      expect(await resolver({}).resolve('myapp://ac/1'), 'myapp://ac/1');
      expect(await resolver({}).resolve('bozuk adres'), 'bozuk adres');
      expect(await resolver({}).resolve(''), '');
      expect(asked, isEmpty);
    });

    test('zincir http adrese varınca durur', () async {
      final result = await resolver({
        'https://click.esp.example/a': (
          status: 302,
          location: 'http://duz.example/b',
        ),
      }).resolve('https://click.esp.example/a');
      expect(result, 'http://duz.example/b');
      expect(asked, ['https://click.esp.example/a']);
    });

    test('en çok dört adım okunur', () async {
      final result = await resolver({
        for (var i = 0; i < 10; i++)
          'https://esp.example/$i': (
            status: 302,
            location: 'https://esp.example/${i + 1}',
          ),
      }).resolve('https://esp.example/0');
      expect(result, 'https://esp.example/4');
      expect(asked, hasLength(TrackedLinkResolver.maxHops));
    });

    test('3xx değilse ya da Location boşsa o anki adres döner', () async {
      expect(
        await resolver({
          'https://esp.example/a': (status: 200, location: 'https://x.example/'),
        }).resolve('https://esp.example/a'),
        'https://esp.example/a',
      );
      expect(
        await resolver({
          'https://esp.example/a': (status: 404, location: null),
        }).resolve('https://esp.example/a'),
        'https://esp.example/a',
      );
      expect(
        await resolver({
          'https://esp.example/a': (status: 302, location: '   '),
        }).resolve('https://esp.example/a'),
        'https://esp.example/a',
      );
      expect(
        await resolver({
          'https://esp.example/a': (status: 302, location: null),
        }).resolve('https://esp.example/a'),
        'https://esp.example/a',
      );
    });

    test('hata fırlatmaz: ilk adımda özgün, sonrakinde varılan adres döner', () async {
      expect(
        await resolver({}).resolve('https://esp.example/a'),
        'https://esp.example/a',
      );
      expect(
        await resolver({
          'https://esp.example/a': (status: 302, location: 'https://esp.example/b'),
        }).resolve('https://esp.example/a'),
        'https://esp.example/b',
      );
      final timeout = TrackedLinkResolver(
        open: (_) => throw TimeoutException('zaman aşımı'),
      );
      expect(await timeout.resolve('https://esp.example/a'), 'https://esp.example/a');
    });

    test('ayrıştırılamayan Location o anki adresi döndürür', () async {
      final result = await resolver({
        'https://esp.example/a': (status: 302, location: 'https://[bozuk'),
      }).resolve('https://esp.example/a');
      expect(result, 'https://esp.example/a');
    });
  });

  /// Yerel gerçek soket üzerinde tek adım.
  group('gerçek adım', () {
    late HttpServer server;
    late String base;
    HttpHeaders? receivedHeaders;
    String? receivedMethod;
    var targetHits = 0;

    setUp(() async {
      targetHits = 0;
      server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      base = 'http://127.0.0.1:${server.port}';
      server.listen((request) async {
        switch (request.uri.path) {
          case '/redirect':
            receivedHeaders = request.headers;
            receivedMethod = request.method;
            request.response.statusCode = 302;
            request.response.headers.set('Location', '$base/target');
            request.response.write('gövde okunmaz');
          case '/plain':
            request.response.statusCode = 200;
            request.response.write('x' * 4096);
          default:
            targetHits++;
            request.response.statusCode = 204;
        }
        await request.response.close();
      });
    });

    tearDown(() => server.close(force: true));

    test('yönlendirme izlenmez; durum, Location ve User-Agent', () async {
      final hop = await ioTrackedLinkHop(Uri.parse('$base/redirect'));
      expect(hop.status, 302);
      expect(hop.location, '$base/target');
      expect(targetHits, 0);
      expect(receivedMethod, 'GET');
      expect(
        receivedHeaders!.value('user-agent'),
        'feralin-flutter-link-resolver',
      );
    });

    test('Location yoksa null', () async {
      final hop = await ioTrackedLinkHop(Uri.parse('$base/plain'));
      expect(hop.status, 200);
      expect(hop.location, isNull);
    });

    test('ağ hatası fırlatır, çözücü yutar', () async {
      final port = server.port;
      await server.close(force: true);
      await expectLater(
        ioTrackedLinkHop(Uri.parse('http://127.0.0.1:$port/redirect')),
        throwsA(isA<Object>()),
      );
    });
  });
}
