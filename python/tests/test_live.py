"""Contract tests against a running site (DESC.md 5.3).

Skipped unless DPRA_URL and DPRA_TEST_KEY are set. Use a READ-ONLY key for a
citizen made for testing, so they can never spend coins. About 12 requests.

    DPRA_URL=https://dpra.example.com DPRA_TEST_KEY=dpra_... python -m unittest tests.test_live
"""

import os
import re
import unittest
from datetime import datetime

from dpra_market import DpraApiError, DpraMarket

URL = os.environ.get("DPRA_URL")
KEY = os.environ.get("DPRA_TEST_KEY")


def is_time(value):
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
        return True
    except (AttributeError, ValueError):
        return False


@unittest.skipUnless(URL and KEY, "set DPRA_URL and DPRA_TEST_KEY to run the live tests")
class LiveTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.market = DpraMarket(KEY, URL)

    def test_me(self):
        me = self.market.me()
        self.assertIsInstance(me["username"], str)
        self.assertIsInstance(me["coins"], int)
        self.assertRegex(me["key"]["prefix"], r"^dpra_[0-9a-f]{6}$")
        self.assertFalse(me["key"]["can_trade"], "the test key must be read-only")

    def test_market_company_history(self):
        answer = self.market.market()
        self.assertIsInstance(answer["open"], bool)
        self.assertTrue(is_time(answer["at"]))
        for c in answer["companies"]:
            self.assertRegex(c["symbol"], r"^[A-Z0-9]{3,5}$")
            self.assertIn(c["sector"], ["tech", "consumer", "food", "transport", "defence", "media", "finance", "energy"])
            self.assertIsInstance(c["price"], (int, float))
            self.assertEqual(c["max_buy"], int(c["liquidity"] // 1))
            self.assertTrue(c["day_ago"] is None or isinstance(c["day_ago"], (int, float)))
        symbol = answer["companies"][0]["symbol"]
        self.assertEqual(self.market.company(symbol.lower())["symbol"], symbol)
        history = self.market.history(symbol, hours=2)
        self.assertEqual((history["symbol"], history["hours"]), (symbol, 2))
        for point in history["prices"]:
            self.assertTrue(is_time(point["at"]))

    def test_news(self):
        for item in self.market.news(limit=5):
            self.assertIsInstance(item["id"], int)
            self.assertTrue(item["symbol"] is None or re.match(r"^[A-Z0-9]{3,5}$", item["symbol"]))
            self.assertIsInstance(item["shock"], (int, float))

    def test_portfolio_trades_leaderboard(self):
        portfolio = self.market.portfolio()
        self.assertEqual(portfolio["worth"], portfolio["coins"] + sum(h["value"] for h in portfolio["holdings"]))
        for trade in self.market.trades(limit=5):
            self.assertIn(trade["side"], ("buy", "sell"))
        for i, leader in enumerate(self.market.leaderboard(limit=3)):
            self.assertEqual(leader["rank"], i + 1)

    def test_read_only_key_cannot_buy(self):
        with self.assertRaises(DpraApiError) as caught:
            self.market.buy("TLSC", 1)
        self.assertEqual(caught.exception.code, "forbidden")

    def test_unknown_company(self):
        with self.assertRaises(DpraApiError) as caught:
            self.market.company("ZZZZZ")
        self.assertEqual(caught.exception.code, "unknown_company")

    def test_unknown_key(self):
        with self.assertRaises(DpraApiError) as caught:
            DpraMarket("dpra_" + "0" * 64, URL).me()
        self.assertEqual((caught.exception.code, caught.exception.status), ("unauthorized", 401))


if __name__ == "__main__":
    unittest.main()
