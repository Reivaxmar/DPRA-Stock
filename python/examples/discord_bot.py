"""A Discord bot that announces market news in a channel and answers commands.

Unlike discord_news.py (a webhook), this is a real bot account, so it can
also reply:

    !price TLSC      a company's price and its change over a day
    !market          the five biggest movers of the day
    !news            the latest five headlines

It needs discord.py (``pip install discord.py``) and a bot from
https://discord.com/developers/applications, with the "Message Content"
intent switched on and invited to your server with permission to send
messages. A read-only DPRA key is enough: this bot never trades.

    DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com \\
    DISCORD_TOKEN=... DISCORD_CHANNEL_ID=123456789012345678 \\
    python examples/discord_bot.py
"""

import asyncio
import os

import discord  # pip install discord.py

from dpra_market import DpraApiError, DpraMarket

TOKEN = os.environ["DISCORD_TOKEN"]
CHANNEL_ID = int(os.environ["DISCORD_CHANNEL_ID"])

market = DpraMarket.from_env()
intents = discord.Intents.default()
intents.message_content = True
bot = discord.Client(intents=intents)


def change(company: dict) -> str:
    if not company["day_ago"]:
        return "–"
    return f"{company['price'] / company['day_ago'] - 1:+.1%}"


async def watch_news() -> None:
    """Every minute, posts any news newer than the last item seen."""
    channel = bot.get_channel(CHANNEL_ID) or await bot.fetch_channel(CHANNEL_ID)
    # The SDK is synchronous, so it runs in a thread to keep Discord responsive.
    latest = await asyncio.to_thread(market.news, limit=1)
    last_id = latest[0]["id"] if latest else 0
    while True:
        await asyncio.sleep(60)
        try:
            fresh = await asyncio.to_thread(market.news_since, last_id)
        except DpraApiError as error:
            print(f"Could not read the news: {error.code}")
            if error.code == "unauthorized":
                return
            continue
        for item in fresh:
            arrow = "📈" if item["shock"] > 0 else "📉"
            who = item["symbol"] or "MARKET"
            await channel.send(f"{arrow} **{who}** {item['shock']:+.1f}% — {item['headline'] or item['kind']}")
            last_id = item["id"]


@bot.event
async def on_ready() -> None:
    print(f"Logged in as {bot.user}; announcing news in channel {CHANNEL_ID}.")
    bot.loop.create_task(watch_news())


@bot.event
async def on_message(message: discord.Message) -> None:
    if message.author.bot or not message.content.startswith("!"):
        return
    command, *args = message.content[1:].split()
    try:
        if command == "price" and args:
            c = await asyncio.to_thread(market.company, args[0])
            await message.reply(f"**{c['symbol']}** {c['name']}: {c['price']} ({change(c)} in a day)")
        elif command == "market":
            companies = await asyncio.to_thread(market.companies)
            movers = sorted(companies, key=lambda c: abs(c["price"] / c["day_ago"] - 1) if c["day_ago"] else 0, reverse=True)[:5]
            await message.reply("\n".join(f"`{c['symbol']:5}` {c['price']:>9.2f}  {change(c)}" for c in movers))
        elif command == "news":
            items = await asyncio.to_thread(market.news, limit=5)
            await message.reply("\n".join(f"{n['symbol'] or 'ALL'}: {n['headline'] or n['kind']} ({n['shock']:+.1f}%)" for n in items) or "No news yet.")
    except DpraApiError as error:
        await message.reply("No company has that symbol." if error.code == "unknown_company" else f"The market API said: {error.code}")


bot.run(TOKEN)
