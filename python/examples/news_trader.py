"""Trades on the news: buys a little of a company right after good news (a
shock of at least DPRA_MIN_SHOCK percent, 3 by default), and sells all of it
right after bad news.

Orders are only printed unless DPRA_LIVE=1.

    DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com python examples/news_trader.py
"""

import os
import threading

from dpra_market import DpraMarket, affordable_shares, run_bot

LIVE = os.environ.get("DPRA_LIVE") == "1"
MIN_SHOCK = float(os.environ.get("DPRA_MIN_SHOCK", 3))


def main() -> None:
    market = DpraMarket.from_env()
    stop = threading.Event()
    latest = market.news(limit=1)
    last_id = latest[0]["id"] if latest else 0
    print(f"Waiting for news after #{last_id}" + ("" if LIVE else " (dry run: set DPRA_LIVE=1 to trade)"))

    def tick(m: DpraMarket, _turn: int) -> None:
        nonlocal last_id
        m.wait_for_next_minute(stop=stop)  # news breaks when the minute turns
        fresh = m.news_since(last_id)
        if not fresh:
            return
        last_id = fresh[-1]["id"]
        portfolio = m.portfolio()
        held = {h["symbol"]: h for h in portfolio["holdings"]}
        for item in fresh:
            print(f"#{item['id']} {item['symbol'] or 'MARKET'} {item['shock']:+}%: {item['headline'] or item['kind']}")
            symbol = item["symbol"]
            if not symbol:
                continue
            if item["shock"] <= -MIN_SHOCK and symbol in held:
                print(f"  sell all {held[symbol]['shares']} {symbol}")
                if LIVE:
                    m.sell(symbol, held[symbol]["shares"])
            elif item["shock"] >= MIN_SHOCK:
                company = m.company(symbol)
                shares = affordable_shares(company, portfolio["coins"] / 20)
                if shares >= 1:
                    print(f"  buy {shares} {symbol} at {company['price']}")
                    if LIVE:
                        m.buy(symbol, shares)

    run_bot(market, tick, every=0, stop=stop)


if __name__ == "__main__":
    main()
