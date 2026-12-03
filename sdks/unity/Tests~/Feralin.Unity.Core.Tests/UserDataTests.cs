using System.Runtime.CompilerServices;
using System.Text.Json;
using Xunit;

namespace Feralin.Unity.Core.Tests;

/// <summary>E-posta/telefon özeti, çocuk kipi, izin süresi ve reklam kimliği seçeneği: Android çekirdeğiyle aynı kurallar.</summary>
public class UserDataTests
{
    private static readonly Consent Ads = new(true, advertising: true);
    private static readonly Consent NoAds = new(true);
    private readonly FakeTransport _transport = new();
    private readonly List<string> _logs = new();
    private DateTimeOffset _now = DateTimeOffset.FromUnixTimeSeconds(1_793_700_000);

    private FeralinClient Make(Consent consent, Action<FeralinOptions> edit = null)
    {
        var options = new FeralinOptions
        {
            ProjectKey = "pk_test_unity_userdata",
            CollectUrl = "https://collect.example.test/",
            Transport = _transport,
            Consent = consent,
            Clock = () => _now,
            Random = () => 1.0,
            Log = (_, message) => _logs.Add(message),
        };
        edit?.Invoke(options);
        return new FeralinClient(options);
    }

    private List<JsonElement> Sent(FeralinClient client)
    {
        client.Flush();
        return _transport.Requests.SelectMany(r => JsonDocument.Parse(r.Body).RootElement.GetProperty("events").EnumerateArray().Select(e => e.Clone())).ToList();
    }

    private static JsonElement? Hashes(JsonElement e) =>
        e.TryGetProperty("properties", out var props) && props.TryGetProperty("fr_user_data", out var value) ? value : null;

    private static JsonElement Vectors([CallerFilePath] string self = "")
    {
        for (var dir = new DirectoryInfo(Path.GetDirectoryName(self)!); dir != null; dir = dir.Parent)
        {
            var file = Path.Combine(dir.FullName, "packages", "sdk-web", "test", "user-data-vectors.json");
            if (File.Exists(file))
            {
                return JsonDocument.Parse(File.ReadAllText(file)).RootElement;
            }
        }
        throw new FileNotFoundException("ortak vektör dosyası bulunamadı");
    }

    [Fact]
    public void SharedVectorsMatchWebAndNode()
    {
        var vectors = Vectors();
        foreach (var row in vectors.GetProperty("digests").EnumerateArray())
        {
            Assert.Equal(row.GetProperty("sha256").GetString(), UserDataHash.Sha256(row.GetProperty("text").GetString()));
        }
        foreach (var row in vectors.GetProperty("emails").EnumerateArray())
        {
            var input = row.GetProperty("input").GetString();
            var email = row.GetProperty("em").GetString();
            var google = row.GetProperty("em_google").GetString();
            Assert.Equal(email, UserDataHash.NormalizeEmail(input));
            Dictionary<string, object> expected = null;
            if (email != null)
            {
                expected = new Dictionary<string, object> { ["em"] = UserDataHash.Sha256(email) };
                if (google != null)
                {
                    expected["em_google"] = UserDataHash.Sha256(google);
                }
            }
            Assert.Equal(expected, UserDataHash.Hash(new UserData(email: input)));
        }
        foreach (var row in vectors.GetProperty("phones").EnumerateArray())
        {
            var input = row.GetProperty("input").GetString();
            var phone = row.GetProperty("ph").GetString();
            Assert.Equal(phone, UserDataHash.NormalizePhone(input));
            var expected = phone == null ? null : new Dictionary<string, object> { ["ph"] = UserDataHash.Sha256(phone), ["ph_digits"] = UserDataHash.Sha256(phone.Substring(1)) };
            Assert.Equal(expected, UserDataHash.Hash(new UserData(phone: input)));
        }
        Assert.Null(UserDataHash.Hash(null));
        Assert.Null(UserDataHash.Hash(new UserData()));
    }

    [Fact]
    public void HashGoesOnlyWithConsentAndPlainValueNever()
    {
        var client = Make(Ads);
        var data = new UserData("Ayse@Example.com", "+90 555 111 22 33");
        client.Identify("uye-1", data);
        var tracked = client.Track("sign_up", new Dictionary<string, object> { ["plan"] = "pro", ["fr_user_data"] = "duz@example.com" });
        Assert.Equal(new[] { "plan" }, tracked.Properties.Keys);
        client.Track("fr_flag_exposure", new Dictionary<string, object> { ["flag_key"] = "x" });
        client.Track("other", null, new TrackOptions { UserId = "baska-uye" });
        var events = Sent(client);
        var hashes = Hashes(events[0]).Value;
        Assert.Equal(UserDataHash.Sha256("ayse@example.com"), hashes.GetProperty("em").GetString());
        Assert.Equal(UserDataHash.Sha256("+905551112233"), hashes.GetProperty("ph").GetString());
        Assert.Equal(UserDataHash.Sha256("905551112233"), hashes.GetProperty("ph_digits").GetString());
        Assert.False(hashes.TryGetProperty("em_google", out _));
        Assert.Null(Hashes(events[1]));
        Assert.Null(Hashes(events[2]));
        var everything = string.Concat(_transport.Requests.Select(r => r.Body)) + string.Concat(_logs) + data;
        foreach (var secret in new[] { "ayse@", "Ayse@", "555 111", "5551112233", "duz@example.com" })
        {
            Assert.DoesNotContain(secret, everything);
        }
    }

    [Fact]
    public void NothingIsProducedWithoutConsent()
    {
        var client = Make(NoAds);
        client.Identify("uye-2", new UserData("veli@example.com"));
        client.Track("a");
        client.SetConsent(Ads);
        client.Track("b");
        client.Identify("uye-2", new UserData("veli@example.com"));
        client.Track("c");
        Assert.Equal(new[] { false, false, true }, Sent(client).Select(e => Hashes(e) != null));
    }

    [Fact]
    public void WithdrawalClearsMemoryQueueAndDisk()
    {
        var dir = Directory.CreateTempSubdirectory("feralin-ud").FullName;
        try
        {
            var client = Make(Ads, o => o.Store = new FileEventStore(dir));
            client.Identify("uye-3", new UserData("kemal@example.com"));
            client.Track("sign_up", new Dictionary<string, object> { ["plan"] = "pro", ["n"] = 3 });
            Assert.Contains("fr_user_data", DiskText(dir));
            Assert.DoesNotContain("kemal", DiskText(dir));
            client.SetConsent(NoAds);
            Assert.DoesNotContain("fr_user_data", DiskText(dir));
            client.SetConsent(Ads);
            client.Track("login");
            var events = Sent(client);
            Assert.All(events, e => Assert.Null(Hashes(e)));
            Assert.Equal("pro", events[0].GetProperty("properties").GetProperty("plan").GetString());
            Assert.Equal(3, events[0].GetProperty("properties").GetProperty("n").GetInt32());

            // Önceki oturumdan kalan özet, izinsiz açılışta diskten de silinir.
            client.Identify("uye-3", new UserData("kemal@example.com"));
            client.Track("left_over");
            Assert.Contains("fr_user_data", DiskText(dir));
            Make(NoAds, o => o.Store = new FileEventStore(dir));
            Assert.DoesNotContain("fr_user_data", DiskText(dir));
        }
        finally
        {
            Directory.Delete(dir, true);
        }
    }

    private static string DiskText(string dir) => string.Concat(Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).Select(File.ReadAllText));

    [Fact]
    public void UserSwitchInvalidValueNullAndResetClearHash()
    {
        var client = Make(Ads);
        var data = new UserData("deniz@example.com");
        client.Identify("uye-4", data);
        client.Identify("uye-4");
        client.Track("same_user");
        client.Identify("uye-5");
        client.Track("other_user");
        client.Identify("uye-5", data);
        client.Identify("uye-5", new UserData("gecersiz"));
        client.Track("invalid");
        client.Identify("uye-5", data);
        client.Identify("uye-5", null);
        client.Track("cleared");
        Assert.Equal(new[] { true, false, false, false }, Sent(client).Select(e => Hashes(e) != null));
        client.Identify("uye-5", data);
        client.Reset();
        client.Track("after_reset");
        Assert.Null(Hashes(Sent(client).Last()));
    }

    [Fact]
    public void TrackingDenialAfterQueueingRemovesHash()
    {
        var status = TrackingStatus.Authorized;
        var client = Make(Ads, o => o.TrackingStatusProvider = () => status);
        client.Identify("uye-6", new UserData("att@example.com"));
        client.Track("att_event");
        status = TrackingStatus.Denied;
        Assert.Null(Hashes(Assert.Single(Sent(client))));
    }

    [Fact]
    public void ChildDirectedClosesAdvertisingWhateverTheGameGives()
    {
        var source = new FakeAdvertisingId("38400000-8cf0-11bd-b23e-10b96e40000d");
        var client = Make(new Consent(true, true, true), o =>
        {
            o.ChildDirected = true;
            o.CollectAdvertisingId = true;
            o.AdvertisingIdSource = source;
            o.Store = new FileEventStore(Directory.CreateTempSubdirectory("feralin-ud").FullName);
        });
        client.StartAttribution(new FixedReferrer("utm_source=x&fr_click=c1"));
        client.SetConsent(new Consent(true, true, true));
        client.Identify("uye-7", new UserData("cocuk@example.com"));
        client.Track("child_event", new Dictionary<string, object> { ["fr_click"] = "c1" });
        Assert.False(client.GetStatus().Consent.Advertising);
        Assert.False(client.GetStatus().Consent.Personalization);
        Assert.Equal(0, source.Reads);
        foreach (var e in Sent(client))
        {
            Assert.False(e.GetProperty("consent").GetProperty("advertising").GetBoolean());
            Assert.DoesNotContain("fr_user_data", e.GetRawText());
            Assert.DoesNotContain("fr_click", e.GetRawText());
            Assert.DoesNotContain("advertising_id", e.GetRawText());
            Assert.DoesNotContain("consent_at", e.GetRawText());
        }
    }

    [Fact]
    public void ConsentMaxAgeExpiresAndConfirmRenews()
    {
        var dir = Directory.CreateTempSubdirectory("feralin-ud").FullName;
        try
        {
            void Options(FeralinOptions o)
            {
                o.ConsentMaxAgeDays = 30;
                o.Store = new FileEventStore(dir);
            }
            var first = Make(Ads, Options);
            Assert.False(first.GetStatus().AdvertisingConsentExpired);
            _now += TimeSpan.FromDays(20);
            // Aynı izni yeniden vermek zamanı sıfırlamaz.
            first.SetConsent(Ads);
            _now += TimeSpan.FromDays(11);
            var client = Make(Ads, Options);
            Assert.True(client.GetStatus().AdvertisingConsentExpired);
            Assert.False(client.GetStatus().Consent.Advertising);
            client.Identify("uye-8", new UserData("sure@example.com"));
            client.Track("expired");
            client.ConfirmAdvertisingConsent();
            Assert.False(client.GetStatus().AdvertisingConsentExpired);
            Assert.True(client.GetStatus().Consent.Advertising);
            client.Identify("uye-8", new UserData("sure@example.com"));
            client.Track("confirmed");
            Assert.Equal(new[] { false, true }, Sent(client).Select(e => Hashes(e) != null));
            // Ret kaydı siler: yeniden verilen izin yeni zamanla başlar.
            client.SetConsent(NoAds);
            _now += TimeSpan.FromDays(100);
            client.SetConsent(Ads);
            Assert.False(client.GetStatus().AdvertisingConsentExpired);
        }
        finally
        {
            Directory.Delete(dir, true);
        }
        Assert.Throws<ArgumentException>(() => Make(Ads, o => o.ConsentMaxAgeDays = 0));
        Assert.Throws<ArgumentException>(() => Make(Ads, o => o.ConsentMaxAgeDays = 3651));
    }

    [Theory]
    [InlineData(true, true, "38400000-8CF0-11BD-B23E-10B96E40000D", true)]
    [InlineData(false, true, "38400000-8cf0-11bd-b23e-10b96e40000d", false)]
    [InlineData(true, false, "38400000-8cf0-11bd-b23e-10b96e40000d", false)]
    [InlineData(true, true, "00000000-0000-0000-0000-000000000000", false)]
    [InlineData(true, true, "cihaz-kimligi", false)]
    [InlineData(true, true, null, false)]
    public void AdvertisingIdOnlyWithOptionAndConsent(bool collect, bool advertising, string value, bool expected)
    {
        var source = new FakeAdvertisingId(value);
        var dir = Directory.CreateTempSubdirectory("feralin-ud").FullName;
        try
        {
            var client = Make(advertising ? Ads : NoAds, o =>
            {
                o.CollectAdvertisingId = collect;
                o.AdvertisingIdSource = source;
                o.Store = new FileEventStore(dir);
            });
            client.StartAttribution(new FixedReferrer(null));
            var first = Assert.Single(Sent(client));
            var props = first.GetProperty("properties");
            Assert.Equal(expected, props.TryGetProperty("advertising_id", out var id));
            if (expected)
            {
                Assert.Equal(value.ToLowerInvariant(), id.GetString());
            }
            Assert.Equal(collect && advertising ? 1 : 0, source.Reads);
            Assert.Equal(advertising, props.TryGetProperty("consent_at", out _));
        }
        finally
        {
            Directory.Delete(dir, true);
        }
    }

    [Fact]
    public void WithdrawalRemovesQueuedAdvertisingId()
    {
        var dir = Directory.CreateTempSubdirectory("feralin-ud").FullName;
        try
        {
            var client = Make(Ads, o =>
            {
                o.CollectAdvertisingId = true;
                o.AdvertisingIdSource = new FakeAdvertisingId("38400000-8cf0-11bd-b23e-10b96e40000d");
                o.Store = new FileEventStore(dir);
            });
            client.StartAttribution(new FixedReferrer(null));
            Assert.Contains("advertising_id", DiskText(dir));
            client.SetConsent(NoAds);
            Assert.DoesNotContain("advertising_id", DiskText(dir));
            Assert.DoesNotContain("advertising_id", Assert.Single(Sent(client)).GetRawText());
        }
        finally
        {
            Directory.Delete(dir, true);
        }
    }

    private sealed class FakeAdvertisingId : IAdvertisingIdSource
    {
        private readonly string _value;
        public FakeAdvertisingId(string value) => _value = value;
        public int Reads { get; private set; }
        public void Read(Action<string> onResult)
        {
            Reads++;
            onResult(_value);
            onResult("ikinci-cagri-yok-sayilir");
        }
    }

    private sealed class FixedReferrer : IInstallReferrerSource
    {
        private readonly string _raw;
        public FixedReferrer(string raw) => _raw = raw;
        public void Read(Action<string> onResult) => onResult(_raw);
    }
}
