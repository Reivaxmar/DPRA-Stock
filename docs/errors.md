# Errors and retries

Every failed request throws **one error type**, with a machine-readable code.
Programs should look at the code; the message is for people. Messages never
contain the API key.

| | TypeScript | Python | C++ |
| --- | --- | --- | --- |
| The error | `DpraApiError` | `DpraApiError` | `dpra::ApiError` |
| The code | `error.code` | `error.code` | `error.code` |
| HTTP status (0 for `network`) | `error.status` | `error.status` | `error.status` |
| Seconds to wait, for `rate_limited` | `error.retryAfter` (or `null`) | `error.retry_after` (or `None`) | `error.retry_after` (`std::optional<double>`) |
| The message | `error.message` | `str(error)` | `error.what()` |
| Test the code | `isDpraApiError(e, "forbidden")` | `is_dpra_api_error(e, "forbidden")` | `catch (const dpra::ApiError& e)` |

## The codes

| Code | Status | When | Safe to send again? |
| --- | --- | --- | --- |
| `unauthorized` | 401 | No key, a malformed key, or a deleted one. | No: the key is wrong. |
| `forbidden` | 403 | An order from a read-only key. | No. |
| `bad_request` | 400 | A malformed parameter or order body. | No. |
| `invalid_shares` | 400 | `shares` is not a whole number of at least 1. | No. |
| `unknown_company` | 404 | No company has that symbol. | No. |
| `not_found` | 404 | Reserved. | No. |
| `insufficient_coins` | 409 | Not enough coins for the purchase. | After a change. |
| `not_enough_shares` | 409 | Selling more shares than you hold. | After a change. |
| `too_large` | 422 | Buying more than `max_buy` shares in one order. | With fewer shares. |
| `rate_limited` | 429 | More than 60 requests this minute. | Yes, after `Retry-After` seconds. Nothing happened. |
| `market_closed` | 503 | Trading is switched off. Reads still work. | Later. |
| `failed` | 500 | Anything else, including an answer that is not JSON (from a proxy, say). | Reads: yes. **Orders: no.** |
| `network` | 0 | No answer came back at all: no connection, DNS failure, timeout. | Reads: yes. **Orders: no.** |

The site may add codes in future. Treat a code you do not know like `failed`.

## What the SDKs retry for you

Each client has a `retries` option: extra attempts after a failure that is
safe to retry, **2 by default**. Set it to 0 to handle everything yourself.

| What happened | Reads (`me`, `market`, `news`…) | Orders (`buy`, `sell`, `order`) |
| --- | --- | --- |
| `429 rate_limited` | Wait `Retry-After` seconds (5 if missing), then retry. | **The same**: the server refused before doing anything. |
| 500, 502 or 504, or an answer that is not JSON | Wait 1 s, 2 s, 4 s and so on, then retry. | **Never retried.** Throws `failed`. |
| No answer (network error, timeout) | Wait 1 s, 2 s, 4 s and so on, then retry. | **Never retried.** Throws `network`. |
| `503 market_closed` | Not retried. | Not retried. |
| Any other 4xx | Not retried. | Not retried. |

After the last attempt, the error is thrown.

Requests time out after 30 seconds by default (`timeout` option), which
counts as a network error.

## Why orders are never retried

A `500` or a lost connection can happen *after* the database has made the
trade: the order went through, but the answer never reached you. Sending the
order again could buy twice.

So when an order throws `failed` or `network`, you do not know whether it
happened. To find out, look at your latest trades:

```ts
try {
  await market.buy("TLSC", 5);
} catch (error) {
  if (isDpraApiError(error, "failed", "network")) {
    const [last] = await market.trades({ limit: 1 });
    const happened = last?.symbol === "TLSC" && last.shares === 5 && Date.now() - Date.parse(last.at) < 60_000;
    console.log(happened ? "The order went through." : "The order did not happen.");
  } else throw error;
}
```

```python
try:
    market.buy("TLSC", 5)
except DpraApiError as error:
    if error.code not in ("failed", "network"):
        raise
    last = market.trades(limit=1)
    print("Went through" if last and last[0]["symbol"] == "TLSC" and last[0]["shares"] == 5 else "Did not happen")
```

## Handling errors in a bot

Inside the bot loop (`runBot` / `run_bot`), an error in a turn **does not stop
the bot**: it is logged and the next turn runs as usual. That suits errors
such as `insufficient_coins` or `market_closed`, which go away by themselves.
The loop stops by itself on `unauthorized`, because a deleted key never works
again.

To decide yourself, pass `onError` / `on_error`, and return `"stop"` (TypeScript,
Python) or `dpra::ErrorDecision::Stop` (C++) to end the loop:

```ts
await runBot({
  client: market,
  tick,
  onError(error, turn) {
    if (isDpraApiError(error, "market_closed")) return; // wait for it to open
    if (isDpraApiError(error, "forbidden")) {
      console.error("This key is read-only: make one that can trade.");
      return "stop";
    }
    console.error(`Turn ${turn}:`, error);
  },
});
```

## Errors that are not API errors

- **A malformed key or an empty base URL** throws when the client is built:
  `TypeError` (TypeScript), `ValueError` (Python), `std::invalid_argument`
  (C++). The message points to the `/games/market/bots` page and never
  repeats the key.
- **`fromEnv()` / `from_env()`** throws the same way when `DPRA_API_KEY` or
  `DPRA_URL` is missing.
- **C++ only:** an answer whose JSON lacks a required field throws
  `dpra::JsonError`.
