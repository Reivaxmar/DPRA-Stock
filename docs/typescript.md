# TypeScript / JavaScript reference

The `dpra-market` package. ESM with type declarations, no dependencies. Runs
anywhere `fetch` does: Node 18 or newer, Deno, Bun. (Browsers too, but the API
sends no CORS headers yet, so a page on another site cannot call it.)

- [Install](#install)
- [`DpraMarket`](#dpramarket): [constructor](#new-dpramarketoptions), [`fromEnv`](#dpramarketfromenvoptions)
- Reads: [`me`](#me), [`market`](#market), [`companies`](#companies), [`company`](#companysymbol), [`history`](#historysymbol-hours-), [`news`](#news-symbol-limit-before-), [`portfolio`](#portfolio), [`trades`](#trades-limit-before-), [`leaderboard`](#leaderboard-limit-)
- Orders: [`buy`](#buysymbol-shares), [`sell`](#sellsymbol-shares), [`order`](#ordersymbol-side-shares)
- Extras: [`allTrades`](#alltrades-pagesize-), [`allNews`](#allnews-symbol-pagesize-), [`newsSince`](#newssinceid-symbol-max-), [`waitForNextMinute`](#waitfornextminute-margin-signal-)
- Quotes: [`buyQuote`](#buyquotecompany-shares), [`sellQuote`](#sellquotecompany-shares), [`affordableShares`](#affordablesharescompany-coins), [`maxBuy`](#maxbuycompany), [`LEVY`](#levy)
- [`runBot`](#runbotoptions)
- [Errors](#errors): [`DpraApiError`](#dpraapierror), [`isDpraApiError`](#isdpraapierrorerror-codes)
- [Types](#types)

## Install

From this repository:

```sh
cd typescript
npm install
npm run build        # compiles src/ to dist/
```

Then use it from another project with `npm install /path/to/DPRA-Stock/typescript`,
or, once it is published, `npm install dpra-market`.

```ts
import { DpraMarket, runBot, affordableShares } from "dpra-market";
```

Everything public is exported from the package's root, types included.

## `DpraMarket`

The client. One instance per key; it holds no state besides its options, so
you can share it freely.

### `new DpraMarket(options)`

```ts
const market = new DpraMarket({
  apiKey: "dpra_...",                  // required
  baseUrl: "https://dpra.example.com", // required: the site, without /api/v1
  lang: "en",                          // optional: "en" | "es" | "ca"
  retries: 2,                          // optional: extra attempts, see docs/errors.md
  timeout: 30_000,                     // optional: ms before a request gives up; 0 for none
  fetch: customFetch,                  // optional: for tests, proxies, old runtimes
});
```

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `apiKey` | `string` | — | A key from `/games/market/bots`. Trimmed, then must match `^dpra_[0-9a-f]{64}$`. |
| `baseUrl` | `string` | — | The site's address. Trailing slashes are removed. |
| `lang` | `Language` | `"en"` | The language of company names and headlines. |
| `retries` | `number` | `2` | Extra attempts after a failure that is safe to retry. |
| `timeout` | `number` | `30000` | Milliseconds before a request counts as a network error. |
| `fetch` | `(url, init) => Promise<Response>` | `globalThis.fetch` | The function that sends requests. |

Throws `TypeError` for a malformed key (with a message pointing to
`/games/market/bots`, never repeating the key), an empty `baseUrl`, or a
negative `retries`.

The key is kept in a private field: it does not show in `console.log`,
`JSON.stringify` or `String(market)`.

Read-only properties: `baseUrl`, `lang`, `retries`, `timeout`.

### `DpraMarket.fromEnv(options?)`

```ts
const market = DpraMarket.fromEnv();
const spanish = DpraMarket.fromEnv({ lang: "es", retries: 0 });
```

Builds a client from the environment: `DPRA_API_KEY`, `DPRA_URL`, and
optionally `DPRA_LANG`. Options passed in win over the environment. It reads
`process.env` only where it exists (Node and Bun; not browsers), and throws a
`TypeError` naming the missing variable.

---

### `me()`

`GET /me` → `Promise<Me>`. Who the key belongs to, their coins, and the key's
name, prefix and whether it can trade.

```ts
const me = await market.me();
console.log(`${me.username} has ${me.coins} coins; this key ${me.key.can_trade ? "can" : "cannot"} trade.`);
```

### `market()`

`GET /market` → `Promise<Market>`: `{ open, at, companies }`. Every company in
the site's order, whether trading is open, and the server's time.

```ts
const { open, companies } = await market.market();
if (!open) console.log("Trading is closed; prices still move.");
for (const c of companies) console.log(c.symbol, c.price);
```

### `companies()`

`GET /market` → `Promise<Company[]>`. The same request as `market()`, returning
only the companies.

```ts
const cheapest = (await market.companies()).sort((a, b) => a.price - b.price)[0];
```

### `company(symbol)`

`GET /market/{symbol}` → `Promise<Company>`. One company. The symbol may be in
any case, and is URL-encoded. Throws `unknown_company` if there is none.

```ts
const tlsc = await market.company("tlsc");
```

### `history(symbol, { hours? })`

`GET /market/{symbol}/history` → `Promise<History>`: `{ symbol, hours, prices }`.
Prices over the last `hours` hours (24 by default; clamped to 1–8784),
oldest first, at most about 480 points.

```ts
const { prices } = await market.history("TLSC", { hours: 24 * 7 });
const average = prices.reduce((sum, p) => sum + p.price, 0) / prices.length;
```

### `news({ symbol?, limit?, before? })`

`GET /news` → `Promise<NewsItem[]>`. The latest news, newest first.

| Option | Meaning |
| --- | --- |
| `symbol` | Only that company's news (and none about the whole market). |
| `limit` | How many; 1–100, 20 by default. |
| `before` | Only items with a smaller `id`: pass the last `id` you got to page back. |

```ts
const items = await market.news({ symbol: "TLSC", limit: 5 });
for (const n of items) console.log(`${n.shock > 0 ? "+" : ""}${n.shock}% ${n.headline ?? n.kind}`);
```

### `portfolio()`

`GET /portfolio` → `Promise<Portfolio>`: `{ coins, holdings, worth }`.

```ts
const { coins, holdings, worth } = await market.portfolio();
for (const h of holdings) console.log(h.symbol, h.shares, `${((h.value / h.cost - 1) * 100).toFixed(1)}%`);
```

### `trades({ limit?, before? })`

`GET /trades` → `Promise<Trade[]>`. Your own trades, newest first. `limit` is
1–200 (50 by default); `before` pages back as in `news`.

```ts
const [last] = await market.trades({ limit: 1 });
```

### `leaderboard({ limit? })`

`GET /leaderboard` → `Promise<Leader[]>`. The citizens who have made the most.
`limit` is 1–50, 10 by default.

```ts
for (const l of await market.leaderboard({ limit: 3 })) console.log(l.rank, l.username, l.profit);
```

---

### `buy(symbol, shares)`

`POST /orders` with `side: "buy"` → `Promise<OrderResult>`. Buys at once, at
the market price. Needs a key that can trade. **Never retried** after a 500 or
a network error.

```ts
const result = await market.buy("TLSC", 5);
console.log(`Paid ${result.coins}; the price is now ${result.price}; ${result.balance} coins left.`);
```

### `sell(symbol, shares)`

`POST /orders` with `side: "sell"` → `Promise<OrderResult>`. `result.coins` is
what you received.

```ts
const { holdings } = await market.portfolio();
for (const h of holdings) await market.sell(h.symbol, h.shares); // sell everything
```

### `order(symbol, side, shares)`

`POST /orders` → `Promise<OrderResult>`. `buy` and `sell` call this; use it
when the side is a variable.

```ts
await market.order("TLSC", wantMore ? "buy" : "sell", 3);
```

---

### `allTrades({ pageSize? })`

An async iterator over **every** trade, newest first. It pages back with
`before` until the list ends; `pageSize` is 200 by default. Each page is one
request, so mind the rate limit on long histories.

```ts
let spent = 0;
for await (const trade of market.allTrades()) spent += trade.coins;
```

### `allNews({ symbol?, pageSize? })`

The same for news; `pageSize` is 100 by default.

```ts
for await (const item of market.allNews({ symbol: "TLSC" })) {
  if (item.shock < -5) console.log(item.at, item.headline);
}
```

### `newsSince(id, { symbol?, max? })`

→ `Promise<NewsItem[]>`. The news with an `id` greater than `id`, **oldest
first**, so you can handle it in the order it happened. Reads at most `max`
items (500 by default; the newest, if there are more).

```ts
let lastId = (await market.news({ limit: 1 }))[0]?.id ?? 0;
// ...later, every minute:
for (const item of await market.newsSince(lastId)) {
  console.log(item.headline);
  lastId = item.id;
}
```

### `waitForNextMinute({ margin?, signal? })`

→ `Promise<void>`. Resolves `margin` ms (1000 by default) after the next UTC
minute starts, by this machine's clock, when prices have moved and news has
broken. Resolves at once if `signal` is aborted.

```ts
await market.waitForNextMinute();
const fresh = await market.market();
```

---

## Quotes

Pure functions, with no request, that copy the market's formulas exactly (see
[Concepts](concepts.md#what-a-trade-costs)). They take any object with `price`
and `liquidity`, so a `Company` works as it is. Quotes are estimates: the
price may move before your order arrives.

### `buyQuote(company, shares)`

→ `Quote | null`: `{ shares, coins, after }`. What buying `shares` would cost
(levy included, rounded up), and the price afterwards. `null` if `shares` is
not a whole number of at least 1, or is more than the liquidity.

```ts
const quote = buyQuote(tlsc, 10);
if (quote && quote.coins <= coins) await market.buy("TLSC", 10);
```

### `sellQuote(company, shares)`

→ `Quote | null`. What selling `shares` would bring in (levy included,
rounded down), and the price afterwards (never below 0.01). `null` if
`shares` is not a whole number of at least 1. Sales have no size limit.

```ts
const proceeds = sellQuote(tlsc, holding.shares)?.coins ?? 0;
```

### `affordableShares(company, coins)`

→ `number`. The most shares `coins` can buy in **one** purchase: the largest
`n` with `buyQuote(company, n).coins <= coins`, and at most
`floor(liquidity)`. 0 when `coins` is 0 or less. `coins` need not be whole.

```ts
const shares = affordableShares(tlsc, portfolio.coins / 10); // spend about a tenth
if (shares > 0) await market.buy("TLSC", shares);
```

### `maxBuy(company)`

→ `number`. `floor(liquidity)`: the most shares one purchase may take. Same
as a company's `max_buy`.

### `LEVY`

`0.01`: the Ministry of Plenty's share of every trade.

---

## `runBot(options)`

Calls your code every minute (or every `every` ms), one turn at a time, until
stopped. Resolves when the loop ends.

```ts
const controller = new AbortController();
process.on("SIGINT", () => controller.abort()); // Ctrl+C stops the bot cleanly

await runBot({
  client: market,
  tick: async (m, turn) => {
    // look, decide, trade
  },
  every: 60_000,             // ms between the starts of two turns; 60 000 by default
  turns: undefined,          // stop after this many turns; never by default
  signal: controller.signal, // stop when aborted
  onError: (error, turn) => {
    // return "stop" to stop
  },
});
```

| Option | Type | Meaning |
| --- | --- | --- |
| `client` | any | Handed to every turn, usually a `DpraMarket`. |
| `tick` | `(client, turn) => unknown \| Promise<unknown>` | One turn. `turn` counts from 1. |
| `every` | `number` | Milliseconds between the starts of two turns. 60 000 by default. |
| `turns` | `number` | Stop after this many turns. Never, by default. |
| `signal` | `AbortSignal` | Stop when aborted. |
| `onError` | `(error, turn) => "stop" \| void` | Called when a turn throws. May be async. |

How it behaves:

- **The first turn runs at once.** Each next turn starts `every` ms after the
  previous one *started*, or at once if the previous one took longer.
- **One turn at a time.** Turns never overlap.
- **An error in a turn does not stop the loop.** Without `onError` it is
  logged with `console.error`. If `onError` returns `"stop"`, the loop ends.
- **It always stops on `unauthorized`**, because a deleted key never works again.
- **It ends after `turns` turns**, with no wait after the last one.
- **When `signal` is aborted it ends at once**, even mid-wait. A turn already
  running is allowed to finish.

---

## Errors

### `DpraApiError`

Thrown by every failed request. Extends `Error`.

| Property | Type | Meaning |
| --- | --- | --- |
| `code` | `ApiErrorCode \| "network"` | The API's code, such as `"insufficient_coins"`; `"failed"` for an answer that is not JSON; `"network"` when no answer came back. |
| `status` | `number` | The HTTP status, or 0 for `"network"`. |
| `retryAfter` | `number \| null` | Seconds, from `Retry-After`, for `rate_limited`. |
| `message` | `string` | The API's message, or one naming the method, path and status. |
| `cause` | `unknown` | For `"network"`, the error `fetch` threw. |

See [Errors and retries](errors.md) for every code and the retry rules.

### `isDpraApiError(error, ...codes)`

→ `boolean`, and narrows the type. Whether `error` is a `DpraApiError`, and,
if codes are given, has one of them.

```ts
try {
  await market.buy("TLSC", 1000);
} catch (error) {
  if (isDpraApiError(error, "too_large")) await market.buy("TLSC", (await market.company("TLSC")).max_buy);
  else throw error;
}
```

---

## Types

All exported. Fields that can be `null` say so. The site may add fields at
any time; they are passed through untouched.

```ts
type Language = "en" | "es" | "ca";
type Sector = "tech" | "consumer" | "food" | "transport" | "defence" | "media" | "finance" | "energy";
type Side = "buy" | "sell";

type Me = { username: string; coins: number; key: { name: string; prefix: string; can_trade: boolean } };

type Company = {
  symbol: string; name: string; sector: Sector;
  price: number; liquidity: number; max_buy: number;
  day_ago: number | null; week_ago: number | null;
};
type Market = { open: boolean; at: string; companies: Company[] };

type PricePoint = { at: string; price: number };
type History = { symbol: string; hours: number; prices: PricePoint[] };

type NewsItem = { id: number; kind: string; symbol: string | null; headline: string | null; shock: number; at: string };

type Holding = { symbol: string; shares: number; cost: number; price: number; value: number };
type Portfolio = { coins: number; holdings: Holding[]; worth: number };

type Trade = { id: number; symbol: string; side: Side; shares: number; coins: number; price: number; at: string };
type OrderResult = { symbol: string; side: Side; shares: number; coins: number; price: number; balance: number | null };

type Leader = { rank: number; username: string; profit: number; holdings: number; trades: number };

type Quote = { shares: number; coins: number; after: number };
type Priced = { price: number; liquidity: number };

type ApiErrorCode =
  | "unauthorized" | "forbidden" | "bad_request" | "invalid_shares" | "unknown_company" | "not_found"
  | "insufficient_coins" | "not_enough_shares" | "too_large" | "rate_limited" | "market_closed" | "failed";
type ErrorCode = ApiErrorCode | "network";
```

Also exported: `DpraMarketOptions`, `FetchLike`, `HistoryOptions`,
`NewsOptions`, `TradesOptions`, `LeaderboardOptions`, `RunBotOptions`,
`ErrorDecision`.

Times are ISO 8601 strings in UTC; parse them with `new Date(item.at)`.
