# Tutorial: your first trading bot

This tutorial takes you from nothing to a bot that trades on its own every
minute, then shows how to follow the news and post it to Discord. It takes
about half an hour.

Each step shows **JavaScript**, **Python** and **C++**. Pick one language and
follow it; the three SDKs work the same way. The JavaScript is plain modern
JavaScript, so it also works as TypeScript.

1. [Get a key, or start the sandbox](#1-get-a-key-or-start-the-sandbox)
2. [Install the SDK](#2-install-the-sdk)
3. [Hello, market](#3-hello-market)
4. [What would a trade cost?](#4-what-would-a-trade-cost)
5. [Your first trade](#5-your-first-trade)
6. [When things go wrong](#6-when-things-go-wrong)
7. [A bot that runs every minute](#7-a-bot-that-runs-every-minute)
8. [A real strategy: buy the dip](#8-a-real-strategy-buy-the-dip)
9. [Following the news](#9-following-the-news)
10. [Posting the news to Discord](#10-posting-the-news-to-discord)
11. [Testing your bot without a server](#11-testing-your-bot-without-a-server)
12. [Running it for real](#12-running-it-for-real)

---

## 1. Get a key, or start the sandbox

A bot acts for you through an **API key**.

1. Log in to the site and open **Games → Stock market → Write a bot**
   (`/games/market/bots`).
2. Make a key. Give it a name ("tutorial") and switch **trading on**, so it
   can buy and sell.
3. Copy it at once: it is shown only once. It looks like `dpra_` followed by
   64 hex digits.

Never paste the key into your code. Put it in the environment instead:

```sh
export DPRA_API_KEY=dpra_3f9c...           # your key
export DPRA_URL=https://dpra.example.com   # the site's address, without /api/v1
```

(On Windows PowerShell: `$env:DPRA_API_KEY = "dpra_..."`.)

**Want to practise without spending real coins?** This repository has a
[sandbox](sandbox.md): a fake market that runs on your machine, with the same
API and trading costs. You need Node 18 or newer:

```sh
node sandbox/server.mjs     # leave it running in its own terminal
```

Then, in the terminal where you run your bot:

```sh
export DPRA_URL=http://localhost:8787
export DPRA_API_KEY=dpra_1111111111111111111111111111111111111111111111111111111111111111
```

Any well-formed key works in the sandbox, and each one starts with 10 000
coins. Everything below works the same against the sandbox and the real site.

## 2. Install the SDK

Clone this repository, then:

**JavaScript / TypeScript** (Node 18+)

```sh
cd DPRA-Stock/typescript
npm install && npm run build
mkdir ~/my-bot && cd ~/my-bot && npm init -y && npm pkg set type=module
npm install ~/path/to/DPRA-Stock/typescript
```

**Python** (3.9+)

```sh
pip install ./DPRA-Stock/python
```

**C++** (C++17, CMake, libcurl: see [Build and install](cpp.md#build-and-install))

Make a folder for your bot with this `CMakeLists.txt`:

```cmake
cmake_minimum_required(VERSION 3.16)
project(my_bot CXX)
set(DPRA_MARKET_BUILD_EXAMPLES OFF)
set(DPRA_MARKET_BUILD_TESTS OFF)
add_subdirectory(path/to/DPRA-Stock/cpp dpra_market)
add_executable(hello hello.cpp)
target_link_libraries(hello PRIVATE dpra_market::dpra_market)
```

Build with `cmake -S . -B build && cmake --build build`, then run `./build/hello`.

## 3. Hello, market

The first program says who you are and lists the companies and their prices.

**JavaScript** (`hello.mjs`, run with `node hello.mjs`)

```js
import { DpraMarket } from "dpra-market";

const market = DpraMarket.fromEnv(); // reads DPRA_API_KEY and DPRA_URL

const me = await market.me();
console.log(`Hello, ${me.username}. You have ${me.coins} coins.`);

const { open, companies } = await market.market();
console.log(`The market is ${open ? "open" : "closed"}.`);
for (const c of companies) {
  console.log(`${c.symbol.padEnd(5)} ${c.price.toFixed(2).padStart(8)}  ${c.name}`);
}
```

**Python** (`hello.py`)

```python
from dpra_market import DpraMarket

market = DpraMarket.from_env()  # reads DPRA_API_KEY and DPRA_URL

me = market.me()
print(f"Hello, {me['username']}. You have {me['coins']} coins.")

answer = market.market()
print(f"The market is {'open' if answer['open'] else 'closed'}.")
for c in answer["companies"]:
    print(f"{c['symbol']:5} {c['price']:8.2f}  {c['name']}")
```

**C++** (`hello.cpp`)

```cpp
#include <cstdio>
#include "dpra_market/dpra_market.hpp"

int main() {
  auto market = dpra::DpraMarket::from_env();  // reads DPRA_API_KEY and DPRA_URL

  auto me = market.me();
  std::printf("Hello, %s. You have %lld coins.\n", me.username.c_str(), me.coins);

  auto snapshot = market.market();
  std::printf("The market is %s.\n", snapshot.open ? "open" : "closed");
  for (const auto& c : snapshot.companies) {
    std::printf("%-5s %8.2f  %s\n", c.symbol.c_str(), c.price, c.name.c_str());
  }
}
```

You should see something like:

```
Hello, Winston. You have 10000 coins.
The market is open.
TLSC    120.50  Telescreen Industries
SPKW     64.12  Speakwrite Systems
...
```

If you get `unauthorized`, the key is wrong or was deleted. If the client
refuses to start, it tells you what is missing from the environment.

Each company also has `day_ago` and `week_ago`, its prices 24 hours and 7
days ago. Try printing how much each one has moved today:
`(c.price / c.day_ago - 1) * 100`.

## 4. What would a trade cost?

Buying is not just `shares × price`. Two things add to it:

- **Your purchase moves the price.** Each share you buy costs a little more
  than the last. How much depends on the company's `liquidity`: buying
  `liquidity` shares at once nearly triples the price.
- **The levy.** The Ministry of Plenty takes 1% of every trade.

You don't need to work this out yourself: the SDK has **quotes**, worked out
with the market's own formulas and with no request.

**JavaScript**

```js
import { DpraMarket, buyQuote, sellQuote, affordableShares } from "dpra-market";

const market = DpraMarket.fromEnv();
const tlsc = await market.company("TLSC");

const buy = buyQuote(tlsc, 10);
console.log(`10 TLSC cost ${buy.coins} coins and lift the price to ${buy.after.toFixed(2)}.`);

const sell = sellQuote(tlsc, 10);
console.log(`Selling 10 would bring in ${sell.coins} coins.`);

const { coins } = await market.portfolio();
console.log(`With ${coins} coins you could buy ${affordableShares(tlsc, coins)} TLSC in one order.`);
```

**Python**

```python
from dpra_market import DpraMarket, buy_quote, sell_quote, affordable_shares

market = DpraMarket.from_env()
tlsc = market.company("TLSC")

buy = buy_quote(tlsc, 10)
print(f"10 TLSC cost {buy.coins} coins and lift the price to {buy.after:.2f}.")
print(f"Selling 10 would bring in {sell_quote(tlsc, 10).coins} coins.")

coins = market.portfolio()["coins"]
print(f"With {coins} coins you could buy {affordable_shares(tlsc, coins)} TLSC in one order.")
```

**C++**

```cpp
auto tlsc = market.company("TLSC");
auto buy = dpra::buy_quote(tlsc, 10);
std::printf("10 TLSC cost %lld coins and lift the price to %.2f.\n", buy->coins, buy->after);
std::printf("With %lld coins you could buy %lld TLSC.\n", coins, dpra::affordable_shares(tlsc, coins));
```

Notice that buying 10 and selling them straight away loses about 2%: that is
the levy, twice. A bot that trades back and forth slowly pays it all away,
so trade only when you expect a move bigger than that.

A quote is `null` / `None` / empty when the order is impossible: fewer than 1
share, a fraction of a share, or a purchase bigger than `max_buy`.

## 5. Your first trade

Now buy one share, look at your portfolio, and sell it again.

**JavaScript**

```js
import { DpraMarket } from "dpra-market";

const market = DpraMarket.fromEnv();

const bought = await market.buy("TLSC", 1);
console.log(`Bought 1 TLSC for ${bought.coins} coins. ${bought.balance} coins left.`);

const { holdings, worth } = await market.portfolio();
for (const h of holdings) {
  console.log(`${h.symbol}: ${h.shares} shares, paid ${h.cost}, worth ${h.value} now`);
}
console.log(`Total worth: ${worth}`);

const sold = await market.sell("TLSC", 1);
console.log(`Sold it for ${sold.coins} coins.`);
```

**Python**

```python
from dpra_market import DpraMarket

market = DpraMarket.from_env()

bought = market.buy("TLSC", 1)
print(f"Bought 1 TLSC for {bought['coins']} coins. {bought['balance']} coins left.")

portfolio = market.portfolio()
for h in portfolio["holdings"]:
    print(f"{h['symbol']}: {h['shares']} shares, paid {h['cost']}, worth {h['value']} now")
print(f"Total worth: {portfolio['worth']}")

sold = market.sell("TLSC", 1)
print(f"Sold it for {sold['coins']} coins.")
```

**C++**

```cpp
auto bought = market.buy("TLSC", 1);
std::printf("Bought 1 TLSC for %lld coins.\n", bought.coins);

for (const auto& h : market.portfolio().holdings) {
  std::printf("%s: %lld shares, paid %.0f, worth %lld now\n", h.symbol.c_str(), h.shares, h.cost, h.value);
}

auto sold = market.sell("TLSC", 1);
std::printf("Sold it for %lld coins.\n", sold.coins);
```

In the portfolio, `cost` is what you paid for the shares you still hold and
`value` is what selling them right now would bring in. So `value / cost − 1`
is your gain or loss if you sold now. Right after buying it is about −2%:
the levy again.

An order happens completely or not at all. If your key is read-only, you get
`forbidden`: make a key with trading switched on.

## 6. When things go wrong

Every failure throws **one** kind of error, with a `code` you can test. Here
we try to buy far too much:

**JavaScript**

```js
import { DpraMarket, isDpraApiError } from "dpra-market";

const market = DpraMarket.fromEnv();
try {
  await market.buy("TLSC", 400);
} catch (error) {
  if (isDpraApiError(error, "insufficient_coins")) console.log("Not enough coins.");
  else if (isDpraApiError(error, "too_large")) console.log("More than one order may take.");
  else if (isDpraApiError(error, "market_closed")) console.log("Trading is closed right now.");
  else throw error;
}
```

**Python**

```python
from dpra_market import DpraMarket, DpraApiError

market = DpraMarket.from_env()
try:
    market.buy("TLSC", 400)
except DpraApiError as error:
    if error.code == "insufficient_coins":
        print("Not enough coins.")
    elif error.code == "too_large":
        print("More than one order may take.")
    elif error.code == "market_closed":
        print("Trading is closed right now.")
    else:
        raise
```

**C++**

```cpp
try {
  market.buy("TLSC", 400);
} catch (const dpra::ApiError& error) {
  if (error.code == "insufficient_coins") std::puts("Not enough coins.");
  else if (error.code == "too_large") std::puts("More than one order may take.");
  else throw;
}
```

Some errors you never see, because the SDK handles them:

- **Too many requests.** A key may make 60 requests a minute. When it goes
  over, the SDK waits until the next minute and tries again.
- **The server hiccups.** If a *read* fails with a server error or a dropped
  connection, the SDK waits 1 s, then 2 s, and tries again.

But **an order is never sent twice.** If the server fails or the connection
drops after you sent an order, the order may have happened. So the SDK throws
`failed` or `network`, and it is up to you to check your latest trades.
[Errors and retries](errors.md) explains why and lists every code.

## 7. A bot that runs every minute

Prices change once a minute, so a bot is a function called every minute:
look at the market, decide, trade. The SDK's **bot loop** does the calling,
and keeps going when a turn fails.

Here is the smallest useful bot. It prints your worth every minute, for five
minutes:

**JavaScript**

```js
import { DpraMarket, runBot } from "dpra-market";

const market = DpraMarket.fromEnv();

await runBot({
  client: market,
  every: 60_000, // milliseconds
  turns: 5,
  async tick(m, turn) {
    const { coins, worth } = await m.portfolio();
    console.log(`Turn ${turn}: ${coins} coins, worth ${worth}`);
  },
});
console.log("Done.");
```

**Python**

```python
from dpra_market import DpraMarket, run_bot

def tick(market, turn):
    p = market.portfolio()
    print(f"Turn {turn}: {p['coins']} coins, worth {p['worth']}")

run_bot(DpraMarket.from_env(), tick, every=60, turns=5)  # every is in seconds
print("Done.")
```

**C++**

```cpp
dpra::BotOptions options;
options.every = std::chrono::minutes(1);
options.turns = 5;
dpra::run_bot(market, [](dpra::DpraMarket& m, int turn) {
  auto p = m.portfolio();
  std::printf("Turn %d: %lld coins, worth %lld\n", turn, p.coins, p.worth);
}, options);
```

What the loop guarantees:

- the first turn runs **at once**, the next ones every `every`;
- turns **never overlap**, even if one is slow;
- if a turn throws, the error is logged and **the next turn runs as usual**,
  except when the key is no longer valid (`unauthorized`), which stops the bot;
- leave out `turns` to run forever.

**Stopping cleanly with Ctrl+C.** In Python, Ctrl+C just works. In
JavaScript, pass an `AbortSignal`; in C++, a `StopSignal`:

```js
const controller = new AbortController();
process.on("SIGINT", () => controller.abort());
await runBot({ client: market, tick, signal: controller.signal });
```

```cpp
static dpra::StopSignal stop;
std::signal(SIGINT, [](int) { stop.request_stop(); });
options.stop = &stop;
```

The bot finishes the turn it is in, then stops at once.

## 8. A real strategy: buy the dip

Prices wander, but each company has a hidden *fair value* that its price
drifts back to over a few hours. So a company that has fallen a lot since
yesterday may well climb back. That is **mean reversion**.

The plan, every 5 minutes:

1. **Sell** any holding that is up 5% on what you paid (take the profit) or
   down 10% (cut the loss).
2. Find the company that has **fallen most since yesterday**.
3. **Buy** it with a tenth of your coins.

And one safety rail: the bot only *prints* its orders, unless you set
`DPRA_LIVE=1`. Always try a new bot like this first.

**JavaScript** (`dip.mjs`)

```js
import { DpraMarket, affordableShares, runBot } from "dpra-market";

const live = process.env.DPRA_LIVE === "1";
const market = DpraMarket.fromEnv();
const controller = new AbortController();
process.on("SIGINT", () => controller.abort());

await runBot({
  client: market,
  every: 5 * 60_000,
  signal: controller.signal,
  async tick(m, turn) {
    const [{ open, companies }, portfolio] = await Promise.all([m.market(), m.portfolio()]);
    console.log(`Turn ${turn}: worth ${portfolio.worth}`);
    if (!open) return;

    // 1. Take profits and cut losses.
    for (const h of portfolio.holdings) {
      const change = h.value / h.cost - 1;
      if (change >= 0.05 || change <= -0.1) {
        console.log(`  sell ${h.shares} ${h.symbol} (${(change * 100).toFixed(1)}%)`);
        if (live) await m.sell(h.symbol, h.shares);
      }
    }

    // 2. The company that has fallen most since yesterday.
    const fallen = companies
      .filter((c) => c.day_ago)
      .sort((a, b) => a.price / a.day_ago - b.price / b.day_ago)[0];
    if (!fallen || fallen.price >= fallen.day_ago) return;

    // 3. Buy it with a tenth of the coins.
    const shares = affordableShares(fallen, portfolio.coins / 10);
    if (shares < 1) return;
    console.log(`  buy ${shares} ${fallen.symbol} at ${fallen.price}`);
    if (live) await m.buy(fallen.symbol, shares);
  },
});
```

**Python** (`dip.py`)

```python
import os
from dpra_market import DpraMarket, affordable_shares, run_bot

LIVE = os.environ.get("DPRA_LIVE") == "1"

def tick(m, turn):
    answer, portfolio = m.market(), m.portfolio()
    print(f"Turn {turn}: worth {portfolio['worth']}")
    if not answer["open"]:
        return

    # 1. Take profits and cut losses.
    for h in portfolio["holdings"]:
        change = h["value"] / h["cost"] - 1
        if change >= 0.05 or change <= -0.10:
            print(f"  sell {h['shares']} {h['symbol']} ({change:+.1%})")
            if LIVE:
                m.sell(h["symbol"], h["shares"])

    # 2. The company that has fallen most since yesterday.
    candidates = [c for c in answer["companies"] if c["day_ago"]]
    fallen = min(candidates, key=lambda c: c["price"] / c["day_ago"], default=None)
    if not fallen or fallen["price"] >= fallen["day_ago"]:
        return

    # 3. Buy it with a tenth of the coins.
    shares = affordable_shares(fallen, portfolio["coins"] / 10)
    if shares >= 1:
        print(f"  buy {shares} {fallen['symbol']} at {fallen['price']}")
        if LIVE:
            m.buy(fallen["symbol"], shares)

run_bot(DpraMarket.from_env(), tick, every=5 * 60)
```

The C++ version is [`cpp/examples/mean_reversion.cpp`](../cpp/examples/mean_reversion.cpp).

Run it in the sandbox first, with time sped up so a "minute" lasts 5
seconds:

```sh
SANDBOX_MINUTE_MS=5000 node sandbox/server.mjs
```

Watch what it would do for a while. When you're happy, run it with
`DPRA_LIVE=1`.

Ideas to make it your own:

- only buy when the fall is bigger than 3%, to beat the levy;
- use `history(symbol, { hours: 48 })` to compare with a 2-day average
  instead of yesterday's price;
- never put more than a quarter of your worth into one company.

## 9. Following the news

News moves prices at once: the `shock` says by how much, in percent. To catch
news as it breaks, remember the newest `id` you have seen, and every minute
ask for anything newer with `newsSince` / `news_since`. It returns the items
oldest first, so you handle them in order.

**JavaScript**

```js
import { DpraMarket, runBot } from "dpra-market";

const market = DpraMarket.fromEnv();
let lastId = (await market.news({ limit: 1 }))[0]?.id ?? 0;

await runBot({
  client: market,
  async tick(m) {
    for (const item of await m.newsSince(lastId)) {
      const sign = item.shock > 0 ? "+" : "";
      console.log(`${item.symbol ?? "MARKET"} ${sign}${item.shock}%: ${item.headline ?? item.kind}`);
      lastId = item.id;
    }
  },
});
```

**Python**

```python
from dpra_market import DpraMarket, run_bot

market = DpraMarket.from_env()
latest = market.news(limit=1)
last_id = latest[0]["id"] if latest else 0

def tick(m, turn):
    global last_id
    for item in m.news_since(last_id):
        print(f"{item['symbol'] or 'MARKET'} {item['shock']:+}%: {item['headline'] or item['kind']}")
        last_id = item["id"]

run_bot(market, tick)
```

In the sandbox you can make news break whenever you like:

```sh
curl -X POST "http://localhost:8787/sandbox/news?symbol=TLSC&shock=-5"
```

Set `DPRA_LANG=es` or `ca` to get headlines in Spanish or Catalan.

## 10. Posting the news to Discord

The easiest way to post to a Discord channel is a **webhook**: no bot account
and no library, just an HTTP request.

1. In Discord, open the channel's settings → **Integrations** → **Webhooks**
   → **New Webhook**, and copy its URL.
2. `export DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/...`
3. In the news bot above, send each item to the webhook instead of printing it:

**JavaScript**

```js
async function post(item) {
  await fetch(process.env.DISCORD_WEBHOOK_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "DPRA Market",
      content: `${item.shock > 0 ? "📈" : "📉"} **${item.symbol ?? "MARKET"}** ${item.shock}% — ${item.headline ?? item.kind}`,
    }),
  });
}
```

**Python**

```python
import json, os, urllib.request

def post(item):
    text = f"{'📈' if item['shock'] > 0 else '📉'} **{item['symbol'] or 'MARKET'}** {item['shock']:+}% — {item['headline'] or item['kind']}"
    body = json.dumps({"username": "DPRA Market", "content": text}).encode()
    request = urllib.request.Request(os.environ["DISCORD_WEBHOOK_URL"], data=body,
                                     headers={"content-type": "application/json", "user-agent": "dpra-bot"})
    urllib.request.urlopen(request).close()
```

A read-only key is enough for this bot, and safer: it can never trade.

The finished versions, with coloured cards, batching, and Discord's own rate
limit handled, are the `discord-news` examples in each language. For a bot
that also answers commands such as `!price TLSC`, see
[`python/examples/discord_bot.py`](../python/examples/discord_bot.py).

## 11. Testing your bot without a server

The client takes a fake HTTP function, so you can test your bot's decisions
without any server at all.

**JavaScript** (with any test runner)

```js
import { DpraMarket } from "dpra-market";

const answers = {
  "/api/v1/portfolio": { coins: 1000, holdings: [], worth: 1000 },
};
const fakeFetch = async (url) => {
  const body = answers[new URL(url).pathname];
  return new Response(JSON.stringify(body ?? { error: "not_found" }), { status: body ? 200 : 404 });
};

const market = new DpraMarket({ apiKey: "dpra_" + "0".repeat(64), baseUrl: "https://test", fetch: fakeFetch });
console.assert((await market.portfolio()).coins === 1000);
```

**Python**

```python
import json
from dpra_market import DpraMarket, HttpResponse

def fake(request):
    return HttpResponse(200, json.dumps({"coins": 1000, "holdings": [], "worth": 1000}))

market = DpraMarket("dpra_" + "0" * 64, "https://test", transport=fake)
assert market.portfolio()["coins"] == 1000
```

In C++, set `Options::transport` the same way. A good habit is to write your
strategy as a function that takes the market data and returns the orders it
wants, and to test that function directly. Then the bot's `tick` only fetches,
calls it, and places the orders.

## 12. Running it for real

A few things to check before you leave a bot running:

- **Use the right key.** Give each bot its own key, so you can delete one
  without stopping the others. Watching bots get read-only keys.
- **Mind the rate limit.** 60 requests a minute per key. A bot that reads
  the market and its portfolio once a minute uses 2.
- **Cap your spending.** Never let one turn spend all your coins: the
  examples spend a tenth, or a fixed maximum.
- **Keep it running.** Run the bot on a computer or server that stays on,
  under something that restarts it if it crashes:

  ```sh
  nohup node dip.mjs > dip.log 2>&1 &                 # simplest
  pm2 start dip.mjs --name dip                        # Node, with pm2
  systemd-run --user --unit dip python3 dip.py        # Linux, with systemd
  ```

- **Watch the logs.** Every failed turn is logged. If you see `forbidden`,
  the key is read-only; `unauthorized`, it was deleted (the bot stops by
  itself).
- **Remember the market can close.** `market().open` is `false` and orders
  answer `market_closed`; your bot should just wait.

## Where next

- The [examples](examples.md): a random trader, mean reversion, a news
  trader, Discord bots and a market report, in every language.
- The reference for [JavaScript/TypeScript](typescript.md), [Python](python.md)
  or [C++](cpp.md), with every function.
- [Concepts](concepts.md): how prices move and exactly what trades cost.
- The [HTTP API](http-api.md), if you want to write a bot in another language.
