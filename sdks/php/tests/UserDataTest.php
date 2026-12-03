<?php

declare(strict_types=1);

namespace Feralin\Tests;

use Feralin\Client;
use Feralin\Consent;
use Feralin\Transport;
use Feralin\UserDataHash;
use PHPUnit\Framework\TestCase;

/** E-posta/telefon özeti (saas-api 0239): özet bu süreçte üretilir, düz değer olaya, kuyruğa ve günlüğe girmez; yalnız reklam izniyle. */
final class UserDataTest extends TestCase
{
    /** @var list<string> Gönderilen gövdeler. */
    private array $bodies = [];
    /** @var list<string> */
    private array $logs = [];

    /** @param array<string, mixed> $options */
    private function client(Consent $consent, array $options = []): Client
    {
        $record = function (string $body): void {
            $this->bodies[] = $body;
        };
        $transport = new class ($record) implements Transport {
            /** @param callable(string): void $record */
            public function __construct(private $record)
            {
            }

            public function post(string $url, string $body, array $headers, float $timeoutSeconds): array
            {
                ($this->record)($body);
                return ['status' => 202, 'body' => '{"batch_id":"b1","accepted":1,"rejected":0}', 'retryAfter' => null];
            }
        };
        return new Client('pk_test_php_unit_0001', 'http://collector.test', $options + [
            'transport' => $transport,
            'consent' => $consent,
            'flushOnShutdown' => false,
            'logger' => function (string $level, string $message): void {
                $this->logs[] = $message;
            },
        ]);
    }

    /** @return list<array<string, mixed>> */
    private function events(Client $client): array
    {
        $client->flush();
        return json_decode($this->bodies[count($this->bodies) - 1], true)['events'];
    }

    private static function sha(string $text): string
    {
        return hash('sha256', $text);
    }

    public function testOrtakVektorler(): void
    {
        $path = getenv('FERALIN_USER_DATA_VECTORS') ?: __DIR__ . '/../../../packages/sdk-web/test/user-data-vectors.json';
        if (!is_file($path)) {
            self::markTestSkipped('ortak vektör dosyası yok (paket depo dışında): ' . $path);
        }
        $vectors = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
        foreach ($vectors['emails'] as $v) {
            self::assertSame($v['em'], UserDataHash::normalizeEmail($v['input']), $v['input']);
            $expected = null;
            if ($v['em'] !== null) {
                $expected = ['em' => self::sha($v['em'])];
                if ($v['em_google'] !== null) {
                    $expected['em_google'] = self::sha($v['em_google']);
                }
            }
            self::assertSame($expected, UserDataHash::hash(['email' => $v['input']]), $v['input']);
        }
        foreach ($vectors['phones'] as $v) {
            self::assertSame($v['ph'], UserDataHash::normalizePhone($v['input']), $v['input']);
            $expected = $v['ph'] === null ? null : ['ph' => self::sha($v['ph']), 'ph_digits' => self::sha(substr($v['ph'], 1))];
            self::assertSame($expected, UserDataHash::hash(['phone' => $v['input']]), $v['input']);
        }
        foreach ($vectors['digests'] as $v) {
            self::assertSame($v['sha256'], self::sha($v['text']));
        }
    }

    public function testJavaScriptSinirlari(): void
    {
        // Node çıktısıyla karşılaştırılmış sınırlar: U+0085 boşluk değildir, sondaki Σ ς olur, uzunluk UTF-16 birimiyle sayılır.
        self::assertSame("\u{0085}a@example.com", UserDataHash::normalizeEmail("\u{0085}a@example.com"));
        self::assertSame('a@example.com', UserDataHash::normalizeEmail("a@example.com\n"));
        foreach (['ΟΔΟΣ' => 'οδος', 'Σ' => 'σ', 'ΑΣ.Β' => 'ασ.β', 'ΑΣ.' => 'ας.', 'ΑΣ1' => 'ας1', "ΑΣ\u{00AD}Β" => "ασ\u{00AD}β"] as $input => $expected) {
            self::assertSame("$expected@example.com", UserDataHash::normalizeEmail("$input@example.com"));
        }
        self::assertNotNull(UserDataHash::normalizeEmail(str_repeat("\u{1F600}", 32) . '@example.com'));
        self::assertNull(UserDataHash::normalizeEmail(str_repeat("\u{1F600}", 33) . '@example.com'));
        // Bozuk UTF-8 özetlenmez.
        self::assertNull(UserDataHash::hash(['email' => "a\xFF@example.com", 'phone' => "+905551112233\xFF"]));
    }

    public function testGecersizGirdiNull(): void
    {
        foreach ([null, 'ali@example.com', 5, [], ['email' => 5, 'phone' => ['+905551112233']], ['email' => 'x']] as $input) {
            self::assertNull(UserDataHash::hash($input));
        }
    }

    public function testYalnizOzetGider(): void
    {
        $client = $this->client(new Consent(true), ['queueLimit' => 3]);
        $granted = new Consent(analytics: true, advertising: true);
        for ($i = 0; $i < 4; $i++) {
            $client->track('sign_up', ['plan' => 'pro'], ['consent' => $granted, 'userData' => ['email' => 'Ayse@Example.com', 'phone' => '+90 555 111 22 33']]);
        }
        $client->trackRevenue(['transactionId' => 't1', 'amountMinor' => 4999, 'currency' => 'TRY'], ['consent' => $granted, 'userData' => ['email' => 'ayse@example.com']]);
        $events = $this->events($client);
        self::assertSame([
            'plan' => 'pro',
            'fr_user_data' => ['em' => self::sha('ayse@example.com'), 'ph' => self::sha('+905551112233'), 'ph_digits' => self::sha('905551112233')],
        ], $events[0]['properties']);
        self::assertSame(['em' => self::sha('ayse@example.com')], $events[2]['properties']['fr_user_data']);
        $dump = implode("\n", $this->bodies) . implode("\n", $this->logs);
        self::assertDoesNotMatchRegularExpression('/ayse@example|555 111|5551112233"/i', $dump);
    }

    public function testIzinYokkenUretilmez(): void
    {
        $client = $this->client(new Consent(true));
        $client->track('sign_up', ['plan' => 'pro', 'fr_user_data' => ['em' => 'duz@example.com']], ['userData' => ['email' => 'veli@example.com']]);
        $client->track('login', ['fr_user_data' => 'duz@example.com'], ['userData' => ['email' => 'veli@example.com']]);
        $events = $this->events($client);
        self::assertSame(['plan' => 'pro'], $events[0]['properties']);
        self::assertArrayNotHasKey('properties', $events[1]);
        self::assertStringNotContainsString('example.com', $this->bodies[0]);
    }

    public function testCagiranDegeriSistemOlayiVeSinir(): void
    {
        $client = $this->client(new Consent(analytics: true, advertising: true));
        $client->setGlobalProperties(['fr_user_data' => 'duz-deger']);
        $client->track('sign_up', ['fr_user_data' => ['em' => 'duz@example.com']]);
        $client->track('fr_flag_exposure', ['flag_key' => 'x'], ['userData' => ['email' => 'x@example.com']]);
        $client->clearGlobalProperties();
        $full = [];
        for ($i = 0; $i < 100; $i++) {
            $full["k$i"] = $i;
        }
        $client->track('full', $full, ['userData' => ['email' => 'x@example.com']]);
        $events = $this->events($client);
        self::assertArrayNotHasKey('properties', $events[0]);
        self::assertSame(['flag_key' => 'x'], $events[1]['properties']);
        self::assertSame($full, $events[2]['properties']);
    }
}
