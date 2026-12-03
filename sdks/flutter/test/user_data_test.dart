// Açık izinli e-posta/telefon özeti (saas-api 0239): ortak vektörler ve izin kapısı.
import 'dart:convert';
import 'dart:io';

import 'package:feralin_flutter/src/core/types.dart';
import 'package:feralin_flutter/src/core/user_data.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

const granted = Consent(analytics: true, advertising: true);
const noAds = Consent(analytics: true, advertising: false);

Map<String, Object?>? hashesOf(Map<String, Object?> event) =>
    (event['properties'] as Map<String, Object?>?)?[userDataProperty]
        as Map<String, Object?>?;

void main() {
  test('ortak vektörler: Web ve Node SDK ile aynı sonuç', () {
    final file = File('../../packages/sdk-web/test/user-data-vectors.json');
    final vectors = jsonDecode(file.readAsStringSync()) as Map<String, Object?>;
    for (final raw in vectors['digests']! as List<Object?>) {
      final v = raw! as Map<String, Object?>;
      expect(sha256Hex(v['text']! as String), v['sha256']);
    }
    for (final raw in vectors['emails']! as List<Object?>) {
      final v = raw! as Map<String, Object?>;
      final input = v['input']! as String;
      final em = v['em'] as String?;
      final google = v['em_google'] as String?;
      expect(normalizeEmail(input), em, reason: input);
      expect(
        hashUserData(UserData(email: input)),
        em == null
            ? null
            : {
                'em': sha256Hex(em),
                if (google != null) 'em_google': sha256Hex(google),
              },
        reason: input,
      );
    }
    for (final raw in vectors['phones']! as List<Object?>) {
      final v = raw! as Map<String, Object?>;
      final input = v['input']! as String;
      final ph = v['ph'] as String?;
      expect(normalizePhone(input), ph, reason: input);
      expect(
        hashUserData(UserData(phone: input)),
        ph == null
            ? null
            : {'ph': sha256Hex(ph), 'ph_digits': sha256Hex(ph.substring(1))},
        reason: input,
      );
    }
  });

  test('özet yalnız reklam izniyle gider, düz değer hiçbir yerde yok', () async {
    final h = Harness();
    final logs = StringBuffer();
    final engine = await h.start(granted, log: logs.writeln);
    const data = UserData(email: 'Ayse@Example.com', phone: '+90 555 111 22 33');
    engine.identify('uye-1', userData: data);
    engine.track('sign_up', {
      'plan': 'pro',
      'fr_user_data': {'em': 'duz@example.com'},
    });
    engine.track('fr_flag_exposure', {'flag_key': 'x'});
    await engine.settle();
    final queued = h.store.peek(100).map((e) => e.payload).join();
    await engine.flush();
    await engine.settle();
    final signUp = h.sentEvents.firstWhere((e) => e['event_name'] == 'sign_up');
    expect(hashesOf(signUp), {
      'em': sha256Hex('ayse@example.com'),
      'ph': sha256Hex('+905551112233'),
      'ph_digits': sha256Hex('905551112233'),
    });
    expect(propsOf(signUp)['plan'], 'pro');
    expect(
      hashesOf(h.sentEvents.firstWhere((e) => e['event_name'] == 'fr_flag_exposure')),
      isNull,
    );
    final everything =
        '$queued$logs$data${h.transport.requests.map((r) => r.body).join()}';
    expect(
      RegExp('ayse@|555 111|5551112233"|duz@', caseSensitive: false).hasMatch(everything),
      isFalse,
    );
  });

  test('izin yokken hiçbir şey üretilmez; izin gelince yeniden çağrılır', () async {
    final h = Harness();
    final engine = await h.start(noAds);
    engine.identify('uye-2', userData: const UserData(email: 'veli@example.com'));
    await engine.setConsent(granted);
    engine.track('login', null);
    engine.identify('uye-2', userData: const UserData(email: 'veli@example.com'));
    engine.track('again', null);
    await engine.flush();
    await engine.settle();
    expect(hashesOf(h.sentEvents.firstWhere((e) => e['event_name'] == 'login')), isNull);
    expect(hashesOf(h.sentEvents.firstWhere((e) => e['event_name'] == 'again')), {
      'em': sha256Hex('veli@example.com'),
    });
  });

  test('izin geri çekilince bekleyen olaydan ve bellekten silinir', () async {
    final h = Harness();
    final engine = await h.start(granted);
    engine.identify('uye-3', userData: const UserData(email: 'kemal@example.com'));
    engine.track('sign_up', {'plan': 'pro'});
    await engine.settle();
    expect(h.store.peek(100).any((e) => e.payload.contains('fr_user_data')), isTrue);
    await engine.setConsent(noAds);
    final payloads = h.store.peek(100).map((e) => e.payload).toList();
    expect(payloads.any((p) => p.contains('fr_user_data')), isFalse);
    expect(payloads.any((p) => p.contains('"plan":"pro"')), isTrue);
    await engine.setConsent(granted);
    engine.track('login', null);
    await engine.settle();
    expect(h.store.peek(100).any((e) => e.payload.contains('fr_user_data')), isFalse);
  });

  test('kullanıcı değişince, geçersiz değerde ve çıkışta silinir', () async {
    final h = Harness();
    final engine = await h.start(granted);
    const data = UserData(email: 'deniz@example.com');
    engine.identify('uye-4', userData: data);
    engine.identify('uye-4');
    engine.track('same_user', null);
    engine.identify('uye-5');
    engine.track('other_user', null);
    engine.identify('uye-5', userData: data);
    engine.identify('uye-5', userData: const UserData(email: 'gecersiz'));
    engine.track('invalid_value', null);
    await engine.settle();
    final withHash = h.store
        .peek(100)
        .where((e) => e.payload.contains('fr_user_data'))
        .toList();
    expect(withHash, hasLength(1));
    expect(withHash.single.payload, contains('same_user'));
    engine.identify('uye-5', userData: data);
    await engine.reset();
    engine.track('after_reset', null);
    await engine.settle();
    expect(h.store.peek(100).any((e) => e.payload.contains('fr_user_data')), isFalse);
  });

  test('çocuk kipinde reklam izni kapalı sayılır, özet ve reklam kimliği yok', () async {
    final h = Harness();
    var reads = 0;
    final engine = await h.start(
      granted,
      childDirected: true,
      collectAdvertisingId: true,
      advertisingId: () async {
        reads++;
        return '38400000-8cf0-11bd-b23e-10b96e40000d';
      },
    );
    engine.identify('uye-6', userData: const UserData(email: 'cocuk@example.com'));
    engine.track('child_event', null);
    await engine.flush();
    await engine.settle();
    expect(reads, 0);
    expect(h.referrerReads, 0);
    expect(engine.status().consent?.advertising, isFalse);
    expect(engine.status().consent?.personalization, isFalse);
    expect(h.sentEvents, isNotEmpty);
    for (final event in h.sentEvents) {
      expect((event['consent']! as Map<String, Object?>)['advertising'], isFalse);
      expect(jsonEncode(event), isNot(contains('fr_user_data')));
      expect(jsonEncode(event), isNot(contains('advertising_id')));
    }
  });

  test('izin süresi dolunca verilmemiş sayılır; yeniden onay zamanı yeniler', () async {
    final h = Harness();
    await h.start(granted, consentMaxAgeDays: 1);
    h.clock.now += 2 * 86400000;
    final engine = await h.start(granted, consentMaxAgeDays: 1);
    expect(engine.status().advertisingConsentExpired, isTrue);
    expect(engine.status().consent?.advertising, isNull);
    engine.identify('uye-7', userData: const UserData(email: 'sure@example.com'));
    engine.track('expired_event', null);
    await engine.settle();
    expect(h.store.peek(100).any((e) => e.payload.contains('fr_user_data')), isFalse);
    await engine.confirmAdvertisingConsent();
    expect(engine.status().advertisingConsentExpired, isFalse);
    expect(engine.status().consent?.advertising, isTrue);
    engine.identify('uye-7', userData: const UserData(email: 'sure@example.com'));
    engine.track('confirmed_event', null);
    await engine.settle();
    expect(h.store.peek(100).any((e) => e.payload.contains('fr_user_data')), isTrue);
  });

  test('izin süresi: aynı izni yeniden vermek zamanı sıfırlamaz, ret siler', () async {
    final h = Harness();
    final engine = await h.start(granted, consentMaxAgeDays: 10);
    final first = h.store.get('ad_consent_at');
    expect(first, '${h.clock.now}');
    h.clock.now += 1000;
    await engine.setConsent(granted);
    expect(h.store.get('ad_consent_at'), first);
    await engine.setConsent(noAds);
    expect(h.store.get('ad_consent_at'), isNull);
    expect(
      const FeralinConfig(
        projectKey: 'pk_test_x',
        collectUrl: 'https://c',
        consentMaxAgeDays: 0,
      ).validationError(),
      isNotNull,
    );
  });

  test('reklam kimliği yalnız seçenek ve izin açıkken, ilk açılışta bir kez', () async {
    const id = '38400000-8CF0-11BD-B23E-10B96E40000D';
    Future<Map<String, Object?>> firstOpen({
      required bool collect,
      Consent consent = granted,
      String? value = id,
      bool provider = false,
    }) async {
      final h = Harness();
      final engine = await h.start(
        consent,
        collectAdvertisingId: collect,
        advertisingId: () async => provider ? 'kullanilmaz' : value,
        advertisingIdProvider: provider ? () async => value : null,
      );
      await engine.flush();
      await engine.settle();
      return propsOf(
        h.sentEvents.firstWhere((e) => e['event_name'] == 'app_first_open'),
      );
    }

    expect((await firstOpen(collect: true))['advertising_id'], id.toLowerCase());
    expect((await firstOpen(collect: true, provider: true))['advertising_id'], id.toLowerCase());
    expect((await firstOpen(collect: false)).containsKey('advertising_id'), isFalse);
    expect((await firstOpen(collect: true, consent: noAds)).containsKey('advertising_id'), isFalse);
    for (final bad in [null, 'cihaz', '00000000-0000-0000-0000-000000000000']) {
      expect((await firstOpen(collect: true, value: bad)).containsKey('advertising_id'), isFalse);
    }
    expect((await firstOpen(collect: true))['consent_at'], isNotNull);
  });
}
