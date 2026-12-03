using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;

namespace Feralin.Maui;

/// <summary>
/// Push çağrıları (kaldırma ölçümü ve push açılışı); Android ve Swift çekirdekleriyle aynı sözleşme. Belirteci uygulama verir: bu paket
/// Firebase ya da APNs kitaplığına bağlanmaz.
/// </summary>
public static partial class FeralinPushExtensions
{
    /// <summary>Push belirteci olayının adı.</summary>
    public const string PushTokenEventName = "fr_push_token";

    /// <summary>Push açılışı olayının adı.</summary>
    public const string PushOpenEventName = "fr_push_open";

    /// <summary>Sunucunun kaldırma ölçümü için gönderdiği içeriksiz bildirimin tek alanı.</summary>
    public const string UninstallCheckKey = "fr_uninstall_check";

    private const int MaxOpenValueLength = 128;
    private static readonly string[] OpenKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fr_push_id"];

    // İstemci başına son gönderilen belirteç; istemci toplanınca kayıt da gider.
    private static readonly ConditionalWeakTable<FeralinClient, LastToken> Sent = new();

    /// <summary>
    /// Push belirtecini bildirir (<c>fr_push_token</c>). Android'de FCM kayıt belirteci, iOS'ta APNs cihaz belirtecinin onaltılı yazımı
    /// (20-4096 karakter; harf, rakam ve <c>: _ - . =</c>). Sunucu belirteci kurulum kimliğiyle (<c>TrackOptions.AnonymousId</c>) eşler ve
    /// olay deposuna yazmaz. Aynı belirteç aynı istemcide ikinci kez gönderilmez. Belirteç geçersizse, yinelenmişse ya da izin yoksa <c>null</c>.
    /// </summary>
    public static TrackedEvent? SetPushToken(this FeralinClient client, string token, TrackOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(client);
        var value = token?.Trim() ?? "";
        if (value.Length is < 20 or > 4096 || !TokenPattern().IsMatch(value))
        {
            return null;
        }
        var last = Sent.GetValue(client, static _ => new LastToken());
        lock (last)
        {
            if (last.Value == value)
            {
                return null;
            }
            var tracked = client.Track(PushTokenEventName, new Dictionary<string, object?> { ["push_token"] = value }, options);
            // İzin yokken olay üretilmez; belirteç gönderilmiş sayılmaz.
            if (tracked is not null)
            {
                last.Value = value;
            }
            return tracked;
        }
    }

    /// <summary>
    /// Push bildirimine dokunarak açılışı bildirir (<c>fr_push_open</c>). Bildirim verisinden yalnız <c>utm_*</c> ve <c>fr_push_id</c>
    /// (<c>push_id</c> olarak) taşınır; kampanya bilgisi yoksa <c>utm_medium=push</c> yazılır. Kaldırma ölçümü bildirimi açılış sayılmaz.
    /// </summary>
    public static TrackedEvent? TrackPushOpen(this FeralinClient client, IEnumerable<KeyValuePair<string, string?>> data, TrackOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(client);
        var values = new Dictionary<string, string?>();
        foreach (var (key, value) in data ?? [])
        {
            values[key] = value;
        }
        if (IsUninstallCheck(values))
        {
            return null;
        }
        var properties = new Dictionary<string, object?>();
        foreach (var key in OpenKeys)
        {
            var value = values.GetValueOrDefault(key)?.Trim();
            if (string.IsNullOrEmpty(value) || value.Length > MaxOpenValueLength || value.Any(char.IsControl))
            {
                continue;
            }
            properties[key == "fr_push_id" ? "push_id" : key] = value;
        }
        // Kampanya bilgisi olmayan bildirim de açılış olarak sayılır; ortam "push" olur.
        properties.TryAdd("utm_medium", "push");
        return client.Track(PushOpenEventName, properties, options);
    }

    /// <summary>Gelen bildirim Feralin'in kaldırma ölçümü bildirimi mi? <c>true</c> ise uygulama iletiyi yok saymalıdır (içeriksizdir).</summary>
    public static bool IsUninstallCheck(IEnumerable<KeyValuePair<string, string?>> data) =>
        data is not null && data.Any(pair => pair.Key == UninstallCheckKey && pair.Value == "1");

    [GeneratedRegex(@"^[A-Za-z0-9:_\-.=]+\z", RegexOptions.CultureInvariant)]
    private static partial Regex TokenPattern();

    private sealed class LastToken
    {
        public string? Value { get; set; }
    }
}
