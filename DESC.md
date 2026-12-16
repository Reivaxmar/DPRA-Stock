# The DPRA market SDK: the brief

This is the brief for **`dpra-market`**, a TypeScript library for writing bots
that trade on the DPRA stock market. The SDK lives in **its own repository**.
This file stays in the site's repository and explains:

1. [what the SDK is for](#1-what-the-sdk-is-for);
2. [how the site's side works](#2-how-the-sites-side-works): keys, limits, and
   how the market moves;
3. [the HTTP API](#3-the-http-api), every endpoint with examples;
4. [what the SDK must do](#4-what-the-sdk-must-do), method by method;
5. [how to test it](#5-testing), with values worked out by the site itself;
6. [the repository, publishing and versions](#6-the-repository-publishing-and-versions);
7. [a checklist](#7-checklist).

You can copy sections 3 and 4 into the SDK's own README and adapt them.

---

## 1. What the SDK is for

Citizens can already trade over plain HTTP from any language. The SDK makes it
easy in TypeScript and JavaScript:

- **one call per action**: `market.buy("TLSC", 5)` instead of building
  requests;
- **types** for every answer, so editors complete field names;
- **errors as exceptions** with a code, such as `insufficient_coins`;
- **safe retries**: wait out rate limits, retry failed reads, and never send
  an order twice;
- **quotes without a request**: what a trade will cost, worked out with the
  same formulas as the market;
- **a bot loop** that calls the citizen's code every minute and survives
  errors.

Goals:

- **No dependencies.** It uses only `fetch`, `URL` and `setTimeout`.
- **Works anywhere `fetch` does**: Node 18 or newer, Deno, Bun, and browsers.
  Note that the API sends no CORS headers yet, so a browser page on another
  site cannot call it (see [section 2.6](#26-what-the-api-does-not-do-yet)).
- **ESM with type declarations**, built with `tsc`.
- **Small**: a few hundred lines.

---

## 2. How the site's side works

### 2.1 Keys

A citizen logs in to the site, goes to **Games → Stock market → Write a bot**
(`/games/market/bots`), and makes a key there.

- A key looks like `dpra_` followed by 64 lowercase hex digits:
  `dpra_3f9c…` (69 characters in all). It matches
  `/^dpra_[0-9a-f]{64}$/`.
- Each key has a name and is either **read-only** or **can trade**. Only a
  key that can trade may place orders.
- The key is shown **once**, when it is made. The database keeps only its
  sha256 hash and its first 11 characters (the `prefix`, such as
  `dpra_3f9c1a`), which identify it on the page.
- A citizen may have **5 keys**, and can delete any of them at any time. A
  deleted key answers `401 unauthorized` from then on.
- A key acts only for its citizen. It sees only their portfolio and trades,
  and spends only their coins.

Every request sends the key in a header:

```
Authorization: Bearer dpra_3f9c...
```

### 2.2 The rate limit

Each key may make **60 requests a minute**. A minute is a calendar minute in
UTC (from :00 to :59 seconds), not a sliding window. The 61st request in a
minute answers `429 rate_limited`, with a `Retry-After` header giving the
seconds until the next minute. Requests the API refuses before reading the key
(a malformed order, for example) are not counted.

The market moves once a minute, so a bot never needs more than a few requests
a minute.

### 2.3 How the market moves

There are 16 companies, each with a **symbol** of 3 to 5 capital letters or
digits (`TLSC`, `PLTY`, …), a **sector**, and a **price**.

- **Every minute** the price wanders at random, and drifts back towards the
  company's hidden *fair value* (the half-life is about 6 hours). The fair
  value itself drifts back, over weeks, towards the price the company was
  listed at.
- **News** breaks now and then, about one company or about the whole market.
  It moves the price at once (the `shock`, in percent) and the fair value for
  good. The API shows the shock but not the fair value.
- **Trades move the price.** Buying pushes the price up and selling pushes it
  down (see [2.4](#24-what-a-trade-costs)). A crowd buying one company lifts
  it above its fair value, and it falls back over the following hours.
- **The market keeps moving even when closed.** Admins can close trading
  with the `market` feature switch. Reads still work, and `GET /market`
  answers `"open": false`. Orders answer `503 market_closed`.

Every market read first brings the market up to the current minute, so the
prices a bot reads are never stale.

Price history is kept **by the minute for 2 days, by the hour for 30 days,
and by the day after that**.

### 2.4 What a trade costs

Each company has a fixed **liquidity** `L`, in shares (the API gives it). For
a company at price `p`:

| | Coins | Price afterwards |
| --- | --- | --- |
| Buying `n` shares | `ceil(p × L × (e^(n/L) − 1) × 1.01)` | `p × e^(n/L)` |
| Selling `n` shares | `floor(p × L × (1 − e^(−n/L)) × 0.99)` | `max(0.01, p × e^(−n/L))` |

- The `× 1.01` and `× 0.99` are **the levy**: the Ministry of Plenty takes 1%
  of every trade.
- **One purchase can take at most `floor(L)` shares**, which moves the price
  by a factor of e. The API calls this `max_buy`. Larger purchases answer
  `422 too_large`.
- **Sales have no limit**, but each extra share sells for less.
- **Selling right after buying undoes the price move exactly**, so a round
  trip costs only the levy.
- **Coins are whole numbers.** Purchases round up and sales round down.
- **The server has the last word.** The price may move between the quote and
  the order, so treat a quote as an estimate.

The site's own copy of these formulas is `src/lib/market/quote.ts`. The
database's copy is `market_buy_for()` and `market_sell_for()` in
`supabase/migrations/0036_market_api.sql`.

### 2.5 Where it lives in the site's code

| What | Where |
| --- | --- |
| Keys, rate limit, trading for a citizen | `supabase/migrations/0036_market_api.sql` |
| The market itself (prices, news, history) | `supabase/migrations/0029_stock_market.sql`, `guide/10-stock-market.md` |
| The endpoints | `src/app/api/v1/**/route.ts` |
| Shared API code (keys, errors, names) | `src/lib/api/bot.ts`, `src/lib/api/market.ts` |
| The quote formulas | `src/lib/market/quote.ts` |
| The page where keys are made | `src/app/[locale]/games/market/bots/page.tsx`, `src/components/market/ApiKeys.tsx` |
| The API's tests | `tests/market-api.test.ts`, and "market api keys (0036)" in `tests/database.test.ts` |
| The guide for the site's admins | `guide/11-market-bots.md` |

### 2.6 What the API does not do yet

These would need work on the site first. Ask for them there.

- **CORS.** Browser pages on other sites cannot call the API.
- **Limit orders, stop losses and short selling.** Orders are filled at
  once, at the market price.
- **Push updates** (WebSockets or webhooks). Bots poll, which is fine,
  because prices change once a minute.
- **An OpenAPI description.** Section 3 is the reference for now.

---

## 3. The HTTP API

The base address is the site's, such as `https://dpra.example.com`, followed
by `/api/v1`. Every endpoint needs a key (section 2.1).

General rules:

- Answers are JSON. Numbers are JSON numbers, never strings.
- Coins are whole numbers. Prices have up to 4 decimals.
- Times are ISO 8601 strings in UTC, such as `"2026-12-16T10:00:00+00:00"`.
- Symbols may be sent in any case (`tlsc` works). Answers always use capitals.
- **Unknown fields may be added to any answer at any time.** The SDK must
  ignore fields it does not know.
- `lang` (`en`, `es` or `ca`; English by default, and anything else counts
  as English) sets the language of company names and headlines.

### `GET /me`

The key's citizen and what the key may do.

```json
{
  "username": "Winston",
  "coins": 420,
  "key": { "name": "My bot", "prefix": "dpra_3f9c1a", "can_trade": true }
}
```

### `GET /market?lang=en`

Every company, in the site's order, and whether trading is open.

```json
{
  "open": true,
  "at": "2026-12-16T10:00:12.345Z",
  "companies": [
    {
      "symbol": "TLSC",
      "name": "Telescreen Industries",
      "sector": "tech",
      "price": 120.5,
      "liquidity": 500,
      "max_buy": 500,
      "day_ago": 110,
      "week_ago": 98.2
    }
  ]
}
```

- `at` is the server's time.
- `day_ago` and `week_ago` are the prices 24 hours and 7 days ago. For a
  company younger than that, they are its first known price. They can be
  `null`.
- `sector` is one of `tech`, `consumer`, `food`, `transport`, `defence`,
  `media`, `finance` and `energy`.

### `GET /market/{symbol}?lang=en`

One company, with the same fields as above, or `404 unknown_company`.

### `GET /market/{symbol}/history?hours=24`

The company's prices over the last `hours` hours, oldest first.

```json
{
  "symbol": "TLSC",
  "hours": 24,
  "prices": [
    { "at": "2026-12-15T10:03:00+00:00", "price": 119.82 },
    { "at": "2026-12-15T10:06:00+00:00", "price": 119.9 }
  ]
}
```

- `hours` must be a whole number. It is clamped to 1–8784 (366 days), and is
  24 by default. A value that is not a whole number answers `400 bad_request`.
- **At most about 480 points.** The span is cut into equal slices, and each
  slice gives its last price. Over 24 hours that is one point every 3
  minutes.
- An unknown symbol answers `404 unknown_company`.

### `GET /news?symbol=&limit=20&before=&lang=en`

The latest news, newest first.

```json
{
  "news": [
    {
      "id": 1234,
      "kind": "ceo_affair",
      "symbol": "TLSC",
      "headline": "Telescreen Industries's chief executive resigns over a relationship with a subordinate.",
      "shock": -4.2,
      "at": "2026-12-16T09:41:00+00:00"
    }
  ]
}
```

- `symbol` keeps only that company's news. Without it, the list includes news
  about the whole market, whose `symbol` is `null`.
- `limit` is clamped to 1–100, and is 20 by default.
- `before` returns only news with a smaller `id`. To page back, pass the
  last `id` you received.
- `kind` names the kind of event; the same kind happens again and again.
- `headline` can be `null` if a kind has no text yet.
- `shock` is the immediate move of the price, in percent.
- `limit` and `before` must be whole numbers, or the answer is
  `400 bad_request`.

To follow the news, remember the highest `id` seen and ask regularly. Items
with a higher `id` are new.

### `GET /portfolio`

The citizen's coins and shares.

```json
{
  "coins": 100,
  "holdings": [
    { "symbol": "TLSC", "shares": 10, "cost": 1200.5, "price": 120, "value": 1176 }
  ],
  "worth": 1276
}
```

- `cost` is the coins paid for the shares still held, levy included. After a
  partial sale it shrinks in proportion.
- `value` is what selling all of them at once would bring in now, levy and
  price impact included (the sale formula in 2.4).
- `worth` is `coins` plus every `value`.
- Holdings are sorted by symbol.

### `GET /trades?limit=50&before=`

The citizen's own trades, from the site and from any of their keys, newest
first.

```json
{
  "trades": [
    { "id": 77, "symbol": "TLSC", "side": "sell", "shares": -2, "coins": -230, "price": 119, "at": "2026-12-16T09:50:00+00:00" }
  ]
}
```

- `shares` is negative for a sale.
- `coins` is positive when paid and negative when received, levy included.
- `price` is the price **after** the trade.
- `limit` is clamped to 1–200, and is 50 by default.
- `before` pages back, as in `/news`.

### `POST /orders`

Buys or sells at once, at the market price. Needs a key that can trade.

Request body (`Content-Type: application/json`):

```json
{ "symbol": "TLSC", "side": "buy", "shares": 5 }
```

`side` is `"buy"` or `"sell"`, and `shares` is a whole number, at least 1.

The answer:

```json
{ "symbol": "TLSC", "side": "buy", "shares": 5, "coins": 610, "price": 121.71, "balance": 3390 }
```

- `coins` is what was paid for a purchase, or received for a sale. It is
  always positive.
- `price` is the price after the trade.
- `balance` is the citizen's coins afterwards. It can be `null` if they
  could not be read.

**An order either happens completely or not at all.** No order is ever
partly filled.

The API checks the body before the key. So a malformed order answers
`400 bad_request` or `400 invalid_shares` even with a wrong key, and is not
counted against the rate limit.

### `GET /leaderboard?limit=10`

The citizens who have made the most from the market.

```json
{
  "leaders": [
    { "rank": 1, "username": "Winston", "profit": 300, "holdings": 100, "trades": 4 }
  ]
}
```

- `profit` is coins from sales, minus coins spent on purchases, plus what
  selling the shares still held would bring in now.
- `holdings` is that last part.
- `limit` is clamped to 1–50, and is 10 by default.

### Errors

Every error answers JSON:

```json
{ "error": "insufficient_coins", "message": "Not enough coins for this purchase." }
```

`message` is English, for people. **Programs must use `error`**, the code.

| `error` | Status | When | Safe to send again? |
| --- | --- | --- | --- |
| `unauthorized` | 401 | No key, a malformed key, or a deleted one. | No: the key is wrong. |
| `forbidden` | 403 | An order from a read-only key. | No. |
| `bad_request` | 400 | A malformed parameter or order body. | No. |
| `invalid_shares` | 400 | `shares` is not a whole number of at least 1. | No. |
| `unknown_company` | 404 | No company has that symbol. | No. |
| `not_found` | 404 | Reserved. | No. |
| `insufficient_coins` | 409 | Not enough coins for the purchase. | After a change. |
| `not_enough_shares` | 409 | Selling more shares than are held. | After a change. |
| `too_large` | 422 | Buying more than `max_buy` shares in one order. | With fewer shares. |
| `rate_limited` | 429 | More than 60 requests this minute. Comes with `Retry-After`. | Yes, after `Retry-After` seconds. Nothing happened. |
| `market_closed` | 503 | Trading is switched off. Reads still work. | Later. |
| `failed` | 500 | Anything else. | Reads: yes. **Orders: no** (see 4.4). |

A proxy or the host may also answer other statuses, such as 502 or 504, with
a body that is not JSON. Treat these like `failed`.

### Trying it with curl

```sh
curl -H "Authorization: Bearer $DPRA_API_KEY" "$DPRA_URL/api/v1/market"

curl -X POST -H "Authorization: Bearer $DPRA_API_KEY" -H "Content-Type: application/json" \
  -d '{"symbol":"TLSC","side":"buy","shares":1}' "$DPRA_URL/api/v1/orders"
```

---

## 4. What the SDK must do

The names below are a proposal. What matters is the behaviour.

### 4.1 The client

```ts
import { DpraMarket } from "dpra-market";

const market = new DpraMarket({
  apiKey: "dpra_...",                  // required
  baseUrl: "https://dpra.example.com", // required: the site, without /api/v1
  lang: "en",                          // optional: "en" | "es" | "ca"
  retries: 2,                          // optional: see 4.4
  fetch: customFetch,                  // optional: for tests and old runtimes
});

const fromEnvironment = DpraMarket.fromEnv(); // DPRA_API_KEY and DPRA_URL
```

The constructor must:

- **refuse a key that does not match `^dpra_[0-9a-f]{64}$`** after trimming,
  with a message pointing to `/games/market/bots`, so a typo fails at once
  rather than on the first request;
- **refuse an empty `baseUrl`**, and remove any trailing slashes from it;
- **never print or log the key**, not even in error messages.

`fromEnv()` must read `process.env` only if it exists (Deno and browsers have
none). Options passed to it override the environment.

### 4.2 Methods

One method per endpoint. Each returns the endpoint's JSON, typed. Methods
whose endpoint wraps a list in a single field return the list itself.

| Method | Endpoint | Returns |
| --- | --- | --- |
| `me()` | `GET /me` | `Me` |
| `market()` | `GET /market` | `Market`: `{ open, at, companies }` |
| `companies()` | `GET /market` | `Company[]` |
| `company(symbol)` | `GET /market/{symbol}` | `Company` |
| `history(symbol, { hours? })` | `GET /market/{symbol}/history` | `History` |
| `news({ symbol?, limit?, before? })` | `GET /news` | `NewsItem[]` |
| `portfolio()` | `GET /portfolio` | `Portfolio` |
| `trades({ limit?, before? })` | `GET /trades` | `Trade[]` |
| `leaderboard({ limit? })` | `GET /leaderboard` | `Leader[]` |
| `buy(symbol, shares)` | `POST /orders` | `OrderResult` |
| `sell(symbol, shares)` | `POST /orders` | `OrderResult` |
| `order(symbol, side, shares)` | `POST /orders` | `OrderResult` |

The rules for every method:

- **Encode path parts** with `encodeURIComponent`.
- **Leave out query parameters that are `undefined`.**
- **Send `lang`** on `market`, `company` and `news`.
- **Send `accept: application/json`** on every request.
- **Send `content-type: application/json`** only with a body.

Optional extras that would be welcome:

- `allTrades()` and `allNews()`: async iterators that page back with
  `before` until the list ends.
- `newsSince(id)`: news newer than an id.
- `waitForNextMinute()`: a promise that resolves just after the next minute
  starts, when prices have moved.

### 4.3 Types

Write the types from section 3: `Me`, `Company`, `Market`, `PricePoint`,
`History`, `NewsItem`, `Holding`, `Portfolio`, `Trade`, `Side`, `OrderResult`,
`Leader`, `Language`. Fields that can be `null` must say so (`day_ago`,
`week_ago`, `headline`, `symbol` in news, `balance`). Export them all.

### 4.4 Errors and retries

Throw one error class for every failure:

```ts
class DpraApiError extends Error {
  code: ApiErrorCode | "network"; // the API's `error`, or "network" if no answer came back
  status: number;                 // the HTTP status; 0 for "network"
  retryAfter: number | null;      // seconds, from Retry-After, for rate_limited
}
```

Building the error:

- If the body is not JSON, or has no `error` field, use the code `failed`
  and a message naming the method, path and status.
- Use the API's `message` when there is one.

Retrying, up to `retries` extra attempts (2 by default):

| What happened | Reads (GET) | Orders (POST) |
| --- | --- | --- |
| `429 rate_limited` | Wait `Retry-After` seconds (5 if missing), then retry. | **The same**: the server refused before doing anything. |
| 500, 502 or 504, or a body that is not JSON | Wait 1 s, 2 s, 4 s and so on, then retry. | **Never retry.** Throw. |
| Network error (`fetch` throws) | Wait 1 s, 2 s, 4 s and so on, then retry. | **Never retry.** Throw `network`. |
| `503 market_closed` | Not retried. | Not retried. |
| Any other 4xx | Not retried. | Not retried. |

**Why orders are never retried:** a 500 or a lost connection can happen
*after* the database has made the trade. Sending the order again could buy
twice. A bot that wants to check can call `trades({ limit: 5 })` and look for
it.

### 4.5 Quotes

Pure functions, with no request, that copy section 2.4 exactly:

```ts
buyQuote(company: { price: number; liquidity: number }, shares: number): Quote | null
sellQuote(company: { price: number; liquidity: number }, shares: number): Quote | null
affordableShares(company: { price: number; liquidity: number }, coins: number): number
const LEVY = 0.01;

type Quote = { shares: number; coins: number; after: number };
```

They take any object with `price` and `liquidity`, so a `Company` from the
API works as it is. They:

- **return `null` for shares that are not a whole number of at least 1**, and
  `buyQuote` also for more than `liquidity`;
- **use `Math.expm1` and `Math.log1p`** where the formulas have `e^x − 1` and
  `ln(1 + x)`, for precision, as the site does;
- **round coins up for purchases and down for sales**;
- **make `affordableShares(company, coins)` the largest `n` with
  `buyQuote(company, n).coins ≤ coins`**, and at most `floor(liquidity)`.

The site computes it this way:

```ts
if (coins <= 0) return 0;
let n = Math.min(Math.floor(L), Math.floor(L * Math.log1p(coins / (p * L * 1.01))));
while (n > 0 && buyQuote(company, n).coins > coins) n -= 1;
return Math.max(0, n);
```

[Section 5.2](#52-quote-values-from-the-site) has values to test against.

### 4.6 The bot loop

```ts
await runBot({
  client: market,
  tick: async (market, turn) => { /* look, decide, trade */ },
  every: 60_000,       // ms between the starts of two turns; 60 000 by default
  turns: undefined,    // stop after this many turns; never by default
  signal: controller.signal, // stop when aborted
  onError: (error, turn) => { /* return "stop" to stop */ },
});
```

The loop must behave like this:

- **The first turn runs at once.** Each next turn starts `every` ms after the
  previous one *started*, or at once if the previous turn took longer.
- **One turn at a time.** Turns never overlap.
- **An error in a turn does not stop the loop.** By default the error is
  logged with `console.error` and the loop goes on. It stops on
  `unauthorized`, because a deleted key will never work again.
- **`onError` returning `"stop"` ends the loop.**
- **The loop ends after `turns` turns, with no wait after the last one.**
- **When `signal` is aborted, the loop ends at once**, even mid-wait. A turn
  already running is allowed to finish.
- **`runBot` resolves when the loop ends.**

### 4.7 Documentation for the SDK's README

The README should cover:

- install;
- getting a key (section 2.1);
- keeping the key in environment variables;
- an example for every method;
- quotes;
- `runBot`;
- errors and retries;
- the limits (60 requests a minute, 5 keys, `max_buy`);
- a link to this API reference.

And an example bot in `examples/`. A simple one is a mean-reversion bot: buy
the company furthest below its price a day ago, with a tenth of the coins
(`affordableShares`); sell a holding once its `value` is 5% above its `cost`
or 10% below; run every 5 minutes.

---

## 5. Testing

### 5.1 Unit tests, with a fake `fetch`

Pass a fake through the `fetch` option, and use fake timers for waits. At
least:

- **The key:** the constructor refuses a malformed key and an empty
  `baseUrl`, and the key never appears in any error message.
- **Requests:** each method calls the right method, path and query, with
  `Authorization: Bearer …`. `undefined` parameters are left out. Symbols are
  encoded.
- **Answers:** each method returns the JSON, or the list inside it.
- **Errors:**
  - an error body becomes a `DpraApiError` with its `code`, `status` and
    `message`;
  - a body that is not JSON becomes `failed`;
  - `retryAfter` is read from the header.
- **Retries:**
  - `429` waits for `Retry-After`, then succeeds;
  - a `GET` that gets a 500 is tried `retries + 1` times in all;
  - **a `POST` that gets a 500, or a network error, is tried exactly once**;
  - `503` and other 4xx are not retried.
- **`runBot`:** it runs the first turn at once and the next ones `every` ms
  apart, survives a failing turn, stops on `unauthorized`, after `turns`
  turns, and when aborted.

### 5.2 Quote values from the site

These were computed with the site's `src/lib/market/quote.ts`. The SDK must
give the same results. Compare `coins` exactly and `after` to 9 decimals.

| price | liquidity | shares | `buyQuote` coins / after | `sellQuote` coins / after | coins | `affordableShares` |
| --- | --- | --- | --- | --- | --- | --- |
| 120 | 500 | 10 | 1225 / 122.4241608032107 | 1176 / 117.62384079681063 | 500 | 4 |
| 120 | 500 | 500 | 104128 / 326.1938194150854 | 37547 / 44.14553294057308 | 100000 | 487 |
| 120 | 500 | 501 | `null` | 37591 / 44.057330106926514 | 0 | 0 |
| 9 | 1666.6667 | 1 | 10 / 9.005401620215984 | 8 / 8.994601619783984 | 9 | 0 |
| 9 | 1666.6667 | 2000 | `null` | 10377 / 2.710747972267768 | 1000 | 106 |
| 0.5 | 300 | 3000 | `null` | 148 / 0.01 | 50 | 85 |
| 42 | 595.2381 | 37 | 1620 / 44.69356885532544 | 1491 / 39.46876575710762 | 1234 | 28 |
| 30 | 1666.6667 | 1 | 31 / 30.01800540071995 | 29 / 29.982005399279945 | 0 | 0 |

Also check the edge cases:

- `buyQuote` and `sellQuote` return `null` for 0, −1 and 1.5 shares;
- `affordableShares` is 0 for 0 or negative coins.

If the site's formulas ever change, the site's `guide/11-market-bots.md`
asks for this table to be updated.

### 5.3 Contract tests against a real site

A few tests that call a running site catch any drift between the SDK and the
API. Keep them out of the normal run, so CI can skip them without
credentials:

- run them only when `DPRA_URL` and `DPRA_TEST_KEY` are set, with a
  separate script such as `npm run test:live`;
- use a **read-only** key, for a citizen made for testing. That way the
  tests can never spend coins.

They should:

- call every read method, and check the shape of each answer: the fields of
  section 3 exist, with the right types;
- check that `buy("TLSC", 1)` with the read-only key throws `forbidden`;
- check that an unknown symbol throws `unknown_company`;
- check that a key that is not one throws `unauthorized`. Use a well-formed
  random key, such as `dpra_` and 64 zeros.

Mind the rate limit: keep a whole run under 60 requests.

The site can be run locally (see the site's `guide/04-running-locally.md`)
with a Supabase project, and keys made on its `/games/market/bots`.

### 5.4 CI

On every push:

- type-check;
- lint;
- run the unit tests;
- build;
- check that `dist/` has `.js` and `.d.ts` files, and that
  `node -e "import('./dist/index.js')"` works in plain Node.

The last check catches ESM imports without the `.js` extension: they work in
bundlers but fail in Node. Use `"module": "NodeNext"` in `tsconfig.json`, and
write imports between the SDK's own files as `./client.js`.

---

## 6. The repository, publishing and versions

### Layout

```
dpra-market/
├── src/
│   ├── index.ts      exports everything public
│   ├── client.ts     DpraMarket: requests, retries
│   ├── errors.ts     DpraApiError, ApiErrorCode
│   ├── types.ts      the answers' types
│   ├── quote.ts      buyQuote, sellQuote, affordableShares, LEVY
│   └── bot.ts        runBot
├── tests/            unit tests (vitest), and live/ for 5.3
├── examples/
│   └── mean-reversion.ts
├── package.json
├── tsconfig.json
├── README.md
├── CHANGELOG.md
└── LICENSE
```

### `package.json`

The parts that matter:

```json
{
  "name": "dpra-market",
  "version": "0.1.0",
  "type": "module",
  "exports": { ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" } },
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "files": ["dist", "README.md"],
  "engines": { "node": ">=18" },
  "sideEffects": false,
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "test": "vitest run",
    "test:live": "vitest run tests/live",
    "prepublishOnly": "npm run build"
  }
}
```

Development tools (`typescript`, `vitest`) go in `devDependencies`. There must
be no `dependencies`.

### Publishing

Before publishing:

- check that the name `dpra-market` is free on npm, or use a scope you own,
  such as `@your-name/dpra-market`;
- publish with `npm publish`, adding `--access public` for a scoped name.

Then, on the site:

- set `SDK_URL` in `src/app/[locale]/games/market/bots/page.tsx` to the
  repository's address. The bots page then shows the SDK example and its
  link;
- check that the import line in that page's example matches the published
  name.

### Versions

The SDK's version follows [semver](https://semver.org) and is separate from
the API's.

- `0.x` while the API is new: anything may change.
- **One SDK release talks to one API version** (`/api/v1`). If the site ever
  adds `/api/v2`, that is a new major version of the SDK.
- The site adds fields to `/api/v1` without notice, which is why the SDK
  must ignore unknown fields. New fields only need a minor release of the
  SDK to appear in its types.
- Keep a `CHANGELOG.md`.

### Other languages

The API is plain HTTP, so a Python SDK would follow this same brief. Python
needs no dependencies either: use `urllib.request` and `json`. If you write
one, keep both SDKs in one repository (`typescript/`, `python/`) that shares
the quote values of 5.2, or give each its own repository.

---

## 7. Checklist

- [ ] Repository with the layout of section 6, a license, and CI (5.4)
- [ ] `DpraMarket` with every method of 4.2, `fromEnv()`, and key checks (4.1)
- [ ] Types for every answer (4.3)
- [ ] `DpraApiError` and the retry rules: **orders are never retried after a
      500 or a network error** (4.4)
- [ ] `buyQuote`, `sellQuote`, `affordableShares` and `LEVY`, matching the
      table in 5.2 (4.5)
- [ ] `runBot` with the behaviour of 4.6
- [ ] Unit tests (5.1) and live contract tests (5.3)
- [ ] README (4.7) and an example bot
- [ ] Published to npm (6)
- [ ] On the site: `SDK_URL` set on the bots page, and its import line
      matching the published name
