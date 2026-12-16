"""Posts market news to a Discord channel as it breaks, through a webhook.

No Discord library or bot account needed: in Discord, open the channel's
settings -> Integrations -> Webhooks -> New Webhook, and copy its URL.
A read-only DPRA key is enough.

    DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com \\
    DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/... \\
    python examples/discord_news.py

Optional: DPRA_LANG=es|ca, and DPRA_NEWS_BACKFILL=3 to post the latest 3 items at start.
For a bot that also answers commands, see discord_bot.py.
"""

import json
import os
import time
import urllib.error
import urllib.request

from dpra_market import DpraMarket, run_bot

WEBHOOK = os.environ.get("DISCORD_WEBHOOK_URL")
BACKFILL = int(os.environ.get("DPRA_NEWS_BACKFILL", 0))


def post(payload: dict) -> None:
    """Sends one message to the webhook, waiting out Discord's rate limit."""
    for _ in range(3):
        request = urllib.request.Request(
            WEBHOOK,
            data=json.dumps(payload).encode(),
            headers={"content-type": "application/json", "user-agent": "dpra-market-example"},
            method="POST",
        )
        try:
            urllib.request.urlopen(request, timeout=30).close()
            return
        except urllib.error.HTTPError as error:
            if error.code != 429:
                raise RuntimeError(f"Discord answered {error.code}: {error.read().decode()}") from error
            time.sleep(json.loads(error.read() or b"{}").get("retry_after", 2))


def embed(item: dict, companies: dict) -> dict:
    company = companies.get(item["symbol"]) if item["symbol"] else None
    arrow = "📈" if item["shock"] > 0 else "📉" if item["shock"] < 0 else "📰"
    who = f"{company['name']} ({company['symbol']})" if company else "The whole market"
    return {
        "title": f"{arrow} {who} {item['shock']:+.1f}%",
        "description": item["headline"] or item["kind"].replace("_", " "),
        "color": 0x2E8B57 if item["shock"] > 0 else 0xC0392B if item["shock"] < 0 else 0x7F8C8D,
        "fields": [{"name": "Price now", "value": str(company["price"]), "inline": True}] if company else [],
        "timestamp": item["at"],
        "footer": {"text": f"DPRA market · {item['kind']}"},
    }


def main() -> None:
    if not WEBHOOK:
        raise SystemExit("Set DISCORD_WEBHOOK_URL to a Discord webhook's URL.")
    market = DpraMarket.from_env()

    # Start from the newest item, so a restart does not repost old news.
    latest = market.news(limit=max(1, BACKFILL))
    last_id = (latest[-1]["id"] - 1 if latest else 0) if BACKFILL else (latest[0]["id"] if latest else 0)
    print(f"Watching news after #{last_id}. Ctrl+C to stop.")

    def tick(m: DpraMarket, _turn: int) -> None:
        nonlocal last_id
        fresh = m.news_since(last_id)
        if not fresh:
            return
        companies = {c["symbol"]: c for c in m.companies()}
        for start in range(0, len(fresh), 10):  # Discord takes up to 10 embeds per message.
            batch = fresh[start : start + 10]
            post({"username": "DPRA Market", "embeds": [embed(item, companies) for item in batch]})
            last_id = batch[-1]["id"]
        print(f"Posted {len(fresh)} item(s); last #{last_id}.")

    run_bot(market, tick, every=float(os.environ.get("DPRA_EVERY", 60)))


if __name__ == "__main__":
    main()
