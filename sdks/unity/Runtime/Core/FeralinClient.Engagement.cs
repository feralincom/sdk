using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading;

namespace Feralin.Unity
{
    /// <summary>Tıklama izleme adresinin bir adımı: durum kodu ve (varsa) <c>Location</c> başlığı.</summary>
    public sealed class TrackedLinkHop
    {
        /// <summary>Adım sonucu.</summary>
        public TrackedLinkHop(int status, string location)
        {
            Status = status;
            Location = location;
        }

        /// <summary>HTTP durum kodu; ağ hatasında 0.</summary>
        public int Status { get; }
        /// <summary><c>Location</c> başlığı; yoksa <c>null</c>.</summary>
        public string Location { get; }
    }

    /// <summary>
    /// Tek adımı açar: adrese yönlendirme izlemeden <c>GET</c> yapar ve sonucu bir kez bildirir. Gövde okunmaz. Hata fırlatabilir ya da
    /// durum 0 bildirebilir; ikisi de çözümlemeyi o adreste durdurur.
    /// </summary>
    public delegate void TrackedLinkOpener(string url, Action<TrackedLinkHop> onComplete);

    /// <summary>
    /// E-posta servis sağlayıcısının (ESP: SendGrid, Iterable, Braze, Klaviyo, SFMC…) tıklama izleme adresini çözer; Android ve Swift
    /// SDK'larla aynı kurallar. ESP, e-postadaki Feralin kısa linkini kendi tıklama alanına sarar; oyun bu sarılı adresle açılır ve hedefi
    /// bilemez. Çözücü yönlendirmeleri izlemeden tek tek okur (en çok <see cref="MaxHops"/> adım): her adımda yalnız durum koduna ve
    /// <c>Location</c> başlığına bakılır. Yalnız https adresler izlenir. Çözülemezse o anki adres döner. Çekirdek ağ bilmez: adımı
    /// <see cref="TrackedLinkOpener"/> açar (oyunda <c>FeralinBehaviour.ResolveTrackedLink</c>, testte sahte adım).
    /// ESP tıklamayı bu istekle kaydeder: açılış ESP raporunda da tıklama olarak görünür.
    /// </summary>
    public sealed class TrackedLinkResolver
    {
        /// <summary>İzlenecek en çok yönlendirme adımı.</summary>
        public const int MaxHops = 4;
        /// <summary>Adım isteğinin <c>User-Agent</c> değeri.</summary>
        public const string UserAgent = "feralin-unity-link-resolver";
        /// <summary>Adım başına zaman aşımı.</summary>
        public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

        private readonly TrackedLinkOpener _open;

        /// <summary>Çözücüyü verilen adım açıcıyla kurar.</summary>
        public TrackedLinkResolver(TrackedLinkOpener open)
        {
            _open = open ?? throw new ArgumentNullException(nameof(open));
        }

        /// <summary>
        /// Adresi çözer ve sonucu <paramref name="onResult"/> ile bir kez verir (açıcının iş parçacığında; açıcı eşzamanlıysa çağrı
        /// dönmeden). Çözücü hata fırlatmaz; adım hatasında o anki adres verilir.
        /// </summary>
        public void Resolve(string url, Action<string> onResult)
        {
            if (onResult == null)
            {
                return;
            }
            Step(url, 0, onResult);
        }

        private void Step(string current, int hops, Action<string> onResult)
        {
            if (hops >= MaxHops || current == null || !current.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                onResult(current);
                return;
            }
            var done = 0;
            Action<TrackedLinkHop> onHop = hop =>
            {
                // Açıcı geri çağrıyı iki kez tetiklese de adım bir kez işlenir.
                if (Interlocked.Exchange(ref done, 1) != 0)
                {
                    return;
                }
                var next = Next(current, hop);
                if (next == null)
                {
                    onResult(current);
                }
                else
                {
                    Step(next, hops + 1, onResult);
                }
            };
            try
            {
                _open(current, onHop);
            }
            catch (Exception) when (Volatile.Read(ref done) == 0)
            {
                // Açıcının kendi hatası (geçersiz adres, ağ): çözümleme bu adreste biter. Sonuç verildikten sonraki hata çağıranındır.
                onHop(null);
            }
        }

        /// <summary>Adım sonucundan sonraki adres; yönlendirme değilse, <c>Location</c> boşsa ya da çözülemezse <c>null</c>.</summary>
        internal static string Next(string current, TrackedLinkHop hop)
        {
            if (hop == null || hop.Status < 300 || hop.Status > 399 || string.IsNullOrWhiteSpace(hop.Location))
            {
                return null;
            }
            if (!Uri.TryCreate(current, UriKind.Absolute, out var origin))
            {
                return null;
            }
            var location = hop.Location.Trim();
            string candidate;
            if (location.StartsWith("//", StringComparison.Ordinal))
            {
                candidate = origin.Scheme + ":" + location;
            }
            else if (location.StartsWith("/", StringComparison.Ordinal))
            {
                // Kök yol elle birleştirilir: Unix'te System.Uri "/yol" değerini dosya yolu sayabilir.
                candidate = origin.GetLeftPart(UriPartial.Authority) + location;
            }
            else
            {
                return Uri.TryCreate(origin, location, out var combined) ? combined.AbsoluteUri : null;
            }
            return Uri.TryCreate(candidate, UriKind.Absolute, out var absolute) ? absolute.AbsoluteUri : null;
        }
    }

    /// <summary>
    /// Push bildirimi açılışı: bildirim verisindeki kampanya alanları <c>fr_push_open</c> olayına taşınır. Yalnız kapalı listedeki
    /// anahtarlar okunur; bildirimin başlığı, gövdesi ve öteki verisi gitmez. Kaldırma ölçümü bildirimi açılış sayılmaz.
    /// </summary>
    internal static class PushOpen
    {
        public const string EventName = "fr_push_open";
        public const string UninstallCheckKey = "fr_uninstall_check";
        private const int MaxValueLength = 128;
        private static readonly string[] Keys = { "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fr_push_id" };

        public static bool IsUninstallCheck(IDictionary<string, string> data) =>
            data != null && data.TryGetValue(UninstallCheckKey, out var value) && value == "1";

        /// <summary>Olay özellikleri; veri yoksa ya da kaldırma ölçümü bildirimiyse <c>null</c>.</summary>
        public static Dictionary<string, object> Properties(IDictionary<string, string> data)
        {
            if (data == null || IsUninstallCheck(data))
            {
                return null;
            }
            var props = new Dictionary<string, object>(StringComparer.Ordinal);
            foreach (var key in Keys)
            {
                if (!data.TryGetValue(key, out var raw) || raw == null)
                {
                    continue;
                }
                var value = raw.Trim();
                if (value.Length >= 1 && value.Length <= MaxValueLength && !HasControl(value))
                {
                    props[key == "fr_push_id" ? "push_id" : key] = value;
                }
            }
            // Kampanya bilgisi olmayan bildirim de açılış olarak sayılır; ortam "push" olur.
            if (!props.ContainsKey("utm_medium"))
            {
                props["utm_medium"] = "push";
            }
            return props;
        }

        private static bool HasControl(string value)
        {
            foreach (var c in value)
            {
                if (char.IsControl(c))
                {
                    return true;
                }
            }
            return false;
        }
    }

    // Push belirteci (kaldırma ölçümü), push açılışı ve ESP tıklama adresi çözümlemesi: Android ve Swift SDK'larla aynı sözleşme.
    public sealed partial class FeralinClient
    {
        /// <summary>Push belirteci olayı adı (<c>fr_push_token</c>).</summary>
        public const string PushTokenEventName = "fr_push_token";
        /// <summary>Push açılışı olayı adı (<c>fr_push_open</c>).</summary>
        public const string PushOpenEventName = PushOpen.EventName;

        private const string PushTokenProperty = "push_token";
        private const int MinPushTokenLength = 20;
        private const int MaxPushTokenLength = 4096;
        // FCM kayıt belirteci ve onaltılı APNs belirteci aynı karakter kümesine sığar.
        private static readonly Regex PushTokenPattern = new Regex("^[A-Za-z0-9:_\\-.=]+\\z", RegexOptions.CultureInvariant);

        private string _lastPushToken;

        /// <summary>
        /// Push belirtecini bildirir (kaldırma ölçümü): <c>fr_push_token</c> olayı, <c>push_token</c> özelliği. Android'de FCM kayıt belirteci,
        /// iOS'ta APNs cihaz belirtecinin onaltılı dizgisi verilir. Belirteç kırpılır; 20-4096 karakter ve <c>[A-Za-z0-9:_.=-]</c> dışındaysa
        /// olay üretilmez. Aynı belirteç bu süreçte ikinci kez gönderilmez; olay üretilemezse (izin yok) sonraki çağrı yeniden dener.
        /// Sunucu belirteci olay deposuna yazmaz; panelde kaldırma ölçümü açık değilse saklamaz. Olay ya da <c>null</c> döner.
        /// </summary>
        public TrackedEvent SetPushToken(string token)
        {
            var value = token?.Trim() ?? "";
            if (value.Length < MinPushTokenLength || value.Length > MaxPushTokenLength || !PushTokenPattern.IsMatch(value))
            {
                Warn("fr_push_token: geçersiz belirteç, olay üretilmedi");
                return null;
            }
            lock (_gate)
            {
                if (value == _lastPushToken)
                {
                    return null;
                }
            }
            var tracked = Track(PushTokenEventName, new Dictionary<string, object>(StringComparer.Ordinal) { [PushTokenProperty] = value });
            if (tracked != null)
            {
                lock (_gate)
                {
                    _lastPushToken = value;
                }
            }
            return tracked;
        }

        /// <summary>
        /// Gelen bildirim Feralin'in kaldırma ölçümü bildirimi mi (<c>fr_uninstall_check == "1"</c>)? <c>true</c> ise oyun bildirimi yok
        /// saymalıdır: içeriksiz, sessiz bildirimdir.
        /// </summary>
        public static bool IsUninstallCheck(IDictionary<string, string> data) => PushOpen.IsUninstallCheck(data);

        /// <summary>
        /// Push bildirimine dokunarak açılışı bildirir (<c>fr_push_open</c>). Bildirim verisinden yalnız <c>utm_source</c>, <c>utm_medium</c>,
        /// <c>utm_campaign</c>, <c>utm_term</c>, <c>utm_content</c> ve <c>fr_push_id</c> (<c>push_id</c> olarak) taşınır; değer kırpıldıktan
        /// sonra 1-128 karakter olmalı ve denetim karakteri içermemelidir. <c>utm_medium</c> yoksa <c>push</c> yazılır. Kaldırma ölçümü
        /// bildirimi ve <c>null</c> veri için olay üretilmez. Bildirimdeki Feralin linki ayrıca <see cref="HandleDeepLink"/> ile işlenir.
        /// </summary>
        public TrackedEvent TrackPushOpen(IDictionary<string, string> data)
        {
            Dictionary<string, object> props;
            try
            {
                props = PushOpen.Properties(data);
            }
            catch (Exception ex)
            {
                // Çağıranın sözlük gerçekleştirmesi fırlatabilir; oyun düşmez.
                Warn("fr_push_open: veri okunamadı: " + ex.GetType().Name);
                return null;
            }
            return props == null ? null : Track(PushOpenEventName, props);
        }

        /// <summary>
        /// ESP tıklama izleme adresini verilen adım açıcıyla çözer (<see cref="TrackedLinkResolver"/>); dönen adres olağan bağlantı akışına
        /// (<see cref="HandleDeepLink"/> ya da <see cref="HandleShortLink"/>) verilir. İzin gerektirmez, olay üretmez, hata fırlatmaz.
        /// Oyunda <c>FeralinBehaviour.ResolveTrackedLink(url, onResult)</c> adımı <c>UnityWebRequest</c> ile açar.
        /// </summary>
        public static void ResolveTrackedLink(string url, TrackedLinkOpener open, Action<string> onResult)
        {
            if (onResult == null)
            {
                return;
            }
            if (open == null)
            {
                onResult(url);
                return;
            }
            new TrackedLinkResolver(open).Resolve(url, onResult);
        }
    }
}
