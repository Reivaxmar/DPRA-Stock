import json
import unittest
from pathlib import Path

from dpra_market import LEVY, Quote, affordable_shares, buy_quote, max_buy, sell_quote

TABLE = json.loads((Path(__file__).resolve().parents[2] / "testdata" / "quotes.json").read_text())


class QuoteTableTest(unittest.TestCase):
    """The values of DESC.md 5.2, computed by the site."""

    def test_table(self):
        for case in TABLE["cases"]:
            company = {"price": case["price"], "liquidity": case["liquidity"]}
            with self.subTest(case=case):
                buy = buy_quote(company, case["shares"])
                if case["buy"] is None:
                    self.assertIsNone(buy)
                else:
                    self.assertEqual(buy.coins, case["buy"]["coins"])
                    self.assertAlmostEqual(buy.after, case["buy"]["after"], places=9)
                    self.assertEqual(buy.shares, case["shares"])
                sell = sell_quote(company, case["shares"])
                self.assertEqual(sell.coins, case["sell"]["coins"])
                self.assertAlmostEqual(sell.after, case["sell"]["after"], places=9)
                self.assertEqual(affordable_shares(company, case["coins"]), case["affordable"])

    def test_invalid_shares(self):
        company = {"price": 10, "liquidity": 100}
        for shares in TABLE["invalidShares"] + [True, "3", None]:
            with self.subTest(shares=shares):
                self.assertIsNone(buy_quote(company, shares))
                self.assertIsNone(sell_quote(company, shares))

    def test_whole_floats_count(self):
        self.assertEqual(buy_quote({"price": 10, "liquidity": 100}, 2.0).shares, 2)

    def test_no_coins(self):
        for coins in TABLE["nonPositiveCoins"]:
            self.assertEqual(affordable_shares({"price": 10, "liquidity": 100}, coins), 0)

    def test_limits(self):
        self.assertEqual(affordable_shares({"price": 1, "liquidity": 50.5}, 1e12), 50)
        self.assertEqual(max_buy({"price": 1, "liquidity": 50.5}), 50)

    def test_largest_affordable(self):
        company = {"price": 37.25, "liquidity": 812.5}
        for coins in (1, 50, 999, 12345, 80000):
            n = affordable_shares(company, coins)
            if n > 0:
                self.assertLessEqual(buy_quote(company, n).coins, coins)
            if n < max_buy(company):
                self.assertGreater(buy_quote(company, n + 1).coins, coins)

    def test_objects_with_attributes(self):
        class Thing:
            price = 120
            liquidity = 500

        self.assertEqual(buy_quote(Thing(), 10), Quote(10, 1225, buy_quote(Thing(), 10).after))
        self.assertEqual(LEVY, 0.01)


if __name__ == "__main__":
    unittest.main()
