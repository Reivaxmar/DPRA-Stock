# The sandbox

`sandbox/server.mjs` is a fake copy of the site's `/api/v1` that runs on your
machine. Use it to try bots, the examples and the tutorial **without spending
real coins**, or before you have a key at all. It needs Node 18 or newer and
nothing else.

```sh
node sandbox/server.mjs
# DPRA market sandbox on http://localhost:8787 (a market minute is 60000 ms).
```

Then point any SDK at it:

```sh
export DPRA_URL=http://localhost:8787
export DPRA_API_KEY=dpra_1111111111111111111111111111111111111111111111111111111111111111
```

## What is the same as the site

- Every endpoint of the [HTTP API](http-api.md), with the same answers and
  error codes.
- **Trading costs**: the same formulas, levy, `max_buy` and rounding, so the
  SDKs' quotes match the sandbox's prices exactly.
- The **rate limit**: 60 requests a minute per key, with `Retry-After`.
- Order bodies are checked before the key, as on the site.

## What is different

- **Any well-formed key works**, and each key is its own citizen, starting
  with 10 000 coins. Keys starting with `dpra_ffff` are **read-only**. The key
  `dpra_` + 64 zeros counts as deleted and answers `unauthorized`.
- **The market is made up.** Sixteen companies with invented starting prices
  wander at random, drift back to a fair value, and get random news. It is
  not a copy of the real market.
- **Everything lives in memory** and is lost when the server stops.
- It sends no CORS headers either.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | The port to listen on. |
| `SANDBOX_MINUTE_MS` | `60000` | How long a market "minute" lasts. `5000` makes the market move every 5 seconds. |
| `SANDBOX_COINS` | `10000` | Coins each new key starts with. |
| `SANDBOX_QUIET` | – | `1` to stop logging each request. |

With a sped-up market, speed your bot up too: the examples read
`DPRA_EVERY_MS` (TypeScript, C++) or `DPRA_EVERY` (Python, seconds).

## Controls

Extra endpoints, without a key, to set up situations to test:

```sh
curl -X POST http://localhost:8787/sandbox/close                      # trading off: orders answer market_closed
curl -X POST http://localhost:8787/sandbox/open                       # trading on again
curl -X POST "http://localhost:8787/sandbox/news?symbol=TLSC&shock=-5" # news about TLSC, price −5% now
curl -X POST "http://localhost:8787/sandbox/news?shock=3"             # news about the whole market
```
