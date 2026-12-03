"""E-posta/telefon özeti (saas-api 0239): özet bu süreçte üretilir, düz değer olaya, kuyruğa ve loga girmez; yalnız reklam izniyle."""

from __future__ import annotations

import hashlib
import json
import pathlib
import unittest

from _support import TEST_KEY, FakeCollector

from feralin import Client, Consent, UserData, hash_user_data, normalize_email, normalize_phone

VECTORS_PATH = pathlib.Path(__file__).resolve().parents[3] / "packages" / "sdk-web" / "test" / "user-data-vectors.json"
GRANTED = Consent(analytics=True, advertising=True)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class UserDataRulesTests(unittest.TestCase):
    def test_shared_vectors(self) -> None:
        vectors = json.loads(VECTORS_PATH.read_text(encoding="utf-8"))
        for v in vectors["emails"]:
            with self.subTest(email=v["input"]):
                self.assertEqual(normalize_email(v["input"]), v["em"])
                expected = None
                if v["em"]:
                    expected = {"em": sha(v["em"])}
                    if v["em_google"]:
                        expected["em_google"] = sha(v["em_google"])
                self.assertEqual(hash_user_data(UserData(email=v["input"])), expected)
        for v in vectors["phones"]:
            with self.subTest(phone=v["input"]):
                self.assertEqual(normalize_phone(v["input"]), v["ph"])
                expected = {"ph": sha(v["ph"]), "ph_digits": sha(v["ph"][1:])} if v["ph"] else None
                self.assertEqual(hash_user_data({"phone": v["input"]}), expected)
        for v in vectors["digests"]:
            self.assertEqual(sha(v["text"]), v["sha256"])

    def test_four_digests(self) -> None:
        self.assertEqual(
            hash_user_data({"email": " Jane.Doe+Haber@GMail.com", "phone": "+90 (555) 111-22-33"}),
            {"em": sha("jane.doe+haber@gmail.com"), "em_google": sha("janedoe@gmail.com"), "ph": sha("+905551112233"), "ph_digits": sha("905551112233")},
        )
        self.assertEqual(hash_user_data(UserData("ali@example.com", "05551112233")), {"em": sha("ali@example.com")})

    def test_javascript_edges(self) -> None:
        # Node ile karşılaştırılmış sınırlar: U+0085 boşluk değildir, sondaki Σ ς olur, uzunluk UTF-16 birimiyle sayılır.
        self.assertEqual(normalize_email("\u0085a@example.com"), "\u0085a@example.com")
        self.assertEqual(normalize_email("ΟΔΟΣ@example.com"), "οδος@example.com")
        self.assertEqual(normalize_email("a@example.com\n"), "a@example.com")
        self.assertIsNotNone(normalize_email("\U0001f600" * 32 + "@example.com"))
        self.assertIsNone(normalize_email("\U0001f600" * 33 + "@example.com"))
        self.assertEqual(hash_user_data({"email": "\ud800@example.com"}), {"em": sha("�@example.com")})

    def test_invalid_input_is_none(self) -> None:
        for value in (None, "ali@example.com", 5, {}, {"email": 5, "phone": ["+905551112233"]}, UserData(email="x")):
            self.assertIsNone(hash_user_data(value))  # type: ignore[arg-type]

    def test_repr_hides_values(self) -> None:
        self.assertEqual(repr(UserData("ayse@example.com", "+905551112233")), "UserData()")


class UserDataClientTests(unittest.TestCase):
    def setUp(self) -> None:
        self.collector = FakeCollector()
        self.addCleanup(self.collector.close)

    def client(self, consent: Consent) -> Client:
        client = Client(TEST_KEY, self.collector.url, consent=consent, flush_interval=0)
        self.addCleanup(client.close, 1.0)
        return client

    def wire(self, client: Client) -> list[dict]:
        self.assertTrue(client.flush().ok)
        return self.collector.request(self.collector.count() - 1)["body"]["events"]

    def test_only_digest_is_sent(self) -> None:
        client = self.client(GRANTED)
        with self.assertLogs("feralin", "DEBUG") as logs:
            client._queue_limit = 2  # kuyruk taşması uyarısı da düz değer yazmamalı
            for _ in range(3):
                client.track("sign_up", {"plan": "pro"}, user_id="uye-1", user_data=UserData("Ayse@Example.com", "+905551112233"))
        event = self.wire(client)[0]
        self.assertEqual(
            event["properties"],
            {"plan": "pro", "fr_user_data": {"em": sha("ayse@example.com"), "ph": sha("+905551112233"), "ph_digits": sha("905551112233")}},
        )
        dump = json.dumps(self.collector.requests[0]["body"]) + "\n".join(logs.output)
        for secret in ("ayse@example.com", "Ayse@", '5551112233"'):
            self.assertNotIn(secret, dump)

    def test_purchase_carries_digest(self) -> None:
        client = self.client(GRANTED)
        client.track_revenue("tx-1", 4999, "TRY", user_data={"email": "ayse@example.com"})
        self.assertEqual(self.wire(client)[0]["properties"]["fr_user_data"], {"em": sha("ayse@example.com")})

    def test_no_consent_no_digest(self) -> None:
        client = self.client(Consent(analytics=True))
        client.track("sign_up", {"plan": "pro", "fr_user_data": {"em": "duz@example.com"}}, user_data=UserData("veli@example.com"))
        client.track("login", {"fr_user_data": "duz@example.com"}, user_data=UserData("veli@example.com"))
        events = self.wire(client)
        self.assertEqual(events[0]["properties"], {"plan": "pro"})
        self.assertNotIn("properties", events[1])
        self.assertNotIn("example.com", json.dumps(events))
        # İzin geri çekilince de özet eklenmez.
        client.set_consent(GRANTED)
        client.set_consent(Consent(analytics=True))
        client.track("again", user_data=UserData("veli@example.com"))
        self.assertNotIn("properties", self.wire(client)[0])

    def test_caller_value_system_event_and_limit(self) -> None:
        client = self.client(GRANTED)
        client.set_global_properties({"fr_user_data": "duz-deger"})
        client.track("sign_up", {"fr_user_data": {"em": "duz@example.com"}})
        client.track("fr_flag_exposure", {"flag_key": "x"}, user_data=UserData("x@example.com"))
        client.clear_global_properties()
        client.track("full", {"k%d" % i: i for i in range(100)}, user_data=UserData("x@example.com"))
        events = self.wire(client)
        self.assertNotIn("properties", events[0])
        self.assertEqual(events[1]["properties"], {"flag_key": "x"})
        self.assertEqual(len(events[2]["properties"]), 100)
        self.assertNotIn("fr_user_data", events[2]["properties"])


if __name__ == "__main__":
    unittest.main()
