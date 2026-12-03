<!-- GENERATED: scripts/sdk-dry-run/docs.mjs (elle düzenlemeyin; sdks/capabilities.yaml ve SDK README'sinden üretilir) -->

# Ruby / Rails: kurulum ve durum

> Bu belge `sdks/capabilities.yaml` ve `sdks/ruby/README.md` dosyalarından üretilir. Durumlar yalnız gerçekten koşulmuş testlere dayanır; `PASS` yerel kanıttır, registry yayını ve Super Admin kanıtı ayrı halkalardır.

## Özet

| Alan | Değer |
|---|---|
| Dil | Ruby |
| Paket | `feralin` |
| Sürüm | 0.2.0 |
| Yaşam döngüsü | REGISTRY_VERIFIED |
| Kaynak dizin | `sdks/ruby` |
| Registry | RubyGems: **PUBLISHED** (sonraki adım: RubyGems.org hesabı, MFA (UI and API); push_rubygem kapsamlı rubygems_ önekli API anahtarı (GEM_HOST_API_KEY) ya da pending trusted publisher; ad rezervasyonu yok, feralin ilk yayında alınır) |
| Derleme | `cd sdks/ruby && ruby -S gem build feralin.gemspec` |
| Test | `cd sdks/ruby && ruby -S rake test` |

## Kurulum

```bash
cd sdks/ruby
gem build feralin.gemspec
gem install --local feralin-0.2.0.gem
```

## İlk kullanım

```ruby
require "feralin"

client = Feralin::Client.new(
  ENV.fetch("FERALIN_PROJECT_KEY"),   # yalnız pk_ kabul edilir, sk_ reddedilir
  "https://collect.example.com",
  consent: Feralin::Consent.new(analytics: true)
)

event = client.track("order_completed", { order_id: "ord_1", amount: 249.9 }, user_id: "user_42")
result = client.flush                 # fırlatmaz; sonuç result.error içinde
client.close                          # kalanı en çok 5 sn içinde gönderir
```

## Yetenekler

| Yetenek | Durum |
|---|---|
| event | SUPPORTED |
| batch | PARTIAL (bellek içi kuyruk, kalıcı değil) |
| consent | SUPPORTED (istemci, olay ve Rack isteği düzeyinde) |
| identity | PARTIAL (identify, Rack istek başına; açık izinli e-posta/telefon özeti (fr_user_data; yalnız reklam ölçümü izniyle, düz değer kuyruğa girmez; Web ve Node ile ortak vektörler) birim testli, group, set_user_properties Minitest testli; reset ve global özellik yok) |
| attribution | N/A |
| deeplink | N/A |
| revenue | PARTIAL (trackRevenue → feralin_purchase istemci beyanı; verified yalnız sunucuda, makbuz doğrulayıcı BLOCKED_EXTERNAL; Minitest testli, gerçek toplayıcı e2e yok) |
| error | PARTIAL (captureError → fr_error, Android ErrorEvent ile aynı gövde: temizlenmiş mesaj, parmak izi, en çok 5 konum; sınır ve örnekleme; Minitest testli, sembolleştirme yok) |
| replay | N/A |
| tracing | PLANNED |

## Doğrulama zinciri

| Halka | Durum | Not |
|---|---|---|
| source | PASS |  |
| build | PASS | gem build uyarısız; 0 çalışma zamanı bağımlılığı. |
| test | PASS | 3 Aralık 2026: Minitest 72 test, 0 hata, 1 atlandı: gerçek Process.fork Windows'ta yok, çatallanma pid taklidiyle sınandı; ortak e-posta/telefon vektörleri dahil. rake test:rails önceki sürümde gerçek Rails 8.1.4.1 ve rack 3.2.8 ile 5 test geçti. |
| registry | PASS | RubyGems'te yayımlandı: feralin 0.2.0 (3 Aralık 2026, git 97988774, gem push --otp; geri okuma: api/v2 kaydı ve indirilen .gem sha256 d19dde0f5bf1c561, yerel .gem ile aynı). Önceki: feralin 0.1.0 (19 Kasım 2026, paket git b912a59b, gem push --otp; RubyGems hesabı MFA UI and API). Geri okuma: api/v2 sürüm kaydı sha256 f2a9da419bb8b313 yerel .gem ile aynı. |
| clean_install | PASS | Registry'den temiz kurulum (3 Aralık 2026): FERALIN_E2E_FROM_REGISTRY=1 node scripts/sdk-e2e/run.mjs ruby: feralin 0.2.0 boş dizine yalnız https://rubygems.org kaynağından kuruldu, sha256 aynı. Önceki: gem build çıktısı boş GEM_HOME içine --local ile kuruldu. |
| event_receipt | PASS | Registry'den kurulan 0.2.0 ile (3 Aralık 2026): outbox 11 satır, ClickHouse'ta 4 olay tam bir kez, izinsiz 2 olay yok, yanlış anahtar 401. scripts/sdk-e2e/run.mjs ruby: 202, outbox, izinsiz red, 401, idempotency, Rack istek başına izin. |
| documentation | PASS | docs/sdk/ruby.md: kurulum ve kullanım kod blokları README'den, yetenek ve zincir durumu yetenek dosyasından üretilir (scripts/sdk-dry-run/docs.mjs); registry yayını ve Super Admin kanıtı ayrı halkadır. |
| super_admin_proof | NOT_STARTED |  |
