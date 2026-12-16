"""A mean-reversion bot (DESC.md 4.7).

Every 5 minutes:
  - sell any holding whose value is 5% above its cost or 10% below it;
  - buy the company furthest below its price a day ago, with a tenth of the coins.

Orders are only printed unless DPRA_LIVE=1.

    DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com python examples/mean_reversion.py
"""

import os

from dpra_market import DpraMarket, affordable_shares, is_dpra_api_error, run_bot

LIVE = os.environ.get("DPRA_LIVE") == "1"


def tick(market: DpraMarket, turn: int) -> None:
    answer = market.market()
    portfolio = market.portfolio()
    print(f"\nTurn {turn}: {portfolio['coins']} coins, worth {portfolio['worth']}")
    if not answer["open"]:
        print("The market is closed; waiting.")
        return

    for holding in portfolio["holdings"]:
        change = holding["value"] / holding["cost"] - 1
        if change >= 0.05 or change <= -0.10:
            print(f"Sell {holding['shares']} {holding['symbol']} ({change:+.1%} against cost)")
            if LIVE:
                market.sell(holding["symbol"], holding["shares"])

    fallen = sorted(
        ((c["price"] / c["day_ago"] - 1, c) for c in answer["companies"] if c["day_ago"]),
        key=lambda pair: pair[0],
    )
    if not fallen or fallen[0][0] >= 0:
        print("Nothing is below yesterday's price.")
        return
    change, company = fallen[0]
    shares = affordable_shares(company, portfolio["coins"] / 10)
    if shares < 1:
        print(f"A tenth of the coins cannot buy one {company['symbol']}.")
        return
    print(f"Buy {shares} {company['symbol']} at {company['price']} ({change:+.1%} in a day)")
    if LIVE:
        result = market.buy(company["symbol"], shares)
        print(f"Paid {result['coins']}; {result['balance']} coins left.")


def on_error(error: BaseException, turn: int) -> None:
    if is_dpra_api_error(error, "insufficient_coins", "not_enough_shares", "too_large", "market_closed"):
        print(f"Order refused: {error.code}")  # type: ignore[attr-defined]
    else:
        print(f"Turn {turn} failed: {error!r}")


if __name__ == "__main__":
    market = DpraMarket.from_env()
    print(f"Mean reversion on {market.base_url}" + ("" if LIVE else " (dry run: set DPRA_LIVE=1 to trade)"))
    run_bot(market, tick, every=float(os.environ.get("DPRA_EVERY", 300)), on_error=on_error)
