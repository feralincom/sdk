using System.Text.Json;
using Feralin.Maui;
using Xunit;

namespace Feralin.Maui.Tests;

public class PushExtensionsTests
{
    private const string Token = "fGcm-Token_123:APA91bExample.Example=";
    private readonly RecordingHandler _handler = new();

    private FeralinClient Client(bool consented = true) => new(new FeralinOptions
    {
        ProjectKey = "pk_test_maui_push_0001",
        CollectUrl = "https://collect.example.test",
        Consent = consented ? new Consent(true) : null,
        FlushInterval = TimeSpan.Zero,
        HttpHandler = _handler,
    });

    private List<JsonElement> Events() =>
        _handler.Bodies.SelectMany(body => JsonDocument.Parse(body).RootElement.GetProperty("events").EnumerateArray()).ToList();

    private static Dictionary<string, string?> Properties(JsonElement e) =>
        e.GetProperty("properties").EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString());

    [Fact]
    public async Task PushTokenIsValidatedAndSentOnce()
    {
        using var client = Client();
        foreach (var bad in new[] { "", "kisa", new string('a', 4097), "bosluk var bosluk var bosluk", new string('a', 30) + "é", new string('a', 30) + "\nb" })
        {
            Assert.Null(client.SetPushToken(bad));
        }
        Assert.Null(client.SetPushToken(null!));
        Assert.NotNull(client.SetPushToken($" {Token} ", new TrackOptions { AnonymousId = "kurulum-1" }));
        Assert.Null(client.SetPushToken(Token));
        Assert.NotNull(client.SetPushToken(string.Concat(Enumerable.Repeat("ab", 32))));
        await client.FlushAsync();
        var events = Events();
        Assert.Equal(2, events.Count);
        Assert.All(events, e => Assert.Equal("fr_push_token", e.GetProperty("event_name").GetString()));
        Assert.Equal(Token, Properties(events[0])["push_token"]);
        Assert.Equal("kurulum-1", events[0].GetProperty("anonymous_id").GetString());
    }

    [Fact]
    public void TokenIsNotMarkedSentWithoutConsent()
    {
        using var client = Client(consented: false);
        Assert.Null(client.SetPushToken(Token));
        client.SetConsent(new Consent(true));
        Assert.NotNull(client.SetPushToken(Token));
    }

    [Fact]
    public async Task PushOpenCarriesOnlyClosedList()
    {
        using var client = Client();
        Assert.True(FeralinPushExtensions.IsUninstallCheck(new Dictionary<string, string?> { ["fr_uninstall_check"] = "1" }));
        Assert.False(FeralinPushExtensions.IsUninstallCheck(new Dictionary<string, string?> { ["fr_uninstall_check"] = "0" }));
        Assert.Null(client.TrackPushOpen(new Dictionary<string, string?> { ["fr_uninstall_check"] = "1", ["utm_campaign"] = "x" }));
        client.TrackPushOpen(new Dictionary<string, string?>
        {
            ["utm_campaign"] = " bahar ", ["fr_push_id"] = "p1", ["title"] = "Merhaba", ["utm_source"] = new string('a', 129), ["utm_term"] = "a\u0007b", ["utm_content"] = null,
        });
        client.TrackPushOpen(new Dictionary<string, string?>());
        await client.FlushAsync();
        var events = Events();
        Assert.Equal(new Dictionary<string, string?> { ["utm_campaign"] = "bahar", ["push_id"] = "p1", ["utm_medium"] = "push" }, Properties(events[0]));
        Assert.Equal(new Dictionary<string, string?> { ["utm_medium"] = "push" }, Properties(events[1]));
    }
}
