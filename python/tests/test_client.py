import json
import os
import unittest
import urllib.parse
from unittest import mock

from dpra_market import DpraApiError, DpraMarket, HttpResponse, is_dpra_api_error

KEY = "dpra_" + "ab12" * 16
BASE = "https://dpra.test"


def reply(body, status=200, headers=None):
    return HttpResponse(status, json.dumps(body) if not isinstance(body, str) else body, headers or {})


class FakeTransport:
    """Answers with ``replies`` in order (the last one repeats) and records each request."""

    def __init__(self, *replies):
        self.replies = replies
        self.calls = []

    def __call__(self, request):
        self.calls.append(request)
        answer = self.replies[min(len(self.calls), len(self.replies)) - 1]
        if isinstance(answer, BaseException):
            raise answer
        return answer


def client(transport, **options):
    sleeps = []
    market = DpraMarket(KEY, BASE, transport=transport, sleep=sleeps.append, **options)
    return market, sleeps


class ConstructorTest(unittest.TestCase):
    def test_accepts_and_normalises(self):
        market = DpraMarket(f"  {KEY}\n", BASE + "///")
        self.assertEqual(market.base_url, BASE)
        self.assertEqual(market.lang, "en")
        self.assertEqual(market.retries, 2)

    def test_refuses_malformed_keys_without_repeating_them(self):
        for key in ["", "dpra_123", "dpra_" + "A" * 64, "DPRA_" + "a" * 64, "dpra_" + "a" * 65, None]:
            with self.subTest(key=key), self.assertRaises(ValueError) as caught:
                DpraMarket(key, BASE)
            self.assertIn("/games/market/bots", str(caught.exception))
            if key:
                self.assertNotIn(key, str(caught.exception))

    def test_refuses_empty_base_url(self):
        for url in ["", " / "]:
            with self.assertRaises(ValueError):
                DpraMarket(KEY, url)

    def test_never_shows_the_key(self):
        market = DpraMarket(KEY, BASE)
        self.assertNotIn(KEY, repr(market))
        self.assertNotIn(KEY, str(market))


class FromEnvTest(unittest.TestCase):
    def test_reads_environment(self):
        with mock.patch.dict(os.environ, {"DPRA_API_KEY": KEY, "DPRA_URL": BASE + "/", "DPRA_LANG": "ca"}):
            market = DpraMarket.from_env()
        self.assertEqual(market.base_url, BASE)
        self.assertEqual(market.lang, "ca")

    def test_options_win(self):
        with mock.patch.dict(os.environ, {"DPRA_API_KEY": "nonsense", "DPRA_URL": "https://elsewhere.test"}):
            market = DpraMarket.from_env(api_key=KEY, base_url=BASE, lang="es")
        self.assertEqual((market.base_url, market.lang), (BASE, "es"))

    def test_says_what_is_missing(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(ValueError, "DPRA_API_KEY"):
                DpraMarket.from_env()
        with mock.patch.dict(os.environ, {"DPRA_API_KEY": KEY}, clear=True):
            with self.assertRaisesRegex(ValueError, "DPRA_URL"):
                DpraMarket.from_env()


COMPANY = {"symbol": "TLSC", "name": "Telescreen", "sector": "tech", "price": 120.5, "liquidity": 500, "max_buy": 500, "day_ago": 110, "week_ago": None}


class RequestTest(unittest.TestCase):
    CASES = [
        ("me", lambda m: m.me(), "/api/v1/me", {}, {"username": "W", "coins": 1, "key": {}}, None),
        ("market", lambda m: m.market(), "/api/v1/market", {"lang": "es"}, {"open": True, "at": "x", "companies": [COMPANY]}, None),
        ("companies", lambda m: m.companies(), "/api/v1/market", {"lang": "es"}, {"open": True, "at": "x", "companies": [COMPANY]}, [COMPANY]),
        ("company", lambda m: m.company("tl/sc"), "/api/v1/market/tl%2Fsc", {"lang": "es"}, COMPANY, None),
        ("history", lambda m: m.history("TLSC", hours=48), "/api/v1/market/TLSC/history", {"hours": "48"}, {"symbol": "TLSC", "hours": 48, "prices": []}, None),
        ("history default", lambda m: m.history("TLSC"), "/api/v1/market/TLSC/history", {}, {"symbol": "TLSC", "hours": 24, "prices": []}, None),
        ("news", lambda m: m.news(symbol="TLSC", limit=5, before=99), "/api/v1/news", {"symbol": "TLSC", "limit": "5", "before": "99", "lang": "es"}, {"news": [{"id": 1}]}, [{"id": 1}]),
        ("news default", lambda m: m.news(), "/api/v1/news", {"lang": "es"}, {"news": []}, []),
        ("portfolio", lambda m: m.portfolio(), "/api/v1/portfolio", {}, {"coins": 1, "holdings": [], "worth": 1}, None),
        ("trades", lambda m: m.trades(limit=3), "/api/v1/trades", {"limit": "3"}, {"trades": [{"id": 7}]}, [{"id": 7}]),
        ("leaderboard", lambda m: m.leaderboard(limit=2), "/api/v1/leaderboard", {"limit": "2"}, {"leaders": [{"rank": 1}]}, [{"rank": 1}]),
    ]

    def test_reads(self):
        for name, run, path, query, answer, returns in self.CASES:
            with self.subTest(name):
                transport = FakeTransport(reply({**answer, "extra_field": "ignored"}))
                market, _ = client(transport, lang="es")
                result = run(market)
                self.assertEqual(len(transport.calls), 1)
                call = transport.calls[0]
                url = urllib.parse.urlsplit(call.url)
                self.assertEqual(call.method, "GET")
                self.assertEqual(f"{url.scheme}://{url.netloc}{url.path}", BASE + path)
                self.assertEqual(dict(urllib.parse.parse_qsl(url.query)), query)
                self.assertEqual(call.headers["authorization"], f"Bearer {KEY}")
                self.assertEqual(call.headers["accept"], "application/json")
                self.assertNotIn("content-type", call.headers)
                self.assertIsNone(call.body)
                self.assertEqual(result, returns if returns is not None else {**answer, "extra_field": "ignored"})

    def test_orders(self):
        for name, run, side in [("buy", lambda m: m.buy("TLSC", 5), "buy"), ("sell", lambda m: m.sell("TLSC", 5), "sell"), ("order", lambda m: m.order("TLSC", "sell", 5), "sell")]:
            with self.subTest(name):
                answer = {"symbol": "TLSC", "side": side, "shares": 5, "coins": 610, "price": 121.71, "balance": 3390}
                transport = FakeTransport(reply(answer))
                market, _ = client(transport)
                self.assertEqual(run(market), answer)
                call = transport.calls[0]
                self.assertEqual(call.method, "POST")
                self.assertEqual(call.url, f"{BASE}/api/v1/orders")
                self.assertEqual(call.headers["content-type"], "application/json")
                self.assertEqual(json.loads(call.body), {"symbol": "TLSC", "side": side, "shares": 5})


class ErrorTest(unittest.TestCase):
    def test_error_body(self):
        market, _ = client(FakeTransport(reply({"error": "insufficient_coins", "message": "Not enough coins for this purchase."}, 409)))
        with self.assertRaises(DpraApiError) as caught:
            market.buy("TLSC", 1)
        error = caught.exception
        self.assertEqual((error.code, error.status, str(error), error.retry_after), ("insufficient_coins", 409, "Not enough coins for this purchase.", None))
        self.assertTrue(is_dpra_api_error(error, "insufficient_coins"))
        self.assertFalse(is_dpra_api_error(error, "forbidden"))

    def test_not_json_is_failed(self):
        market, _ = client(FakeTransport(HttpResponse(418, "<html>teapot</html>")))
        with self.assertRaises(DpraApiError) as caught:
            market.me()
        self.assertEqual(caught.exception.code, "failed")
        self.assertIn("GET /me", str(caught.exception))
        self.assertIn("418", str(caught.exception))
        self.assertNotIn(KEY, str(caught.exception))

    def test_retry_after(self):
        market, _ = client(FakeTransport(reply({"error": "rate_limited"}, 429, {"retry-after": "17"})), retries=0)
        with self.assertRaises(DpraApiError) as caught:
            market.me()
        self.assertEqual((caught.exception.code, caught.exception.retry_after), ("rate_limited", 17.0))

    def test_network_error_hides_key(self):
        market, _ = client(FakeTransport(OSError("connection refused")))
        with self.assertRaises(DpraApiError) as caught:
            market.buy("TLSC", 1)
        self.assertEqual((caught.exception.code, caught.exception.status), ("network", 0))
        self.assertNotIn(KEY, str(caught.exception))


class RetryTest(unittest.TestCase):
    def test_429_waits_retry_after(self):
        transport = FakeTransport(reply({"error": "rate_limited"}, 429, {"retry-after": "3"}), reply({"coins": 1, "holdings": [], "worth": 1}))
        market, sleeps = client(transport)
        self.assertEqual(market.portfolio()["coins"], 1)
        self.assertEqual(sleeps, [3.0])

    def test_429_without_header_waits_5_even_for_orders(self):
        order = {"symbol": "TLSC", "side": "buy", "shares": 1, "coins": 1, "price": 1, "balance": 1}
        transport = FakeTransport(reply({"error": "rate_limited"}, 429), reply(order))
        market, sleeps = client(transport)
        self.assertEqual(market.buy("TLSC", 1), order)
        self.assertEqual(sleeps, [5.0])

    def test_get_500_tried_retries_plus_one(self):
        transport = FakeTransport(reply({"error": "failed"}, 500))
        market, sleeps = client(transport)
        with self.assertRaises(DpraApiError):
            market.me()
        self.assertEqual(len(transport.calls), 3)
        self.assertEqual(sleeps, [1.0, 2.0])

    def test_get_502_504_not_json(self):
        for status in (502, 504):
            transport = FakeTransport(HttpResponse(status, "gateway"), reply({"news": []}))
            market, _ = client(transport)
            self.assertEqual(market.news(), [])
            self.assertEqual(len(transport.calls), 2)

    def test_get_network_error_retried(self):
        transport = FakeTransport(OSError("reset"), reply({"leaders": []}))
        market, sleeps = client(transport)
        self.assertEqual(market.leaderboard(), [])
        self.assertEqual(sleeps, [1.0])

    def test_post_500_tried_once(self):
        transport = FakeTransport(reply({"error": "failed"}, 500))
        market, _ = client(transport, retries=5)
        with self.assertRaises(DpraApiError) as caught:
            market.buy("TLSC", 1)
        self.assertEqual(caught.exception.status, 500)
        self.assertEqual(len(transport.calls), 1)

    def test_post_network_error_tried_once(self):
        transport = FakeTransport(OSError("reset"))
        market, _ = client(transport, retries=5)
        with self.assertRaises(DpraApiError) as caught:
            market.sell("TLSC", 1)
        self.assertEqual(caught.exception.code, "network")
        self.assertEqual(len(transport.calls), 1)

    def test_no_retry_for_503_and_4xx(self):
        for status, code in [(503, "market_closed"), (400, "bad_request"), (401, "unauthorized"), (403, "forbidden"), (404, "unknown_company"), (409, "not_enough_shares"), (422, "too_large")]:
            with self.subTest(code):
                transport = FakeTransport(reply({"error": code, "message": code}, status))
                market, _ = client(transport)
                with self.assertRaises(DpraApiError) as caught:
                    market.company("TLSC")
                self.assertEqual((caught.exception.code, caught.exception.status), (code, status))
                self.assertEqual(len(transport.calls), 1)


class ExtrasTest(unittest.TestCase):
    def test_all_trades_pages(self):
        page = lambda ids: reply({"trades": [{"id": i} for i in ids]})  # noqa: E731
        transport = FakeTransport(page([9, 8]), page([7, 6]), page([5]))
        market, _ = client(transport)
        self.assertEqual([t["id"] for t in market.all_trades(page_size=2)], [9, 8, 7, 6, 5])
        befores = [dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(c.url).query)).get("before") for c in transport.calls]
        self.assertEqual(befores, [None, "8", "6"])

    def test_all_news_stops_on_empty_page(self):
        transport = FakeTransport(reply({"news": [{"id": 3}, {"id": 2}]}), reply({"news": []}))
        market, _ = client(transport)
        self.assertEqual([n["id"] for n in market.all_news(page_size=2)], [3, 2])

    def test_news_since(self):
        transport = FakeTransport(reply({"news": [{"id": 12}, {"id": 11}, {"id": 10}, {"id": 9}]}))
        market, _ = client(transport)
        self.assertEqual([n["id"] for n in market.news_since(10)], [11, 12])
        self.assertEqual(len(transport.calls), 1)


if __name__ == "__main__":
    unittest.main()
