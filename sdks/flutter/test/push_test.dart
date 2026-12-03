import 'package:feralin_flutter/feralin_flutter.dart';
import 'package:feralin_flutter/src/core/push.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

const _granted = Consent(analytics: true);
const _fcmToken = 'dGVzdC1pbnN0YW5jZQ:APA91bHPRgkF3JUikC4ENAHEeMrd41Zxv3hVZjC9KtT8OvPVGJ-hQMRKRrZuJAEcl7B338qju59zJMjw2DELjzEvxwYv7hH5Ynpc1ODQ0aT4U4OFEeco8ohsN5PjL1iC2dNtk2BAokeMCg2ZXKqpc8FXKmhX94kIxQ';
final _apnsHex = 'a1b2c3d4' * 8;

void main() {
  late Harness h;

  setUp(() => h = Harness());

  Future<List<Map<String, Object?>>> sent(dynamic sdk, String name) async {
    await sdk.flush();
    await sdk.settle();
    return h.sentEvents.where((e) => e['event_name'] == name).toList();
  }

  group('push belirteci', () {
    test('FCM belirteci kırpılır ve fr_push_token olarak gider', () async {
      final sdk = await h.start(_granted);
      final id = sdk.setPushToken('  $_fcmToken\n');
      expect(id, isNotNull);
      final events = await sent(sdk, 'fr_push_token');
      expect(events, hasLength(1));
      expect(events.single['event_id'], id);
      expect(propsOf(events.single), {'push_token': _fcmToken});
    });

    test('onaltılı APNs belirteci aynı kuralla kabul edilir', () async {
      final sdk = await h.start(_granted, platform: 'flutter_ios');
      expect(sdk.setPushToken(_apnsHex), isNotNull);
      final events = await sent(sdk, 'fr_push_token');
      expect(propsOf(events.single)['push_token'], _apnsHex);
    });

    test('geçersiz belirteç olay üretmez', () async {
      final sdk = await h.start(_granted);
      expect(sdk.setPushToken(''), isNull);
      expect(sdk.setPushToken('a' * 19), isNull);
      expect(sdk.setPushToken('a' * 4097), isNull);
      expect(sdk.setPushToken('${'a' * 30} ${'b' * 30}'), isNull);
      expect(sdk.setPushToken('${'a' * 30}/+'), isNull);
      expect(sdk.setPushToken('${'a' * 30}ğ'), isNull);
      expect(await sent(sdk, 'fr_push_token'), isEmpty);
    });

    test('sınır uzunlukları kabul edilir', () {
      expect(normalizePushToken('a' * 20), 'a' * 20);
      expect(normalizePushToken('a' * 4096), hasLength(4096));
      expect(normalizePushToken('A0:_-.=${'z' * 20}'), isNotNull);
    });

    test('aynı belirteç ikinci kez gönderilmez, yenisi gönderilir', () async {
      final sdk = await h.start(_granted);
      expect(sdk.setPushToken(_fcmToken), isNotNull);
      expect(sdk.setPushToken(_fcmToken), isNull);
      expect(sdk.setPushToken(' $_fcmToken '), isNull);
      expect(sdk.setPushToken('${_fcmToken}X'), isNotNull);
      // Önceki belirtece dönüş yeni bir değişikliktir.
      expect(sdk.setPushToken(_fcmToken), isNotNull);
      expect(await sent(sdk, 'fr_push_token'), hasLength(3));
    });

    test('izin yokken olay üretilmez, izin gelince aynı belirteç gider', () async {
      final sdk = await h.start(null);
      expect(sdk.setPushToken(_fcmToken), isNull);
      await sdk.settle();
      expect(h.store.size, 0);
      await sdk.setConsent(_granted);
      await sdk.settle();
      expect(sdk.setPushToken(_fcmToken), isNotNull);
      expect(await sent(sdk, 'fr_push_token'), hasLength(1));
    });

    test('global özellik belirteç olayına eklenmez', () async {
      final sdk = await h.start(_granted);
      sdk.setGlobalProperties({'app_release': '2.4.0'});
      sdk.setPushToken(_fcmToken);
      final events = await sent(sdk, 'fr_push_token');
      expect(propsOf(events.single), {'push_token': _fcmToken});
    });
  });

  group('push açılışı', () {
    test('yalnız kapalı liste taşınır, fr_push_id push_id olur', () async {
      final sdk = await h.start(_granted);
      final id = sdk.trackPushOpen({
        'utm_source': ' bulten ',
        'utm_medium': 'push_kampanya',
        'utm_campaign': 'kasim',
        'utm_term': 't',
        'utm_content': 'c',
        'fr_push_id': 'p-42',
        'title': 'Gizli başlık',
        'body': 'Gizli gövde',
        'email': 'a@b.co',
        'fr_click': 'clk_1234567890abcdef',
      });
      expect(id, isNotNull);
      final events = await sent(sdk, 'fr_push_open');
      expect(events.single['event_id'], id);
      expect(propsOf(events.single), {
        'utm_source': 'bulten',
        'utm_medium': 'push_kampanya',
        'utm_campaign': 'kasim',
        'utm_term': 't',
        'utm_content': 'c',
        'push_id': 'p-42',
      });
    });

    test('kampanya bilgisi yoksa utm_medium push olur', () async {
      final sdk = await h.start(_granted);
      expect(sdk.trackPushOpen(const {}), isNotNull);
      final events = await sent(sdk, 'fr_push_open');
      expect(propsOf(events.single), {'utm_medium': 'push'});
    });

    test('sözleşme dışı değer düşer', () {
      expect(
        pushOpenProperties({
          'utm_source': 42,
          'utm_campaign': '   ',
          'utm_term': 'x' * 129,
          'utm_content': 'a\u0007b',
          'utm_medium': 'satır\nsonu',
          'fr_push_id': 'y' * 128,
        }),
        {'push_id': 'y' * 128, 'utm_medium': 'push'},
      );
    });

    test('kaldırma ölçümü bildirimi açılış sayılmaz', () async {
      final sdk = await h.start(_granted);
      expect(
        sdk.trackPushOpen({'fr_uninstall_check': '1', 'utm_source': 'x'}),
        isNull,
      );
      expect(await sent(sdk, 'fr_push_open'), isEmpty);
    });

    test('izin yokken olay üretilmez', () async {
      final sdk = await h.start(null);
      expect(sdk.trackPushOpen({'utm_source': 'x'}), isNull);
      await sdk.settle();
      expect(h.store.size, 0);
    });

    test('isUninstallCheck yalnız "1" dizgesinde doğrudur', () {
      expect(Feralin.isUninstallCheck({'fr_uninstall_check': '1'}), isTrue);
      expect(Feralin.isUninstallCheck({'fr_uninstall_check': 1}), isFalse);
      expect(Feralin.isUninstallCheck({'fr_uninstall_check': '0'}), isFalse);
      expect(Feralin.isUninstallCheck(const {}), isFalse);
    });
  });

  test('facade başlatılmadan null döner, fırlatmaz', () {
    expect(Feralin.setPushToken(_fcmToken), isNull);
    expect(Feralin.trackPushOpen({'utm_source': 'x'}), isNull);
  });
}
