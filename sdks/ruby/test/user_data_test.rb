# frozen_string_literal: true

require "digest"
require "test_helper"

# E-posta/telefon özeti (saas-api 0239): özet bu süreçte üretilir, düz değer olaya, kuyruğa ve günlüğe girmez; yalnız reklam izniyle.
class UserDataRulesTest < Minitest::Test
  VECTORS_PATH = File.expand_path("../../../packages/sdk-web/test/user-data-vectors.json", __dir__)

  def sha(text)
    Digest::SHA256.hexdigest(text)
  end

  def test_shared_vectors
    skip "ortak vektör dosyası yok (gem depo dışında)" unless File.exist?(VECTORS_PATH)

    vectors = JSON.parse(File.read(VECTORS_PATH, encoding: "utf-8"))
    vectors["emails"].each do |v|
      input = v["input"]
      normalized = Feralin::UserData.normalize_email(input)
      hashed = Feralin::UserData.digest({ email: input })
      if v["em"].nil?
        assert_nil normalized, input
        assert_nil hashed, input
      else
        expected = { "em" => sha(v["em"]) }
        expected["em_google"] = sha(v["em_google"]) if v["em_google"]
        assert_equal v["em"], normalized, input
        assert_equal expected, hashed, input
      end
    end
    vectors["phones"].each do |v|
      input = v["input"]
      normalized = Feralin::UserData.normalize_phone(input)
      hashed = Feralin::UserData.digest({ "phone" => input })
      if v["ph"].nil?
        assert_nil normalized, input
        assert_nil hashed, input
      else
        assert_equal v["ph"], normalized, input
        assert_equal({ "ph" => sha(v["ph"]), "ph_digits" => sha(v["ph"][1..-1]) }, hashed, input)
      end
    end
    vectors["digests"].each { |v| assert_equal v["sha256"], sha(v["text"]) }
  end

  # Node çıktısıyla karşılaştırılmış sınırlar: U+0085 boşluk değildir, sondaki Σ ς olur, uzunluk UTF-16 birimiyle sayılır.
  def test_javascript_edges
    {
      "\u0085a" => "\u0085a", "ΟΔΟΣ" => "οδος", "Σ" => "σ", "ΑΣ.Β" => "ασ.β", "ΑΣ." => "ας.", "ΑΣ1" => "ας1",
      "ΑΣ­Β" => "ασ­β", "\u{1F600}" * 32 => "\u{1F600}" * 32
    }.each do |input, expected|
      assert_equal "#{expected}@example.com", Feralin::UserData.normalize_email("#{input}@example.com")
    end
    assert_equal "a@example.com", Feralin::UserData.normalize_email("a@example.com\n")
    assert_nil Feralin::UserData.normalize_email("#{"\u{1F600}" * 33}@example.com")
    assert_equal "ayşe@example.com", Feralin::UserData.normalize_email("AYŞE@example.com".encode(Encoding::UTF_16LE))
    assert_nil Feralin::UserData.digest({ email: "a\xFF@example.com", phone: "+905551112233\xFF" })
    assert_nil Feralin::UserData.digest({ email: "a\xFF@example.com".b })
  end

  def test_invalid_input_is_nil
    [nil, "ali@example.com", 5, {}, { email: 5, phone: ["+905551112233"] }, { email: "x" }].each do |input|
      assert_nil Feralin::UserData.digest(input), input.inspect
    end
  end
end

class UserDataClientTest < ClientTestCase
  GRANTED = Feralin::Consent.new(analytics: true, advertising: true)

  def sha(text)
    Digest::SHA256.hexdigest(text)
  end

  def flushed(client)
    assert client.flush.ok?
    @collector.request(@collector.count - 1)[:body]["events"]
  end

  def test_only_digest_is_sent
    logger = MemoryLogger.new
    client = make_client(queue_limit: 2, logger: logger)
    data = { email: "Ayse@Example.com", phone: "+90 555 111 22 33" }
    2.times { client.track("sign_up", { plan: "pro" }, user_data: data, consent: GRANTED) }
    client.track_revenue("t1", 4999, "TRY", user_data: { email: "ayse@example.com" }, consent: GRANTED)
    events = flushed(client)
    expected = { "em" => sha("ayse@example.com"), "ph" => sha("+905551112233"), "ph_digits" => sha("905551112233") }
    assert_equal({ "plan" => "pro", "fr_user_data" => expected }, events[0]["properties"])
    assert_equal({ "em" => sha("ayse@example.com") }, events[1]["properties"]["fr_user_data"])
    dump = JSON.generate(@collector.request(0)[:body]) + logger.lines.join("\n") + client.inspect
    refute_match(/ayse@example|555 111|5551112233"/i, dump)
  end

  def test_no_advertising_consent_no_digest
    client = make_client
    client.track("sign_up", { plan: "pro", fr_user_data: { em: "duz@example.com" } }, user_data: { email: "veli@example.com" })
    client.track("login", { fr_user_data: "duz@example.com" }, user_data: { email: "veli@example.com" })
    events = flushed(client)
    assert_equal({ "plan" => "pro" }, events[0]["properties"])
    refute events[1].key?("properties")
    refute_includes JSON.generate(events), "example.com"
  end

  def test_caller_value_system_event_and_limit
    client = make_client(consent: GRANTED)
    client.track("sign_up", { fr_user_data: { em: "duz@example.com" } })
    client.track("fr_flag_exposure", { flag_key: "x" }, user_data: { email: "x@example.com" })
    full = (0...100).to_h { |i| ["k#{i}", i] }
    client.track("full", full, user_data: { email: "x@example.com" })
    client.track("only_digest", nil, user_data: { "email" => "x@example.com" })
    events = flushed(client)
    refute events[0].key?("properties")
    assert_equal({ "flag_key" => "x" }, events[1]["properties"])
    assert_equal full, events[2]["properties"]
    assert_equal({ "fr_user_data" => { "em" => sha("x@example.com") } }, events[3]["properties"])
  end
end
