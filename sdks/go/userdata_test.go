package feralin

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"reflect"
	"strings"
	"testing"
)

type userDataVectors struct {
	Emails []struct {
		Input    string  `json:"input"`
		Em       *string `json:"em"`
		EmGoogle *string `json:"em_google"`
	} `json:"emails"`
	Phones []struct {
		Input string  `json:"input"`
		Ph    *string `json:"ph"`
	} `json:"phones"`
	Digests []struct {
		Text   string `json:"text"`
		SHA256 string `json:"sha256"`
	} `json:"digests"`
}

func TestUserDataSharedVectors(t *testing.T) {
	raw, err := os.ReadFile("../../packages/sdk-web/test/user-data-vectors.json")
	if os.IsNotExist(err) {
		t.Skip("ortak vektör dosyası yok (modül depo dışında)")
	}
	if err != nil {
		t.Fatal(err)
	}
	var vectors userDataVectors
	if err := json.Unmarshal(raw, &vectors); err != nil {
		t.Fatal(err)
	}
	if len(vectors.Emails) == 0 || len(vectors.Phones) == 0 || len(vectors.Digests) == 0 {
		t.Fatal("vektör dosyası boş")
	}
	for _, v := range vectors.Emails {
		got, ok := NormalizeEmail(v.Input)
		var want map[string]string
		if v.Em != nil {
			want = map[string]string{"em": sha256Hex(*v.Em)}
			if v.EmGoogle != nil {
				want["em_google"] = sha256Hex(*v.EmGoogle)
			}
			if !ok || got != *v.Em {
				t.Errorf("%q: %q, beklenen %q", v.Input, got, *v.Em)
			}
		} else if ok {
			t.Errorf("%q geçersiz sayılmalıydı", v.Input)
		}
		if hashed := HashUserData(UserData{Email: v.Input}); !reflect.DeepEqual(hashed, want) {
			t.Errorf("%q özeti: %v, beklenen %v", v.Input, hashed, want)
		}
	}
	for _, v := range vectors.Phones {
		got, ok := NormalizePhone(v.Input)
		var want map[string]string
		if v.Ph != nil {
			want = map[string]string{"ph": sha256Hex(*v.Ph), "ph_digits": sha256Hex((*v.Ph)[1:])}
			if got != *v.Ph {
				t.Errorf("%q: %q, beklenen %q", v.Input, got, *v.Ph)
			}
		}
		if ok != (v.Ph != nil) {
			t.Errorf("%q geçerliliği %v", v.Input, ok)
		}
		if hashed := HashUserData(UserData{Phone: v.Input}); !reflect.DeepEqual(hashed, want) {
			t.Errorf("%q özeti: %v, beklenen %v", v.Input, hashed, want)
		}
	}
	for _, v := range vectors.Digests {
		if got := sha256Hex(v.Text); got != v.SHA256 {
			t.Errorf("%q: %s", v.Text, got)
		}
	}
}

// Node çıktısıyla karşılaştırılmış sınırlar: U+0085 boşluk değildir, sondaki Σ ς olur, uzunluk UTF-16 birimiyle sayılır.
func TestUserDataJavaScriptEdges(t *testing.T) {
	for input, want := range map[string]string{
		"\u0085a@example.com":                    "\u0085a@example.com",
		"a@example.com\n":                        "a@example.com",
		"ΟΔΟΣ@example.com":                       "οδος@example.com",
		"Σ@example.com":                          "σ@example.com",
		"ΑΣ.Β@example.com":                       "ασ.β@example.com",
		"ΑΣ.@example.com":                        "ας.@example.com",
		"ΑΣ1@example.com":                        "ας1@example.com",
		"ΑΣ­Β@example.com":                       "ασ­β@example.com",
		"Αʰ́Σ@example.com":                       "αʰ́ς@example.com",
		"a@ΣΣ.ΑΣ":                                "a@σσ.ας",
		strings.Repeat("😀", 32) + "@example.com": strings.Repeat("😀", 32) + "@example.com",
	} {
		if got, ok := NormalizeEmail(input); !ok || got != want {
			t.Errorf("%q: %q, beklenen %q", input, got, want)
		}
	}
	for _, input := range []string{strings.Repeat("😀", 33) + "@example.com", "a\xff@example.com", "@example.com", "a@.com", "a@example."} {
		if got, ok := NormalizeEmail(input); ok {
			t.Errorf("%q geçersiz sayılmalıydı: %q", input, got)
		}
	}
}

func TestUserDataHidesPlainValues(t *testing.T) {
	data := UserData{Email: "ayse@example.com", Phone: "+905551112233"}
	encoded, err := json.Marshal(map[string]any{"d": data, "p": &data})
	if err != nil {
		t.Fatal(err)
	}
	dump := fmt.Sprintf("%v %+v %#v %s %v", data, data, data, data, &data) + string(encoded)
	if strings.Contains(dump, "ayse") || strings.Contains(dump, "555") {
		t.Fatalf("düz değer dökümde: %s", dump)
	}
}

func userDataClient(t *testing.T, fc *fakeCollector, consent Consent, logs *bytes.Buffer, opts ...Option) *Client {
	t.Helper()
	all := append([]Option{
		WithConsent(consent), WithFlushInterval(0),
		WithLogger(slog.New(slog.NewTextHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug}))),
	}, opts...)
	c, err := NewClient(testKey, fc.srv.URL, all...)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = c.Close() })
	return c
}

func mustTrack(t *testing.T, c *Client, e Event) {
	t.Helper()
	if _, err := c.Track(context.Background(), e); err != nil {
		t.Fatal(err)
	}
}

func TestUserDataOnlyDigestIsSent(t *testing.T) {
	fc, logs := newFakeCollector(t), &bytes.Buffer{}
	c := userDataClient(t, fc, Consent{Analytics: true, Advertising: true}, logs, WithQueueLimit(2))
	data := UserData{Email: "Ayse@Example.com", Phone: "+90 555 111 22 33"}
	for i := 0; i < 2; i++ {
		mustTrack(t, c, Event{Name: "sign_up", Properties: map[string]any{"plan": "pro"}, UserData: data})
	}
	if _, err := c.TrackRevenue(context.Background(), Revenue{TransactionID: "t1", AmountMinor: 4999, Currency: "TRY", UserData: UserData{Email: "ayse@example.com"}}); err != nil {
		t.Fatal(err)
	}
	events := flushedEvents(t, c, fc)
	want := map[string]any{"plan": "pro", "fr_user_data": map[string]any{
		"em": sha256Hex("ayse@example.com"), "ph": sha256Hex("+905551112233"), "ph_digits": sha256Hex("905551112233"),
	}}
	if !reflect.DeepEqual(events[0]["properties"], want) {
		t.Fatalf("özellikler: %v", events[0]["properties"])
	}
	purchase := events[1]["properties"].(map[string]any)["fr_user_data"]
	if !reflect.DeepEqual(purchase, map[string]any{"em": sha256Hex("ayse@example.com")}) {
		t.Fatalf("satın alma özeti: %v", purchase)
	}
	body, _ := json.Marshal(fc.request(0).Body)
	dump := strings.ToLower(string(body) + logs.String())
	for _, secret := range []string{"ayse@", "555 111", `5551112233"`} {
		if strings.Contains(dump, secret) {
			t.Fatalf("düz değer sızdı: %s", secret)
		}
	}
}

func TestUserDataNeedsAdvertisingConsent(t *testing.T) {
	fc := newFakeCollector(t)
	c := userDataClient(t, fc, Consent{Analytics: true}, &bytes.Buffer{})
	data := UserData{Email: "veli@example.com"}
	mustTrack(t, c, Event{Name: "sign_up", Properties: map[string]any{"plan": "pro", "fr_user_data": map[string]any{"em": "duz@example.com"}}, UserData: data})
	mustTrack(t, c, Event{Name: "login", Properties: map[string]any{"fr_user_data": "duz@example.com"}, UserData: data})
	events := flushedEvents(t, c, fc)
	if !reflect.DeepEqual(events[0]["properties"], map[string]any{"plan": "pro"}) {
		t.Fatalf("özellikler: %v", events[0]["properties"])
	}
	if _, exists := events[1]["properties"]; exists {
		t.Fatalf("boş özellik gönderilmemeliydi: %v", events[1])
	}
	if body, _ := json.Marshal(fc.request(0).Body); strings.Contains(string(body), "example.com") {
		t.Fatal("düz değer sızdı")
	}
}

func TestUserDataCallerValueSystemEventAndLimit(t *testing.T) {
	fc := newFakeCollector(t)
	c := userDataClient(t, fc, Consent{Analytics: true, Advertising: true}, &bytes.Buffer{})
	data := UserData{Email: "x@example.com"}
	c.SetGlobalProperties(map[string]any{"fr_user_data": "duz-deger"})
	mustTrack(t, c, Event{Name: "sign_up", Properties: map[string]any{"fr_user_data": map[string]any{"em": "duz@example.com"}}})
	mustTrack(t, c, Event{Name: "fr_flag_exposure", Properties: map[string]any{"flag_key": "x"}, UserData: data})
	c.ClearGlobalProperties()
	full := map[string]any{}
	for i := 0; i < MaxProperties; i++ {
		full[fmt.Sprintf("k%d", i)] = i
	}
	mustTrack(t, c, Event{Name: "full", Properties: full, UserData: data})
	mustTrack(t, c, Event{Name: "only_digest", UserData: data})
	events := flushedEvents(t, c, fc)
	if _, exists := events[0]["properties"]; exists {
		t.Fatalf("çağıranın değeri düşmeliydi: %v", events[0])
	}
	if !reflect.DeepEqual(events[1]["properties"], map[string]any{"flag_key": "x"}) {
		t.Fatalf("sistem olayı: %v", events[1])
	}
	props := events[2]["properties"].(map[string]any)
	if _, exists := props["fr_user_data"]; exists || len(props) != MaxProperties {
		t.Fatalf("100 özellik sınırı: %d", len(props))
	}
	if !reflect.DeepEqual(events[3]["properties"], map[string]any{"fr_user_data": map[string]any{"em": sha256Hex("x@example.com")}}) {
		t.Fatalf("özelliksiz olay: %v", events[3])
	}
}
