"""A random trader: every minute it flips a coin, picks a random company, and
buys or sells a random, small number of shares. A way to see the SDK work,
not a way to get rich: every trade pays the 1% levy.

Safety rails:
  - orders are only printed unless DPRA_LIVE=1;
  - it never spends more than DPRA_MAX_SPEND coins per trade (100 by default);
  - it stops after DPRA_TURNS turns (30 by default), or on Ctrl+C.

    DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com python examples/random_trader.py
"""

import os
import random

from dpra_market import DpraMarket, affordable_shares, buy_quote, run_bot, sell_quote

LIVE = os.environ.get("DPRA_LIVE") == "1"
MAX_SPEND = float(os.environ.get("DPRA_MAX_SPEND", 100))
TURNS = int(os.environ.get("DPRA_TURNS", 30))


def tick(market: DpraMarket, turn: int) -> None:
    answer = market.market()
    portfolio = market.portfolio()
    if not answer["open"]:
        print(f"Turn {turn}: the market is closed.")
        return
    companies = {c["symbol"]: c for c in answer["companies"]}

    if portfolio["holdings"] and random.random() < 0.5:
        holding = random.choice(portfolio["holdings"])
        shares = random.randint(1, holding["shares"])
        quote = sell_quote(companies[holding["symbol"]], shares)
        print(f"Turn {turn}: sell {shares} {holding['symbol']}, expecting {quote.coins} coins")
        if LIVE:
            print("  ->", market.sell(holding["symbol"], shares))
        return

    company = random.choice(answer["companies"])
    most = affordable_shares(company, min(MAX_SPEND, portfolio["coins"]))
    if most < 1:
        print(f"Turn {turn}: cannot afford {company['symbol']} at {company['price']}")
        return
    shares = random.randint(1, most)
    quote = buy_quote(company, shares)
    print(f"Turn {turn}: buy {shares} {company['symbol']}, expecting to pay {quote.coins} coins")
    if LIVE:
        print("  ->", market.buy(company["symbol"], shares))


if __name__ == "__main__":
    market = DpraMarket.from_env()
    print(f"Random trader: {TURNS} turns, at most {MAX_SPEND:g} coins a trade" + ("" if LIVE else " (dry run: set DPRA_LIVE=1 to trade)"))
    run_bot(market, tick, every=float(os.environ.get("DPRA_EVERY", 60)), turns=TURNS)
    final = market.portfolio()
    print(f"Done. {final['coins']} coins, worth {final['worth']}.")
