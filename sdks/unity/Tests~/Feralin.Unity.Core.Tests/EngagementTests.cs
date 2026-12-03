using System.Text.Json;
using Feralin.Unity;
using Xunit;

namespace Feralin.Unity.Core.Tests;

/// <summary>Push belirteci, push açılışı ve ESP tıklama adresi çözümlemesi: Android ve Swift SDK'larla aynı kurallar.</summary>
public class EngagementTests
{
    private const string FcmToken = "dGVzdC1mY20:APA91bH_abc-DEF.123=";
    private const string ApnsToken = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private readonly List<string> _logs = new();
    private readonly FakeTransport _transport = new();

    private FeralinClient Make(Consent consent = null) => new(new FeralinOptions
    {
        ProjectKey = "pk_test_unity_engage_1",
        CollectUrl = "https://collect.example.test/",
        Transport = _transport,
        Consent = consent ?? new Consent(true),
        Random = () => 1.0,
        Log = (_, message) => _logs.Add(message),
    });

    private JsonElement[] SentEvents(FeralinClient client)
    {
        client.Flush();
        return _transport.Requests
            .SelectMany(r => JsonDocument.Parse(r.Body).RootElement.GetProperty("events").EnumerateArray().Select(e => e.Clone()))
            .ToArray();
    }

    // ---- push belirteci ----

    [Fact]
    public void PushTokenProducesEventWithTrimmedToken()
    {
        var client = Make();
        var tracked = client.SetPushToken("  " + FcmToken + "\n");
        Assert.Equal("fr_push_token", tracked.EventName);
        Assert.Equal(26, tracked.EventId.Length);
        var e = Assert.Single(SentEvents(client));
        Assert.Equal("fr_push_token", e.GetProperty("event_name").GetString());
        Assert.Equal(tracked.EventId, e.GetProperty("event_id").GetString());
        Assert.Equal(FcmToken, e.GetProperty("properties").GetProperty("push_token").GetString());
    }

    [Fact]
    public void PushTokenAcceptsApnsHexToken()
    {
        var client = Make();
        Assert.NotNull(client.SetPushToken(ApnsToken));
        Assert.Equal(ApnsToken, Assert.Single(SentEvents(client)).GetProperty("properties").GetProperty("push_token").GetString());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("kisa-belirtec-19-kr")]
    [InlineData("gecersiz karakter iceren belirtec")]
    [InlineData("belirtec/egik/cizgi/icerir/1234")]
    [InlineData("belirtec+arti+isareti+icerir+1234")]
    [InlineData("belirteç-türkçe-harf-içerir-1234")]
    [InlineData("satir\nsonu-iceren-belirtec-12345")]
    public void PushTokenRejectsInvalidValue(string token)
    {
        var client = Make();
        Assert.Null(client.SetPushToken(token));
        Assert.Empty(SentEvents(client));
        Assert.Contains(_logs, l => l.Contains("fr_push_token"));
    }

    [Fact]
    public void PushTokenLengthBounds()
    {
        var client = Make();
        Assert.Null(client.SetPushToken(new string('a', 19)));
        Assert.NotNull(client.SetPushToken(new string('a', 20)));
        Assert.NotNull(client.SetPushToken(new string('b', 4096)));
        Assert.Null(client.SetPushToken(new string('c', 4097)));
        Assert.Equal(2, SentEvents(client).Length);
    }

    [Fact]
    public void SamePushTokenIsSentOncePerProcess()
    {
        var client = Make();
        Assert.NotNull(client.SetPushToken(FcmToken));
        Assert.Null(client.SetPushToken(FcmToken));
        Assert.Null(client.SetPushToken(" " + FcmToken + " "));
        Assert.NotNull(client.SetPushToken(ApnsToken));
        // Belirteç değişip eskisine dönerse yeniden bildirilir (yalnız son belirteç tutulur).
        Assert.NotNull(client.SetPushToken(FcmToken));
        Assert.Equal(3, SentEvents(client).Length);
    }

    [Fact]
    public void PushTokenWithoutConsentIsNotRememberedAndRetriesLater()
    {
        var client = Make(Consent.None);
        Assert.Null(client.SetPushToken(FcmToken));
        Assert.Empty(SentEvents(client));

        client.SetConsent(new Consent(true));
        Assert.NotNull(client.SetPushToken(FcmToken));
        var e = Assert.Single(SentEvents(client));
        Assert.Equal(FcmToken, e.GetProperty("properties").GetProperty("push_token").GetString());
    }

    // ---- push açılışı ----

    [Fact]
    public void PushOpenCarriesOnlyClosedListKeys()
    {
        var client = Make();
        var tracked = client.TrackPushOpen(new Dictionary<string, string>
        {
            ["utm_source"] = " onesignal ",
            ["utm_medium"] = "bildirim",
            ["utm_campaign"] = "yaz",
            ["utm_term"] = "indirim",
            ["utm_content"] = "a",
            ["fr_push_id"] = "psh_42",
            ["title"] = "Gizli başlık",
            ["body"] = "Gizli gövde",
            ["email"] = "a@b.c",
            ["utm_id"] = "9",
            ["push_id"] = "sahte",
        });
        Assert.Equal("fr_push_open", tracked.EventName);
        var props = Assert.Single(SentEvents(client)).GetProperty("properties");
        Assert.Equal(
            new[] { "push_id", "utm_campaign", "utm_content", "utm_medium", "utm_source", "utm_term" },
            props.EnumerateObject().Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal).ToArray());
        Assert.Equal("onesignal", props.GetProperty("utm_source").GetString());
        Assert.Equal("bildirim", props.GetProperty("utm_medium").GetString());
        Assert.Equal("psh_42", props.GetProperty("push_id").GetString());
    }

    [Fact]
    public void PushOpenDefaultsMediumAndDropsBadValues()
    {
        var client = Make();
        Assert.NotNull(client.TrackPushOpen(new Dictionary<string, string>
        {
            ["utm_source"] = new string('s', 129),
            ["utm_campaign"] = "satir\nsonu",
            ["utm_term"] = "   ",
            ["utm_content"] = new string('c', 128),
            ["utm_medium"] = "\u0001",
            ["fr_push_id"] = null,
        }));
        Assert.NotNull(client.TrackPushOpen(new Dictionary<string, string>()));
        var events = SentEvents(client);
        Assert.Equal(2, events.Length);
        var first = events[0].GetProperty("properties");
        Assert.Equal(new[] { "utm_content", "utm_medium" }, first.EnumerateObject().Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal).ToArray());
        Assert.Equal("push", first.GetProperty("utm_medium").GetString());
        Assert.Equal(128, first.GetProperty("utm_content").GetString().Length);
        var second = events[1].GetProperty("properties");
        Assert.Equal("push", Assert.Single(second.EnumerateObject()).Value.GetString());
    }

    [Fact]
    public void UninstallCheckIsNotAnOpen()
    {
        var check = new Dictionary<string, string> { ["fr_uninstall_check"] = "1", ["utm_campaign"] = "yaz" };
        Assert.True(FeralinClient.IsUninstallCheck(check));
        Assert.False(FeralinClient.IsUninstallCheck(new Dictionary<string, string> { ["fr_uninstall_check"] = "0" }));
        Assert.False(FeralinClient.IsUninstallCheck(new Dictionary<string, string> { ["fr_uninstall_check"] = " 1" }));
        Assert.False(FeralinClient.IsUninstallCheck(new Dictionary<string, string>()));
        Assert.False(FeralinClient.IsUninstallCheck(null));

        var client = Make();
        Assert.Null(client.TrackPushOpen(check));
        Assert.Null(client.TrackPushOpen(null));
        Assert.Empty(SentEvents(client));
    }

    [Fact]
    public void PushOpenWithoutConsentProducesNothing()
    {
        var client = Make(Consent.None);
        Assert.Null(client.TrackPushOpen(new Dictionary<string, string> { ["utm_campaign"] = "yaz" }));
        Assert.Empty(SentEvents(client));
    }

    // ---- ESP tıklama adresi çözümlemesi ----

    /// <summary>Sahte adım: adres → sonuç tablosu; istenen adresleri sırayla kaydeder.</summary>
    private sealed class FakeHops
    {
        private readonly Dictionary<string, TrackedLinkHop> _table = new();
        public List<string> Opened { get; } = new();
        public Exception Throw { get; set; }
        public bool CallTwice { get; set; }
        public List<Action> Deferred { get; } = new();
        public bool Defer { get; set; }

        public FakeHops On(string url, int status, string location = null)
        {
            _table[url] = new TrackedLinkHop(status, location);
            return this;
        }

        public void Open(string url, Action<TrackedLinkHop> onComplete)
        {
            Opened.Add(url);
            if (Throw != null)
            {
                throw Throw;
            }
            var hop = _table.TryGetValue(url, out var known) ? known : new TrackedLinkHop(200, null);
            if (Defer)
            {
                Deferred.Add(() => onComplete(hop));
                return;
            }
            onComplete(hop);
            if (CallTwice)
            {
                onComplete(hop);
            }
        }
    }

    private static List<string> Resolve(FakeHops hops, string url)
    {
        var results = new List<string>();
        new TrackedLinkResolver(hops.Open).Resolve(url, results.Add);
        return results;
    }

    [Fact]
    public void ResolverFollowsTwoHopChainWithoutRequestingFinalTwice()
    {
        var hops = new FakeHops()
            .On("https://click.esp.example/ls/click?upn=abc", 302, "https://u123.ct.esp.example/r/xyz")
            .On("https://u123.ct.esp.example/r/xyz", 301, " https://marka.fera.fly/kampanya ")
            .On("https://marka.fera.fly/kampanya", 200);
        Assert.Equal(new[] { "https://marka.fera.fly/kampanya" }, Resolve(hops, "https://click.esp.example/ls/click?upn=abc"));
        Assert.Equal(
            new[] { "https://click.esp.example/ls/click?upn=abc", "https://u123.ct.esp.example/r/xyz", "https://marka.fera.fly/kampanya" },
            hops.Opened);
    }

    [Theory]
    [InlineData("/kampanya?x=1", "https://esp.example/kampanya?x=1")]
    [InlineData("hedef", "https://esp.example/a/hedef")]
    [InlineData("../kok", "https://esp.example/kok")]
    [InlineData("?y=2", "https://esp.example/a/b?y=2")]
    [InlineData("//fera.fly/kod", "https://fera.fly/kod")]
    public void ResolverResolvesRelativeLocationAgainstCurrent(string location, string expected)
    {
        var hops = new FakeHops().On("https://esp.example/a/b?c=1", 302, location);
        Assert.Equal(new[] { expected }, Resolve(hops, "https://esp.example/a/b?c=1"));
    }

    [Fact]
    public void ResolverStopsAtNonHttps()
    {
        var hops = new FakeHops().On("https://esp.example/c", 302, "http://duz.example/x").On("http://duz.example/x", 302, "https://baska.example/");
        Assert.Equal(new[] { "http://duz.example/x" }, Resolve(hops, "https://esp.example/c"));
        Assert.Equal(new[] { "https://esp.example/c" }, hops.Opened);

        var none = new FakeHops();
        Assert.Equal(new[] { "http://esp.example/c" }, Resolve(none, "http://esp.example/c"));
        Assert.Equal(new[] { "oyun://ac/42" }, Resolve(none, "oyun://ac/42"));
        Assert.Equal(new string[] { null }, Resolve(none, null));
        Assert.Empty(none.Opened);
    }

    [Fact]
    public void ResolverStopsAfterFourHops()
    {
        var hops = new FakeHops();
        for (var i = 0; i < 10; i++)
        {
            hops.On("https://esp.example/" + i, 302, "https://esp.example/" + (i + 1));
        }
        Assert.Equal(new[] { "https://esp.example/4" }, Resolve(hops, "https://esp.example/0"));
        Assert.Equal(4, hops.Opened.Count);
        Assert.Equal(4, TrackedLinkResolver.MaxHops);
    }

    [Theory]
    [InlineData(200, "https://baska.example/")]
    [InlineData(404, "https://baska.example/")]
    [InlineData(0, null)]
    [InlineData(302, null)]
    [InlineData(302, "   ")]
    [InlineData(299, "https://baska.example/")]
    [InlineData(400, "https://baska.example/")]
    public void ResolverReturnsCurrentWhenNotARedirect(int status, string location)
    {
        var hops = new FakeHops().On("https://esp.example/c", status, location);
        Assert.Equal(new[] { "https://esp.example/c" }, Resolve(hops, "https://esp.example/c"));
    }

    [Fact]
    public void ResolverReturnsCurrentOnOpenerError()
    {
        var first = new FakeHops { Throw = new InvalidOperationException("ağ yok") };
        Assert.Equal(new[] { "https://esp.example/c" }, Resolve(first, "https://esp.example/c"));

        // İkinci adımda hata: ilk yönlendirmenin sonucu döner.
        var opened = new List<string>();
        var results = new List<string>();
        new TrackedLinkResolver((url, done) =>
        {
            opened.Add(url);
            if (opened.Count == 2)
            {
                throw new TimeoutException();
            }
            done(new TrackedLinkHop(302, "/ikinci"));
        }).Resolve("https://esp.example/c", results.Add);
        Assert.Equal(new[] { "https://esp.example/ikinci" }, results);

        // Boş (null) adım sonucu da hata sayılır.
        results.Clear();
        new TrackedLinkResolver((_, done) => done(null)).Resolve("https://esp.example/c", results.Add);
        Assert.Equal(new[] { "https://esp.example/c" }, results);
    }

    [Fact]
    public void ResolverDeliversResultOnceEvenIfOpenerCallsTwice()
    {
        var hops = new FakeHops { CallTwice = true }.On("https://esp.example/c", 302, "https://fera.fly/kod");
        Assert.Equal(new[] { "https://fera.fly/kod" }, Resolve(hops, "https://esp.example/c"));
        Assert.Equal(2, hops.Opened.Count);
    }

    [Fact]
    public void ResolverWorksWithDeferredOpener()
    {
        var hops = new FakeHops { Defer = true }.On("https://esp.example/c", 302, "https://fera.fly/kod");
        var results = Resolve(hops, "https://esp.example/c");
        Assert.Empty(results);
        hops.Deferred[0]();
        Assert.Empty(results);
        hops.Deferred[1]();
        Assert.Equal(new[] { "https://fera.fly/kod" }, results);
    }

    [Fact]
    public void ClientResolveTrackedLinkNeedsNoConsentAndProducesNoEvent()
    {
        var client = Make(Consent.None);
        var hops = new FakeHops().On("https://esp.example/c", 302, "https://fera.fly/kod");
        string resolved = null;
        FeralinClient.ResolveTrackedLink("https://esp.example/c", hops.Open, value => resolved = value);
        Assert.Equal("https://fera.fly/kod", resolved);

        // Açıcı yoksa adres olduğu gibi döner; geri çağrı yoksa adım açılmaz.
        FeralinClient.ResolveTrackedLink("https://esp.example/d", null, value => resolved = value);
        Assert.Equal("https://esp.example/d", resolved);
        FeralinClient.ResolveTrackedLink("https://esp.example/c", hops.Open, null);
        Assert.Single(hops.Opened, "https://esp.example/c");
        Assert.Empty(SentEvents(client));
        Assert.Equal("feralin-unity-link-resolver", TrackedLinkResolver.UserAgent);
        Assert.Equal(TimeSpan.FromSeconds(5), TrackedLinkResolver.Timeout);
    }
}
