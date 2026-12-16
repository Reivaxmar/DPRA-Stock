"""Prints a one-off report: who you are, the day's movers, your portfolio, the
latest news and the leaderboard. Places no orders; a read-only key is enough.

    DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com python examples/market_report.py
"""

from dpra_market import DpraMarket, sell_quote


def pct(start, end):
    return f"{end / start - 1:+7.1%}" if start else "      –"


market = DpraMarket.from_env()
me = market.me()
answer = market.market()
portfolio = market.portfolio()
news = market.news(limit=5)
leaders = market.leaderboard(limit=5)

print(f"{me['username']} · {me['coins']} coins · key \"{me['key']['name']}\" ({'can trade' if me['key']['can_trade'] else 'read-only'})")
print(f"Market {'open' if answer['open'] else 'CLOSED'} at {answer['at']}\n")
print("Symbol    Price     Day    Week  Name")
companies = sorted(answer["companies"], key=lambda c: c["price"] / c["day_ago"] if c["day_ago"] else 1, reverse=True)
for c in companies:
    print(f"{c['symbol']:6} {c['price']:8.2f} {pct(c['day_ago'], c['price'])} {pct(c['week_ago'], c['price'])}  {c['name']}")

print(f"\nPortfolio: {portfolio['coins']} coins + holdings = {portfolio['worth']}")
by_symbol = {c["symbol"]: c for c in companies}
for h in portfolio["holdings"]:
    one = sell_quote(by_symbol[h["symbol"]], 1) if h["symbol"] in by_symbol else None
    print(f"  {h['symbol']:6} {h['shares']:5} shares, cost {h['cost']:.0f}, value {h['value']}" + (f" (one sells for {one.coins})" if one else ""))

print("\nNews:")
for n in news:
    print(f"  {n['at'][:16]} {(n['symbol'] or 'ALL'):5} {n['shock']:+5.1f}%  {n['headline'] or n['kind']}")

print("\nLeaderboard:")
for leader in leaders:
    print(f"  {leader['rank']}. {leader['username']:16} {leader['profit']} profit over {leader['trades']} trades")
