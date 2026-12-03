using System.Globalization;
using System.Net;
using System.Text.Json;
using Xunit;

namespace Feralin.Tests;

/// <summary>E-posta/telefon özeti (saas-api 0239): özet bu süreçte üretilir, düz değer olaya, kuyruğa ve günlüğe girmez; yalnız reklam izniyle.</summary>
public class UserDataTests
{
    private const string Emoji = "\U0001F600";

    private sealed class Capture : HttpMessageHandler
    {
        public List<string> Bodies { get; } = new();

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Bodies.Add(request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken));
            return new HttpResponseMessage(HttpStatusCode.Accepted) { Content = new StringContent("{\"batch_id\":\"b\",\"accepted\":1,\"rejected\":0}") };
        }
    }

    private static FeralinClient Client(Capture handler, bool? advertising = true, List<string>? log = null, int queueLimit = 1000, string? installCode = null) =>
        new(new FeralinOptions
        {
            ProjectKey = "pk_test_dotnet_unit_0001",
            CollectUrl = "http://collector.test",
            FlushInterval = TimeSpan.Zero,
            HttpHandler = handler,
            Consent = new Consent(true, advertising),
            QueueLimit = queueLimit,
            InstallCode = installCode,
            Log = (level, message) => log?.Add(message),
        });

    private static Dictionary<string, object?> Props(params (string Key, object? Value)[] pairs) => pairs.ToDictionary(p => p.Key, p => p.Value);

    private static TrackOptions With(string? email = null, string? phone = null) => new() { UserData = new UserData { Email = email, Phone = phone } };

    private static async Task<List<JsonElement>> Events(FeralinClient client, Capture handler)
    {
        await client.FlushAsync();
        return handler.Bodies.SelectMany(body => JsonDocument.Parse(body).RootElement.GetProperty("events").EnumerateArray().Select(e => e.Clone())).ToList();
    }

    private static string Json(JsonElement element, string property) => element.GetProperty("properties").GetProperty(property).GetRawText();

    private static string? FindVectors()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var path = Path.Combine(dir.FullName, "packages", "sdk-web", "test", "user-data-vectors.json");
            if (File.Exists(path))
            {
                return path;
            }
        }
        return null;
    }

    private static string? Text(JsonElement row, string name) =>
        row.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    [Fact]
    public void Ortak_vektorler()
    {
        var path = FindVectors();
        Assert.NotNull(path);
        var root = JsonDocument.Parse(File.ReadAllText(path!)).RootElement;
        Assert.NotEqual(0, root.GetProperty("emails").GetArrayLength());
        Assert.NotEqual(0, root.GetProperty("phones").GetArrayLength());
        foreach (var row in root.GetProperty("emails").EnumerateArray())
        {
            var input = Text(row, "input")!;
            var em = Text(row, "em");
            Dictionary<string, string>? expected = null;
            if (em is not null)
            {
                expected = new() { ["em"] = UserDataRules.Sha256(em) };
                if (Text(row, "em_google") is { } google)
                {
                    expected["em_google"] = UserDataRules.Sha256(google);
                }
            }
            Assert.Equal(em, UserDataRules.NormalizeEmail(input));
            Assert.Equal(expected, UserDataRules.Digest(new UserData { Email = input }));
        }
        foreach (var row in root.GetProperty("phones").EnumerateArray())
        {
            var input = Text(row, "input")!;
            var ph = Text(row, "ph");
            var expected = ph is null ? null : new Dictionary<string, string> { ["ph"] = UserDataRules.Sha256(ph), ["ph_digits"] = UserDataRules.Sha256(ph[1..]) };
            Assert.Equal(ph, UserDataRules.NormalizePhone(input));
            Assert.Equal(expected, UserDataRules.Digest(new UserData { Phone = input }));
        }
        foreach (var row in root.GetProperty("digests").EnumerateArray())
        {
            Assert.Equal(Text(row, "sha256"), UserDataRules.Sha256(Text(row, "text")!));
        }
    }

    // Node çıktısıyla karşılaştırılmış sınırlar: U+0085 boşluk değildir, sondaki Σ ς olur, uzunluk UTF-16 birimiyle sayılır.
    [Theory]
    [InlineData("\u0085a", "\u0085a")]
    [InlineData("ΟΔΟΣ", "οδος")]
    [InlineData("Σ", "σ")]
    [InlineData("ΑΣ.Β", "ασ.β")]
    [InlineData("ΑΣ.", "ας.")]
    [InlineData("ΑΣ1", "ας1")]
    [InlineData("ΑΣ­Β", "ασ­β")]
    [InlineData("Αʰ́Σ", "αʰ́ς")]
    [InlineData("İ", "i̇")]
    [InlineData("\U00010400", "\U00010428")]
    public void JavaScript_ile_ayni_kucuk_harf(string input, string expected)
    {
        Assert.Equal(expected + "@example.com", UserDataRules.NormalizeEmail(input + "@example.com"));
    }

    [Fact]
    public void Uzunluk_satir_sonu_ve_bozuk_metin()
    {
        var ok = string.Concat(Enumerable.Repeat(Emoji, 32)) + "@example.com";
        Assert.Equal(ok, UserDataRules.NormalizeEmail(ok));
        Assert.Null(UserDataRules.NormalizeEmail(Emoji + ok));
        Assert.Equal("a@σσ.ας", UserDataRules.NormalizeEmail("a@ΣΣ.ΑΣ"));
        Assert.Equal("a@example.com", UserDataRules.NormalizeEmail("a@example.com\n"));
        Assert.Null(UserDataRules.NormalizeEmail("a\uD83D@example.com"));
        Assert.Null(UserDataRules.NormalizeEmail("a\uDE00\uD83D@example.com"));
        Assert.Null(UserDataRules.Digest(null));
        Assert.Null(UserDataRules.Digest(new UserData()));
        Assert.Null(UserDataRules.Digest(new UserData { Email = "x", Phone = "0555 111 22 33" }));
    }

    // Türkçe yerel ayarda küçük harfe çevirme farklı özet üretmemeli.
    [Fact]
    public void Yerel_ayar_ozeti_degistirmez()
    {
        var before = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = new CultureInfo("tr-TR");
            Assert.Equal("info@example.com", UserDataRules.NormalizeEmail("INFO@EXAMPLE.COM"));
        }
        finally
        {
            CultureInfo.CurrentCulture = before;
        }
    }

    [Fact]
    public async Task Yalniz_ozet_gider_duz_deger_hicbir_yerde_yok()
    {
        var handler = new Capture();
        var log = new List<string>();
        await using var client = Client(handler, log: log, queueLimit: 2);
        var options = With("Ayse@Example.com", "+90 555 111 22 33");
        client.Track("sign_up", Props(("plan", "pro")), options);
        var tracked = client.Track("sign_up", Props(("plan", "pro")), options)!;
        client.TrackRevenue(new RevenueInput("t1", 4999, "TRY"), With("ayse@example.com"));
        var events = await Events(client, handler);
        var em = UserDataRules.Sha256("ayse@example.com");
        var expected = JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["em"] = em,
            ["ph"] = UserDataRules.Sha256("+905551112233"),
            ["ph_digits"] = UserDataRules.Sha256("905551112233"),
        });
        Assert.Equal(expected, Json(events[0], "fr_user_data"));
        Assert.Equal("{\"em\":\"" + em + "\"}", Json(events[1], "fr_user_data"));
        var dump = string.Concat(handler.Bodies) + string.Concat(log) + options + JsonSerializer.Serialize(options) + JsonSerializer.Serialize(tracked) + client.GetStatus();
        Assert.NotEmpty(log);
        Assert.DoesNotContain("ayse", dump, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("555 111", dump, StringComparison.Ordinal);
        Assert.DoesNotContain("5551112233\"", dump, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(false)]
    public async Task Reklam_izni_yoksa_ozet_yok(bool? advertising)
    {
        var handler = new Capture();
        await using var client = Client(handler, advertising);
        client.Track("sign_up", Props(("plan", "pro"), ("fr_user_data", Props(("em", "duz@example.com")))), With("veli@example.com"));
        client.Track("login", Props(("fr_user_data", "duz@example.com")), With("veli@example.com"));
        var events = await Events(client, handler);
        Assert.Equal("{\"plan\":\"pro\"}", events[0].GetProperty("properties").GetRawText());
        Assert.False(events[1].TryGetProperty("properties", out _));
        Assert.DoesNotContain("example.com", string.Concat(handler.Bodies), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Cagiranin_degeri_sistem_olayi_ve_yuz_ozellik_siniri()
    {
        var handler = new Capture();
        await using var client = Client(handler);
        client.SetGlobalProperties(Props(("fr_user_data", "duz-deger")));
        client.Track("sign_up", Props(("fr_user_data", Props(("em", "duz@example.com")))));
        client.Track("fr_flag_exposure", Props(("flag_key", "x")), With("x@example.com"));
        client.ClearGlobalProperties();
        client.Track("full", Enumerable.Range(0, 100).Select(i => new KeyValuePair<string, object?>($"k{i}", i)), With("x@example.com"));
        client.Track("only_digest", options: With("x@example.com"));
        var events = await Events(client, handler);
        Assert.False(events[0].TryGetProperty("properties", out _));
        Assert.Equal("{\"flag_key\":\"x\"}", events[1].GetProperty("properties").GetRawText());
        Assert.Equal(100, events[2].GetProperty("properties").EnumerateObject().Count());
        Assert.False(events[2].GetProperty("properties").TryGetProperty("fr_user_data", out _));
        Assert.Equal("{\"em\":\"" + UserDataRules.Sha256("x@example.com") + "\"}", Json(events[3], "fr_user_data"));
    }

    // Kurulum kodu da yer kaplar: ikisi birlikte şemanın 100 özellik sınırını aşmamalı.
    [Fact]
    public async Task Kurulum_koduyla_birlikte_sinir_asilmaz()
    {
        var handler = new Capture();
        await using var client = Client(handler, installCode: "ABCD-EFGH-JK");
        client.Track("full", Enumerable.Range(0, 99).Select(i => new KeyValuePair<string, object?>($"k{i}", i)), With("x@example.com"));
        var props = (await Events(client, handler)).Single().GetProperty("properties");
        Assert.True(props.TryGetProperty("fr_install_code", out _));
        Assert.Equal(100, props.EnumerateObject().Count());
    }
}
