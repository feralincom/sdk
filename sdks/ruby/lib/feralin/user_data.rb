# frozen_string_literal: true

require "digest"

module Feralin
  # Açık izinli e-posta/telefon özeti (reklam ağı sunucu dönüşümü, saas-api migrasyonu 0239). Web ve Node SDK ile aynı kurallar; ortak
  # vektörler packages/sdk-web/test/user-data-vectors.json. Düz değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya,
  # kuyruğa, günlüğe ve ağa yalnız özet (`fr_user_data`) girer.
  #
  # - em: kırpılmış küçük harfli e-posta; em_google: gmail.com / googlemail.com'da `@` öncesi nokta ve `+` sonrası atılmış biçim.
  # - ph: E.164 (`+` ile); ph_digits: `+` atılmış E.164. Ülke kodsuz numara telefon sayılmaz.
  module UserData
    PROPERTY = "fr_user_data"
    MAX_EMAIL_LENGTH = 254

    # JavaScript \s kümesi; Ruby'nin \s sınıfı yalnız ASCII boşlukları sayar.
    SPACE = "\\t\\n\\v\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF"
    TRIM_FORMAT = /\A[#{SPACE}]+|[#{SPACE}]+\z/.freeze
    EMAIL_FORMAT = /\A([^#{SPACE}@]+)@[^#{SPACE}@]+\.([^#{SPACE}@.]+)\z/.freeze
    PHONE_NOISE = /[#{SPACE}().\-]/.freeze
    PHONE_FORMAT = /\A\+[1-9][0-9]{7,14}\z/.freeze

    # Ruby sözcük sonundaki Σ harfini σ yapar, JavaScript ς yapar. Unicode Final_Sigma kuralı: öncesinde harf var, sonrasında yok;
    # aradaki yok sayılan işaretler (Case_Ignorable) atlanır.
    CASED = "\\p{Lu}\\p{Ll}\\p{Lt}"
    CASE_IGNORABLE = "\\p{Mn}\\p{Me}\\p{Cf}\\p{Lm}\\p{Sk}'.:\\u00B7\\u0387\\u055F\\u05F4\\u2018\\u2019\\u2024\\u2027" \
                     "\\uFE13\\uFE52\\uFE55\\uFF07\\uFF0E\\uFF1A"
    FINAL_SIGMA = /([#{CASED}][#{CASE_IGNORABLE}]*)Σ(?![#{CASE_IGNORABLE}]*[#{CASED}])/.freeze

    module_function

    def normalize_email(raw)
      text = utf8(raw)
      return nil unless text

      value = text.gsub(TRIM_FORMAT, "").gsub(FINAL_SIGMA, "\\1ς").downcase
      return nil if utf16_length(value) > MAX_EMAIL_LENGTH

      match = EMAIL_FORMAT.match(value)
      return nil unless match && utf16_length(match[1]) <= 64

      utf16_length(match[2]).between?(2, 24) ? value : nil
    end

    # Google biçimi; yerel kısım boş kalırsa nil, öteki alan adlarında değer aynen döner.
    def google_email(email)
      local, _, domain = email.rpartition("@")
      return email unless %w[gmail.com googlemail.com].include?(domain)

      local = local.split("+", 2).first.to_s.delete(".")
      local.empty? ? nil : "#{local}@#{domain}"
    end

    def normalize_phone(raw)
      text = utf8(raw)
      return nil unless text

      stripped = text.gsub(PHONE_NOISE, "")
      PHONE_FORMAT.match?(stripped) ? stripped : nil
    end

    # Normalize eder ve özetler; geçerli değer yoksa nil. Dönüşte düz değer yoktur, fırlatmaz.
    # input: { email: "...", phone: "+90..." } (anahtarlar Symbol ya da metin).
    def digest(input)
      return nil unless input.is_a?(Hash)

      out = {}
      email = normalize_email(input[:email] || input["email"])
      if email
        out["em"] = Digest::SHA256.hexdigest(email)
        google = google_email(email)
        out["em_google"] = Digest::SHA256.hexdigest(google) if google && google != email
      end
      phone = normalize_phone(input[:phone] || input["phone"])
      if phone
        out["ph"] = Digest::SHA256.hexdigest(phone)
        out["ph_digits"] = Digest::SHA256.hexdigest(phone[1..-1])
      end
      out.empty? ? nil : out
    end

    def utf8(raw)
      return nil unless raw.is_a?(String)

      text = raw.encode(Encoding::UTF_8)
      text.valid_encoding? ? text : nil
    rescue EncodingError
      nil
    end
    private_class_method :utf8

    # JavaScript length: sınırlar bütün SDK'larda UTF-16 birimiyle sayılır.
    def utf16_length(value)
      value.each_char.sum { |char| char.ord > 0xFFFF ? 2 : 1 }
    end
    private_class_method :utf16_length
  end
end
