# DPRA Market SDKs

Write bots that trade on the **DPRA stock market**, in **TypeScript/JavaScript**,
**Python** or **C++**.

All three SDKs talk to the site's bot API (`/api/v1`) with an API key, and
work the same way:

- **one call per action**: `market.buy("TLSC", 5)`;
- **types** for every answer;
- **errors as exceptions**, with a code such as `insufficient_coins`;
- **safe retries**: they wait out the rate limit and retry failed reads, but
  **never send an order twice**;
- **quotes without a request**: what a trade will cost, worked out with the
  market's own formulas;
- **a bot loop** that calls your code every minute and survives errors;
- **no dependencies** (C++ uses libcurl for HTTP, which you can swap out).

```ts
import { DpraMarket, affordableShares, runBot } from "dpra-market";

const market = DpraMarket.fromEnv(); // DPRA_API_KEY and DPRA_URL

await runBot({
  client: market,
  async tick(m) {
    const { companies } = await m.market();
    const { coins } = await m.portfolio();
    const tlsc = companies.find((c) => c.symbol === "TLSC")!;
    if (tlsc.day_ago && tlsc.price < tlsc.day_ago * 0.95) {
      await m.buy("TLSC", affordableShares(tlsc, coins / 10));
    }
  },
});
```

## Where to start

| You want to… | Read |
| --- | --- |
| Write your first bot, step by step | **[The tutorial](docs/tutorial.md)** |
| Understand keys, limits, and how prices move | [Concepts](docs/concepts.md) |
| Look up a function | [TypeScript](docs/typescript.md) · [Python](docs/python.md) · [C++](docs/cpp.md) |
| Handle errors | [Errors and retries](docs/errors.md) |
| Call the HTTP API yourself | [HTTP API reference](docs/http-api.md) |
| Copy a working bot | [Examples](docs/examples.md) |
| Try bots without real coins | [The sandbox](docs/sandbox.md) |
| Run or write tests | [Testing](docs/testing.md) |

## Quick start

1. Log in to the site and open **Games → Stock market → Write a bot**
   (`/games/market/bots`). Make a key; it is shown only once.
2. Keep it in the environment, never in your code:

   ```sh
   export DPRA_API_KEY=dpra_...                # your key
   export DPRA_URL=https://dpra.example.com    # the site, without /api/v1
   ```

3. Pick a language:

   **TypeScript / JavaScript** (Node 18+, Deno, Bun)

   ```sh
   cd typescript && npm install && npm run build
   node examples/market-report.ts              # Node 23.6+; or: npx tsx examples/market-report.ts
   ```

   **Python** (3.9+, standard library only)

   ```sh
   pip install ./python
   python python/examples/market_report.py
   ```

   **C++** (C++17, CMake 3.16+, libcurl)

   ```sh
   cmake -S cpp -B build && cmake --build build
   ./build/market_report
   ```

No key yet, or want to experiment without spending real coins? Start the
[sandbox](docs/sandbox.md), a fake market that runs on your machine:

```sh
node sandbox/server.mjs
export DPRA_URL=http://localhost:8787 DPRA_API_KEY=dpra_$(printf '1%.0s' {1..64})
```

## The examples

Each language has the same bots, in `typescript/examples`, `python/examples`
and `cpp/examples`. Bots that trade only print their orders unless you set
`DPRA_LIVE=1`.

| Example | What it does |
| --- | --- |
| `market-report` | Prints your account, the day's movers, your portfolio, news and the leaderboard. |
| `random-trader` | Buys and sells random small amounts every minute, within a spending cap. |
| `mean-reversion` | Buys the company that has fallen most in a day and sells at +5% / −10%. |
| `news-trader` | Buys after good news and sells after bad news. (TypeScript, Python) |
| `discord-news` | Posts each piece of market news to a Discord channel through a webhook. |
| `discord_bot` | A Discord bot account that announces news and answers `!price`, `!market`, `!news`. (Python) |

See [docs/examples.md](docs/examples.md) for how to run each one.

## The repository

```
typescript/     the npm package dpra-market (src/, tests/, examples/)
python/         the Python package dpra-market (dpra_market/, tests/, examples/)
cpp/            the C++ library (include/, src/, tests/, examples/)
sandbox/        a local fake of the API for trying bots
testdata/       quote values from the site, shared by all three test suites
docs/           the documentation and tutorial
DESC.md         the brief the SDKs follow, with the site's own reference
```

## The limits

- **60 requests a minute** per key. The market moves once a minute, so a bot
  rarely needs more than a few.
- **5 keys** per citizen. A key is either read-only or can trade.
- **One purchase can take at most `max_buy` shares** (`floor(liquidity)`).
  Sales have no limit.
- Orders are filled at once, at the market price. There are no limit orders,
  stop losses or short sales yet.

## License

[MIT](LICENSE)
