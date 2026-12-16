# HTTP API reference

The SDKs wrap this API, but it is plain HTTP and JSON, so any language can
call it. This page is the site's own reference, copied from
[DESC.md](../DESC.md) (section 3). The SDK method for each endpoint is noted
under its heading.

The base address is the site's, such as `https://dpra.example.com`, followed
by `/api/v1`. Every endpoint needs a key ([Concepts: API keys](concepts.md#api-keys)).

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

*SDK: `me()`.*

The key's citizen and what the key may do.

```json
{
  "username": "Winston",
  "coins": 420,
  "key": { "name": "My bot", "prefix": "dpra_3f9c1a", "can_trade": true }
}
```

### `GET /market?lang=en`

*SDK: `market()`, and `companies()` for the list only.*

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

*SDK: `company(symbol)`.*

One company, with the same fields as above, or `404 unknown_company`.

### `GET /market/{symbol}/history?hours=24`

*SDK: `history(symbol, hours)`.*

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

*SDK: `news(...)`, `allNews` / `all_news`, `newsSince` / `news_since`.*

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

*SDK: `portfolio()`.*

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

*SDK: `trades(...)`, `allTrades` / `all_trades`.*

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

*SDK: `buy(symbol, shares)`, `sell(symbol, shares)`, `order(symbol, side, shares)`.*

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

*SDK: `leaderboard(limit)`.*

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
| `failed` | 500 | Anything else. | Reads: yes. **Orders: no** (see [errors.md](errors.md#why-orders-are-never-retried)). |

A proxy or the host may also answer other statuses, such as 502 or 504, with
a body that is not JSON. Treat these like `failed`.

### Trying it with curl

```sh
curl -H "Authorization: Bearer $DPRA_API_KEY" "$DPRA_URL/api/v1/market"

curl -X POST -H "Authorization: Bearer $DPRA_API_KEY" -H "Content-Type: application/json" \
  -d '{"symbol":"TLSC","side":"buy","shares":1}' "$DPRA_URL/api/v1/orders"
```
