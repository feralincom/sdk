using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

namespace Feralin.Unity
{
    /// <summary>Olaylardaki <c>properties.attribution_source</c> değerleri (Android SDK ile aynı).</summary>
    public static class AttributionSource
    {
        /// <summary>Google Play Install Referrer.</summary>
        public const string PlayInstallReferrer = "play_install_referrer";
        /// <summary>Huawei AppGallery kurulum yönlendiricisi.</summary>
        public const string HuaweiInstallReferrer = "huawei_install_referrer";
        /// <summary>Uygulama bağlantısı (Android App Link, iOS Universal Link).</summary>
        public const string AppLink = "app_link";
        /// <summary>Kanıt yok ya da reklam izni yok.</summary>
        public const string None = "none";
    }

    /// <summary>
    /// Referrer veya URL'den alınmasına izin verilen tek veri: <c>fr_click</c>, standart <c>utm_*</c> ve yalnız Play Install Referrer'dan
    /// Google Ads tıklama kimlikleri (<c>gclid</c>, <c>gbraid</c>, <c>wbraid</c>). Bilinmeyen parametre okunmaz ve hiçbir yerde saklanmaz.
    /// Kurallar Android SDK'daki <c>AttributionParams</c> ile aynıdır.
    /// </summary>
    public sealed class AttributionParams
    {
        // Statik alanlar yazılış sırasıyla kurulur: Empty'den önce gelmeli.
        private static readonly IReadOnlyDictionary<string, string> NoGoogleClickIds = new Dictionary<string, string>(StringComparer.Ordinal);

        /// <summary>Boş küme.</summary>
        public static readonly AttributionParams Empty = new AttributionParams(null, new Dictionary<string, string>(), null);

        private const string FrClickKey = "fr_click";
        private const string FrDeepLinkKey = "fr_dl";
        private const int MaxDeepLinkLength = 200;
        private const int MaxValueLength = 256;

        // Link-router ve saas-api ile aynı kural: şema ve host taşıyamaz, yalnız uygulama içi yol.
        private static readonly Regex DeepLinkPattern = new Regex("^/[A-Za-z0-9._~!$'()*+,;=:@%/?&-]*$", RegexOptions.CultureInvariant);

        // Kodlanmış nokta, bölü, ters bölü, kontrol karakteri ya da bozuk kaçış: %2e%2e birleştirmede üst dizine çıkar.
        private static readonly Regex DeepLinkUnsafeEscape = new Regex("%(?:2e|2f|5c|0[0-9a-f]|1[0-9a-f]|7f|[^0-9a-f]|[0-9a-f](?:[^0-9a-f]|$)|$)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex FrClickPattern = new Regex("^[A-Za-z0-9._~-]{1,256}$", RegexOptions.CultureInvariant);
        private static readonly HashSet<string> UtmKeys = new HashSet<string>(StringComparer.Ordinal) { "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content" };

        /// <summary>Google Ads tıklama kimlikleri; ad ve desen toplayıcıdaki reklam ağı eşleştirme kimlikleriyle aynıdır.</summary>
        internal static readonly string[] GoogleClickIdKeys = { "gclid", "gbraid", "wbraid" };

        /// <summary>
        /// Reklam ölçümü izni kalktığında bekleyen olayı kanıtsız hale getirir (Android <c>EventJson.withoutAttribution</c>, Flutter
        /// <c>withoutAttribution</c> ile aynı kural). İlk açılış ve bağlantı açılışı sayılmaya devam eder: <c>fr_click</c>, UTM, Google tıklama
        /// kimlikleri ve <c>first_open_at</c> silinir, <c>attribution_source</c> <c>none</c> olur, izin bloğu güncel karara çekilir. Yalnız kanıt
        /// taşıyan follow-up olayının başka içeriği yoktur: <c>null</c> döner ve atılır. Çözülemeyen gövde kanıt taşıyabileceği için de <c>null</c>.
        /// Öteki olaylardan yalnız <c>fr_click</c> düşer.
        /// </summary>
        internal static string WithoutAttribution(string payload, IReadOnlyDictionary<string, object> consent)
        {
            Dictionary<string, object> root;
            try
            {
                root = MiniJson.Parse(payload) as Dictionary<string, object>;
            }
            catch (FormatException)
            {
                return null;
            }
            if (root == null)
            {
                return null;
            }
            var properties = root.TryGetValue("properties", out var raw) ? raw as Dictionary<string, object> : null;
            if (properties != null && properties.TryGetValue("consent_followup", out var followup) && followup is bool isFollowup && isFollowup)
            {
                return null;
            }
            var name = root.TryGetValue("event_name", out var rawName) ? rawName as string : null;
            var attributionEvent = name == FeralinClient.FirstOpenEventName || name == FeralinClient.DeepLinkEventName;
            if (!attributionEvent && (properties == null || (!properties.ContainsKey(FrClickKey) && !properties.ContainsKey(UserDataHash.PropertyName) && !properties.ContainsKey(FeralinClient.AdvertisingIdProperty))))
            {
                return payload;
            }
            if (properties != null)
            {
                properties.Remove(FrClickKey);
                properties.Remove(UserDataHash.PropertyName);
                properties.Remove(FeralinClient.AdvertisingIdProperty);
                if (attributionEvent)
                {
                    foreach (var key in UtmKeys)
                    {
                        properties.Remove(key);
                    }
                    foreach (var key in GoogleClickIdKeys)
                    {
                        properties.Remove(key);
                    }
                    properties.Remove("first_open_at");
                    if (properties.ContainsKey("attribution_source"))
                    {
                        properties["attribution_source"] = AttributionSource.None;
                    }
                }
                if (properties.Count == 0)
                {
                    root.Remove("properties");
                }
            }
            if (attributionEvent)
            {
                var block = new Dictionary<string, object>(StringComparer.Ordinal);
                foreach (var entry in consent)
                {
                    block[entry.Key] = entry.Value;
                }
                root["consent"] = block;
            }
            return MiniJson.Write(root);
        }
        private static readonly Regex GoogleClickIdPattern = new Regex("^[A-Za-z0-9._~-]{4,512}$", RegexOptions.CultureInvariant);

        internal AttributionParams(string frClick, IReadOnlyDictionary<string, string> utm, string deepLinkPath, string source = AttributionSource.PlayInstallReferrer, IReadOnlyDictionary<string, string> googleClickIds = null)
        {
            FrClick = frClick;
            Utm = utm;
            DeepLinkPath = deepLinkPath;
            Source = source;
            GoogleClickIds = googleClickIds ?? NoGoogleClickIds;
        }

        /// <summary>Feralin link tıklama kimliği.</summary>
        public string FrClick { get; }
        /// <summary>İzin listesindeki <c>utm_*</c> değerleri.</summary>
        public IReadOnlyDictionary<string, string> Utm { get; }
        /// <summary>Ertelenmiş derin bağlantı yolu (yalnız <c>fr_click</c> ile birlikte).</summary>
        public string DeepLinkPath { get; }
        /// <summary>Yönlendiricinin okunduğu mağaza; olayın <c>attribution_source</c> değeri olur.</summary>
        public string Source { get; }
        /// <summary>Google Ads uygulama kampanyasının Play referrer'ına koyduğu tıklama kimlikleri; yalnız Play bağlamında dolar. Loglanmaz.</summary>
        public IReadOnlyDictionary<string, string> GoogleClickIds { get; }

        /// <summary>Aynı kanıt, başka kaynak adıyla (ör. AppGallery'den okunan yönlendirici).</summary>
        internal AttributionParams WithSource(string source) => new AttributionParams(FrClick, Utm, DeepLinkPath, source, GoogleClickIds);

        /// <summary>Kanıt yok.</summary>
        public bool IsEmpty => FrClick == null && Utm.Count == 0 && GoogleClickIds.Count == 0;

        /// <summary>Play'in tıklama yokken döndürdüğü varsayılan (<c>organic</c> / <c>(not set)</c>) kanıt sayılmaz; Google tıklama kimliği kanıttır.</summary>
        public bool IsPlayOrganicDefault =>
            FrClick == null && GoogleClickIds.Count == 0
                && ((Utm.TryGetValue("utm_medium", out var medium) && string.Equals(medium, "organic", StringComparison.OrdinalIgnoreCase))
                    || (Utm.TryGetValue("utm_source", out var source) && source == "(not set)"));

        /// <summary>Kanıtı olay özelliklerine yazar.</summary>
        public void WriteTo(IDictionary<string, object> target)
        {
            if (FrClick != null)
            {
                target[FrClickKey] = FrClick;
            }
            foreach (var pair in Utm)
            {
                target[pair.Key] = pair.Value;
            }
            foreach (var pair in GoogleClickIds)
            {
                target[pair.Key] = pair.Value;
            }
        }

        /// <summary><c>a=b&amp;c=d</c> dizgisini izin listesiyle ayrıştırır; bozuk kodlanmış parça yok sayılır, aynı anahtarın ilk değeri geçerlidir.</summary>
        public static AttributionParams ParseQuery(string raw) => ParseQuery(raw, false);

        /// <summary>
        /// <paramref name="googleClickIds"/> yalnız Play Install Referrer için açılır: Google Ads kimliği yalnız Play'in referrer'ında anlamlıdır;
        /// AppGallery referrer'ında ve derin bağlantı adresinde okunmaz.
        /// </summary>
        internal static AttributionParams ParseQuery(string raw, bool googleClickIds)
        {
            if (string.IsNullOrWhiteSpace(raw))
            {
                return Empty;
            }
            // Bazı kampanya araçları referrer'ın tamamını bir kez daha kodlar.
            var text = raw.IndexOf('=') < 0 && raw.IndexOf("%3D", StringComparison.OrdinalIgnoreCase) >= 0 ? Decode(raw) ?? raw : raw;
            string frClick = null;
            string deepLink = null;
            var utm = new Dictionary<string, string>(StringComparer.Ordinal);
            var google = new Dictionary<string, string>(StringComparer.Ordinal);
            var seenGoogle = new HashSet<string>(StringComparer.Ordinal);
            foreach (var pair in text.Split('&'))
            {
                var eq = pair.IndexOf('=');
                if (eq <= 0)
                {
                    continue;
                }
                var key = Decode(pair.Substring(0, eq));
                if (key == null)
                {
                    continue;
                }
                var isGoogle = googleClickIds && Array.IndexOf(GoogleClickIdKeys, key) >= 0;
                if (key != FrClickKey && key != FrDeepLinkKey && !UtmKeys.Contains(key) && !isGoogle)
                {
                    continue;
                }
                var value = Decode(pair.Substring(eq + 1))?.Trim();
                if (isGoogle)
                {
                    // Web SDK ile aynı: aynı anahtarın ilk değeri geçerlidir; boş ya da desene uymayan ilk değer düşer.
                    if (seenGoogle.Add(key) && value != null && GoogleClickIdPattern.IsMatch(value))
                    {
                        google[key] = value;
                    }
                    continue;
                }
                if (string.IsNullOrEmpty(value))
                {
                    continue;
                }
                if (key == FrClickKey)
                {
                    if (frClick == null && FrClickPattern.IsMatch(value))
                    {
                        frClick = value;
                    }
                }
                else if (key == FrDeepLinkKey)
                {
                    if (deepLink == null && IsValidDeepLinkPath(value))
                    {
                        deepLink = value;
                    }
                }
                else if (!utm.ContainsKey(key))
                {
                    utm[key] = value.Length > MaxValueLength ? value.Substring(0, MaxValueLength) : value;
                }
            }
            // Yol tıklama kimliğiyle birlikte gelir; kimliksiz değer Feralin linkinden gelmemiştir.
            return new AttributionParams(frClick, utm, frClick != null ? deepLink : null, AttributionSource.PlayInstallReferrer, google);
        }

        internal static bool IsValidDeepLinkPath(string path)
        {
            if (path.Length > MaxDeepLinkLength || !DeepLinkPattern.IsMatch(path) || path.StartsWith("//", StringComparison.Ordinal) || DeepLinkUnsafeEscape.IsMatch(path))
            {
                return false;
            }
            var question = path.IndexOf('?');
            var pathOnly = question >= 0 ? path.Substring(0, question) : path;
            return Array.IndexOf(pathOnly.Split('/'), "..") < 0;
        }

        // Katı çözümleme: '+' boşluktur, bozuk %XX ya da geçersiz UTF-8 null döndürür (parça yok sayılır).
        internal static string Decode(string text)
        {
            var bytes = new List<byte>(text.Length);
            for (var i = 0; i < text.Length; i++)
            {
                var c = text[i];
                if (c == '+')
                {
                    bytes.Add((byte)' ');
                }
                else if (c == '%')
                {
                    if (i + 2 >= text.Length)
                    {
                        return null;
                    }
                    var hi = HexValue(text[i + 1]);
                    var lo = HexValue(text[i + 2]);
                    if (hi < 0 || lo < 0)
                    {
                        return null;
                    }
                    bytes.Add((byte)((hi << 4) | lo));
                    i += 2;
                }
                else if (c < 0x80)
                {
                    bytes.Add((byte)c);
                }
                else
                {
                    bytes.AddRange(Encoding.UTF8.GetBytes(c.ToString()));
                }
            }
            try
            {
                return new UTF8Encoding(false, true).GetString(bytes.ToArray());
            }
            catch (ArgumentException)
            {
                return null;
            }
        }

        private static int HexValue(char c)
        {
            if (c >= '0' && c <= '9')
            {
                return c - '0';
            }
            if (c >= 'a' && c <= 'f')
            {
                return c - 'a' + 10;
            }
            if (c >= 'A' && c <= 'F')
            {
                return c - 'A' + 10;
            }
            return -1;
        }
    }

    /// <summary>Temizlenmiş derin bağlantı: yalnız şema, host ve yol ile izin listesindeki parametreler kalır.</summary>
    public sealed class DeepLink
    {
        private const int MaxUrlLength = 2048;

        private DeepLink(string cleanUrl, AttributionParams parameters)
        {
            CleanUrl = cleanUrl;
            Params = parameters;
        }

        /// <summary>Sorgu ve parça olmadan URL.</summary>
        public string CleanUrl { get; }
        /// <summary>İzin listesinden geçmiş parametreler.</summary>
        public AttributionParams Params { get; }

        /// <summary>Yalnız http(s) kabul edilir; App Link ve Universal Link tanımı gereği özel şemalar kanıt sayılmaz.</summary>
        public static DeepLink Parse(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw) || !Uri.TryCreate(raw.Trim(), UriKind.Absolute, out var uri))
            {
                return null;
            }
            if ((uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp) || string.IsNullOrEmpty(uri.Host))
            {
                return null;
            }
            var port = uri.IsDefaultPort ? "" : ":" + uri.Port.ToString(System.Globalization.CultureInfo.InvariantCulture);
            var clean = uri.Scheme + "://" + uri.Host + port + uri.AbsolutePath;
            if (clean.Length > MaxUrlLength)
            {
                return null;
            }
            var query = uri.Query.Length > 1 ? uri.Query.Substring(1) : "";
            return new DeepLink(clean, AttributionParams.ParseQuery(query));
        }
    }

    /// <summary>Google Play Install Referrer okuyucusu. Ham dizgi yalnız çekirdeğe verilir, izin listesinden geçer ve saklanmaz.</summary>
    public interface IInstallReferrerSource
    {
        /// <summary>Geri çağrı bir kez çağrılır; referrer yoksa ya da servis erişilemezse <c>null</c> ile. Herhangi bir iş parçacığından olabilir.</summary>
        void Read(Action<string> onResult);
    }

    /// <summary>
    /// Meta Install Referrer okuyucusu: Facebook/Instagram uygulamasının şifreli kampanya zarfını (<c>{"r","ct","ts","p"}</c>) döndürür,
    /// yoksa <c>null</c>. İçerik çekirdekte açılmaz; sunucu projenin anahtarıyla çözer.
    /// </summary>
    public interface IMetaReferrerSource
    {
        string Read(string appId);
    }

    /// <summary>AdServices token'ı okuma sonucu.</summary>
    public sealed class AdServicesTokenResult
    {
        private AdServicesTokenResult(string status, string token)
        {
            Status = status;
            Token = token;
        }

        /// <summary><c>token</c>, <c>unsupported</c> ya da <c>failed</c>.</summary>
        public string Status { get; }
        /// <summary>Token; yalnız <c>token</c> durumunda dolu. Loglanmaz.</summary>
        public string Token { get; }

        /// <summary>Token alındı.</summary>
        public static AdServicesTokenResult FromToken(string token) => new AdServicesTokenResult("token", token);

        /// <summary>Platform ya da sürüm desteklemiyor (iOS dışı, iOS 14.3 öncesi).</summary>
        public static AdServicesTokenResult Unsupported() => new AdServicesTokenResult("unsupported", null);

        /// <summary>Token alınamadı.</summary>
        public static AdServicesTokenResult Failed() => new AdServicesTokenResult("failed", null);
    }

    /// <summary>iOS <c>AAAttribution.attributionToken()</c> kaynağı; Unity'de yerel iOS eklentisi sağlar.</summary>
    public interface IAdServicesTokenSource
    {
        /// <summary>Token'ı okur; sonuç herhangi bir iş parçacığında bildirilebilir.</summary>
        void GetToken(Action<AdServicesTokenResult> onResult);
    }

    /// <summary>iOS App Tracking Transparency durumu.</summary>
    public enum TrackingStatus
    {
        /// <summary>Henüz sorulmadı.</summary>
        NotDetermined = 0,
        /// <summary>Kısıtlı.</summary>
        Restricted = 1,
        /// <summary>Reddedildi.</summary>
        Denied = 2,
        /// <summary>İzin verildi.</summary>
        Authorized = 3,
        /// <summary>Platformda ATT yok.</summary>
        Unavailable = 4,
    }

    /// <summary><see cref="InstallBinding.Status"/> değerleri (Swift, Flutter ve React Native ile aynı adlar).</summary>
    public static class InstallBindingStatus
    {
        /// <summary>Token sunucuya iletildi (kabul).</summary>
        public const string Received = "received";
        /// <summary>Analitik ve reklam izni birlikte yok (ya da ATT reddetti).</summary>
        public const string SkippedNoConsent = "skipped_no_consent";
        /// <summary><see cref="FeralinOptions.AttributionApiUrl"/> veya <see cref="FeralinOptions.ProjectId"/> verilmemiş.</summary>
        public const string NotConfigured = "not_configured";
        /// <summary>Platform AdServices'i desteklemiyor.</summary>
        public const string Unsupported = "unsupported";
        /// <summary>Token alınamadı.</summary>
        public const string TokenUnavailable = "token_unavailable";
        /// <summary>Sunucu kalıcı olarak reddetti.</summary>
        public const string Rejected = "rejected";
        /// <summary>Geçici hata (ağ, 429, 5xx); sonra yeniden denenebilir.</summary>
        public const string TemporaryFailure = "temporary_failure";
    }

    /// <summary>
    /// <see cref="FeralinClient.BindInstall"/> sonucu (ADR-0007). <see cref="InstallId"/> müşterinin kendi sunucusuna iletilir; sunucu gizli
    /// API anahtarıyla <c>POST /v1/projects/{id}/attribution/account-links</c> (<c>surface=app</c>, <c>subject_id=installId</c>) çağırır.
    /// SDK hesap kimliği yazmaz: proje anahtarı uygulamadan okunabildiğinden hesap bağı yalnız müşteri sunucusundan kurulur.
    /// Apple tarafında kesin tekil atıf iddia edilmez: sunucu bugün Apple'a sormaz, token yalnız saklanır.
    /// </summary>
    public sealed class InstallBinding
    {
        internal InstallBinding(string status, string installId)
        {
            Status = status;
            InstallId = installId;
        }

        /// <summary><see cref="InstallBindingStatus"/> değerlerinden biri.</summary>
        public string Status { get; }
        /// <summary>Rastgele kurulum kimliği (cihaz kimliği değildir); reklam izni yoksa <c>null</c>.</summary>
        public string InstallId { get; }
    }
}
