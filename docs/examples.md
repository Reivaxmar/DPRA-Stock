# Examples

Every example reads `DPRA_API_KEY` and `DPRA_URL` from the environment.
Examples that trade **only print their orders** unless you set `DPRA_LIVE=1`,
so you can watch what a bot would do before you let it. Try them against the
[sandbox](sandbox.md) first.

| Example | TypeScript | Python | C++ | Key needed |
| --- | --- | --- | --- | --- |
| [Market report](#market-report) | `market-report.ts` | `market_report.py` | `market_report.cpp` | read-only |
| [Random trader](#random-trader) | `random-trader.ts` | `random_trader.py` | `random_trader.cpp` | can trade |
| [Mean reversion](#mean-reversion) | `mean-reversion.ts` | `mean_reversion.py` | `mean_reversion.cpp` | can trade |
| [News trader](#news-trader) | `news-trader.ts` | `news_trader.py` | – | can trade |
| [Discord news (webhook)](#discord-news-webhook) | `discord-news.ts` | `discord_news.py` | `discord_news.cpp` | read-only |
| [Discord bot](#discord-bot) | – | `discord_bot.py` | – | read-only |

They live in `typescript/examples/`, `python/examples/` and `cpp/examples/`.

## Running them

**TypeScript.** Build the package once; the examples import it by its name.

```sh
cd typescript
npm install && npm run build
node examples/market-report.ts           # Node 23.6 or newer runs TypeScript directly
node --experimental-strip-types examples/market-report.ts   # Node 22.6 – 23.5
npx tsx examples/market-report.ts        # any Node 18+
```

**Python.**

```sh
pip install ./python                     # or: export PYTHONPATH=python
python python/examples/market_report.py
```

**C++.** The examples are built with the library.

```sh
cmake -S cpp -B build && cmake --build build
./build/market_report
```

## Settings

| Variable | Used by | Meaning |
| --- | --- | --- |
| `DPRA_API_KEY`, `DPRA_URL` | all | Your key and the site's address. |
| `DPRA_LANG` | all | `en`, `es` or `ca`, for names and headlines. |
| `DPRA_LIVE` | trading bots | `1` to really place orders. Anything else: print them only. |
| `DPRA_EVERY_MS` (TS, C++) / `DPRA_EVERY` (Python, seconds) | bots | How often a turn runs. Handy with a sped-up sandbox. |
| `DPRA_TURNS` | random trader | How many turns before it stops (30). |
| `DPRA_MAX_SPEND` | random trader | The most coins one purchase may cost (100). |
| `DPRA_MIN_SHOCK` | news trader | The smallest shock, in percent, it reacts to (3). |
| `DISCORD_WEBHOOK_URL` | Discord news | The channel webhook to post to. |
| `DPRA_NEWS_BACKFILL` | Discord news (TS, Python) | Also post the latest N items at start (0). |
| `DISCORD_TOKEN`, `DISCORD_CHANNEL_ID` | Discord bot | The bot account's token and the channel to announce in. |

Stop any bot with **Ctrl+C**: it finishes the turn it is in and exits.

---

## Market report

Prints, once: your username and coins, whether the key can trade, every
company sorted by its move over the day (with the day and week changes), your
holdings, the latest five news items and the top five of the leaderboard. It
makes five requests and never trades, so it is a good first test of a key.

```
Winston · 10000 coins · key "tutorial" (can trade)
Market open at 2026-12-16T10:00:12.345Z

Symbol  Price      Day     Week  Name
PIGS     93.60   21.6%   21.6%  Animal Farm Holdings
TLSC    123.12    2.6%    2.6%  Telescreen Industries
...
```

## Random trader

Every minute, flips a coin: either sells a random number of shares of a random
holding, or buys a random number of shares of a random company. It never spends
more than `DPRA_MAX_SPEND` coins on one purchase, and stops after `DPRA_TURNS`
turns, then prints how much it is worth.

It is not a strategy: every trade pays the 1% levy, so it slowly loses money.
It shows the SDK's pieces working together (`market`, `portfolio`,
`affordableShares`, `buyQuote`/`sellQuote`, `buy`, `sell`, `runBot` with
`turns`), and makes a handy load test for the sandbox.

```sh
DPRA_LIVE=1 DPRA_TURNS=10 node examples/random-trader.ts
```

## Mean reversion

The strategy from section 4.7 of the brief and step 8 of the
[tutorial](tutorial.md#8-a-real-strategy-buy-the-dip). Every 5 minutes it:

1. sells any holding whose `value` is 5% above its `cost` (takes the profit)
   or 10% below it (cuts the loss);
2. finds the company furthest below its price a day ago;
3. buys it with a tenth of its coins (`affordableShares(company, coins / 10)`).

It works because prices drift back towards a hidden fair value, with a
half-life of about 6 hours. Refused orders (`insufficient_coins`,
`market_closed`…) are reported and the bot carries on.

## News trader

Waits for each minute to turn (`waitForNextMinute`), reads the news since the
last item it saw (`newsSince`), and:

- after **good news** about a company (shock of at least `DPRA_MIN_SHOCK`%),
  buys a twentieth of its coins' worth;
- after **bad news** about a company it holds, sells all of it.

It bets that news moves the fair value for good, so the price does not drift
all the way back.

## Discord news (webhook)

Posts each new piece of market news to a Discord channel, as a coloured card:
green for good news, red for bad, with the company's name, the shock, the
headline and the price now.

It uses a **webhook**, so it needs no Discord library or bot account:

1. In Discord, open the channel's settings → **Integrations** → **Webhooks**
   → **New Webhook**. Copy its URL.
2. Run it:

   ```sh
   DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/... node examples/discord-news.ts
   ```

It starts from the newest item, so restarting it does not repost old news.
Several items in one minute go in one message (up to 10 cards each), and it
waits out Discord's own rate limit. In C++ it sends the webhook request with
the SDK's `dpra::curl_transport`, so it needs nothing beyond the library.

A read-only key is enough, and safer.

## Discord bot

`python/examples/discord_bot.py` is a real Discord bot account (with
[discord.py](https://discordpy.readthedocs.io/)) that:

- announces each new piece of news in one channel, every minute;
- answers `!price TLSC` (the price and its change over a day), `!market` (the
  five biggest movers) and `!news` (the latest five headlines).

Setting it up:

1. `pip install discord.py`
2. At <https://discord.com/developers/applications>, make an application, add
   a bot, copy its token, and switch on the **Message Content** intent.
3. Invite it to your server with the "Send Messages" permission
   (OAuth2 → URL Generator → `bot` scope).
4. Copy the announcement channel's ID (Discord settings → Advanced →
   Developer Mode, then right-click the channel → Copy Channel ID).
5. Run it:

   ```sh
   DISCORD_TOKEN=... DISCORD_CHANNEL_ID=123456789012345678 python python/examples/discord_bot.py
   ```

The SDK is synchronous, so the bot calls it through `asyncio.to_thread` to
keep Discord responsive. The bot never trades: give it a read-only key.
