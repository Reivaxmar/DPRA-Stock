# Python reference

The `dpra_market` package (distribution name `dpra-market`). Python 3.9 or
newer, **standard library only**: requests go through `urllib.request`.

- [Install](#install)
- [`DpraMarket`](#dpramarket): [constructor](#dpramarketapi_key-base_url-), [`from_env`](#dpramarketfrom_envoptions)
- Reads: [`me`](#me), [`market`](#market), [`companies`](#companies), [`company`](#companysymbol), [`history`](#historysymbol-hoursnone), [`news`](#newssymbolnone-limitnone-beforenone), [`portfolio`](#portfolio), [`trades`](#tradeslimitnone-beforenone), [`leaderboard`](#leaderboardlimitnone)
- Orders: [`buy`](#buysymbol-shares), [`sell`](#sellsymbol-shares), [`order`](#ordersymbol-side-shares)
- Extras: [`all_trades`](#all_tradespage_size200), [`all_news`](#all_newssymbolnone-page_size100), [`news_since`](#news_sinceid-symbolnone-max500), [`wait_for_next_minute`](#wait_for_next_minutemargin10-stopnone)
- Quotes: [`buy_quote`](#buy_quotecompany-shares), [`sell_quote`](#sell_quotecompany-shares), [`affordable_shares`](#affordable_sharescompany-coins), [`max_buy`](#max_buycompany), [`LEVY`](#levy)
- [`run_bot`](#run_botclient-tick-)
- [Errors](#errors)
- [Types](#types)
- [Transports](#transports)

## Install

```sh
pip install ./python            # from a clone of this repository
# or straight from GitHub:
pip install "git+https://github.com/Reivaxmar/DPRA-Stock#subdirectory=python"
```

Without installing, put the folder on the path: `PYTHONPATH=python python my_bot.py`.

```python
from dpra_market import DpraMarket, affordable_shares, run_bot
```

## Answers are plain dicts

Every method returns the API's JSON as plain Python values: dicts, lists,
`int`, `float`, `str` and `None`. So you write `company["price"]`, and any
field the site adds later is simply there. The shapes are described by
`TypedDict`s (see [Types](#types)), so editors and type checkers complete
field names.

## `DpraMarket`

### `DpraMarket(api_key, base_url, *, ...)`

```python
market = DpraMarket(
    "dpra_...",                    # required
    "https://dpra.example.com",    # required: the site, without /api/v1
    lang="en",                     # "en" | "es" | "ca"
    retries=2,                     # extra attempts, see docs/errors.md
    timeout=30.0,                  # seconds before a request gives up
    transport=None,                # a function that sends requests; see Transports
    sleep=None,                    # the function used to wait between retries (time.sleep)
)
```

Raises `ValueError` for a malformed key (with a message pointing to
`/games/market/bots`, never repeating the key), an empty `base_url`, or a
negative `retries`. Trailing slashes are removed from `base_url`.

`repr(market)` shows only the base URL, never the key. Attributes:
`base_url`, `lang`, `retries`, `timeout`.

### `DpraMarket.from_env(**options)`

```python
market = DpraMarket.from_env()
spanish = DpraMarket.from_env(lang="es", retries=0)
```

Reads `DPRA_API_KEY`, `DPRA_URL` and optionally `DPRA_LANG`. Keyword arguments
win over the environment. Raises `ValueError` naming the missing variable.

---

### `me()`

`GET /me` → `Me`.

```python
me = market.me()
print(me["username"], me["coins"], "can trade" if me["key"]["can_trade"] else "read-only")
```

### `market()`

`GET /market` → `Market`: `{"open", "at", "companies"}`.

```python
answer = market.market()
if not answer["open"]:
    print("Trading is closed; prices still move.")
for c in answer["companies"]:
    print(c["symbol"], c["price"])
```

### `companies()`

`GET /market` → `list[Company]`. Only the companies.

```python
cheapest = min(market.companies(), key=lambda c: c["price"])
```

### `company(symbol)`

`GET /market/{symbol}` → `Company`. Any case; URL-encoded. Raises
`unknown_company` if there is none.

```python
tlsc = market.company("tlsc")
```

### `history(symbol, hours=None)`

`GET /market/{symbol}/history` → `History`: `{"symbol", "hours", "prices"}`.
`hours` is 24 by default, clamped to 1–8784. At most about 480 points,
oldest first.

```python
prices = [p["price"] for p in market.history("TLSC", hours=24 * 7)["prices"]]
average = sum(prices) / len(prices)
```

### `news(symbol=None, limit=None, before=None)`

`GET /news` → `list[NewsItem]`, newest first. `symbol` keeps one company's
news; `limit` is 1–100 (20 by default); `before` pages back.

```python
for item in market.news(limit=5):
    print(f"{item['shock']:+.1f}% {item['headline'] or item['kind']}")
```

### `portfolio()`

`GET /portfolio` → `Portfolio`: `{"coins", "holdings", "worth"}`.

```python
p = market.portfolio()
for h in p["holdings"]:
    print(h["symbol"], h["shares"], f"{h['value'] / h['cost'] - 1:+.1%}")
```

### `trades(limit=None, before=None)`

`GET /trades` → `list[Trade]`, newest first. `limit` is 1–200 (50 by default).

### `leaderboard(limit=None)`

`GET /leaderboard` → `list[Leader]`. `limit` is 1–50 (10 by default).

```python
for leader in market.leaderboard(limit=3):
    print(leader["rank"], leader["username"], leader["profit"])
```

---

### `buy(symbol, shares)`

`POST /orders` → `OrderResult`. Buys at once at the market price. Needs a key
that can trade. **Never retried** after a 500 or a network error.

```python
result = market.buy("TLSC", 5)
print(f"Paid {result['coins']}; {result['balance']} coins left.")
```

### `sell(symbol, shares)`

`POST /orders` → `OrderResult`; `result["coins"]` is what you received.

```python
for h in market.portfolio()["holdings"]:
    market.sell(h["symbol"], h["shares"])  # sell everything
```

### `order(symbol, side, shares)`

`POST /orders` with `side` `"buy"` or `"sell"` → `OrderResult`.

---

### `all_trades(page_size=200)`

A generator over **every** trade, newest first, paging back with `before`.

```python
spent = sum(t["coins"] for t in market.all_trades())
```

### `all_news(symbol=None, page_size=100)`

A generator over every piece of news, newest first.

### `news_since(id, symbol=None, max=500)`

→ `list[NewsItem]`. News with an `id` greater than `id`, **oldest first**. At
most `max` items (the newest, if there are more).

```python
last_id = market.news(limit=1)[0]["id"]
# ...every minute:
for item in market.news_since(last_id):
    print(item["headline"])
    last_id = item["id"]
```

### `wait_for_next_minute(margin=1.0, stop=None)`

Sleeps until `margin` seconds after the next UTC minute starts, when prices
have moved. Returns early if the `threading.Event` `stop` is set.

---

## Quotes

Pure functions with no request (see [Concepts](concepts.md#what-a-trade-costs)).
`company` is a dict with `"price"` and `"liquidity"` (a company from the API
works as it is) or any object with `price` and `liquidity` attributes.

### `buy_quote(company, shares)`

→ `Quote | None`. `Quote` is a frozen dataclass with `shares`, `coins` and
`after`. `None` if `shares` is not a whole number of at least 1 (whole floats
such as `2.0` count; `True` does not), or is more than the liquidity.

```python
quote = buy_quote(tlsc, 10)
if quote and quote.coins <= coins:
    market.buy("TLSC", 10)
```

### `sell_quote(company, shares)`

→ `Quote | None`. What selling would bring in; the price afterwards is never
below 0.01.

### `affordable_shares(company, coins)`

→ `int`. The most shares `coins` can buy in one purchase, at most
`floor(liquidity)`; 0 for `coins <= 0`.

```python
shares = affordable_shares(tlsc, portfolio["coins"] / 10)
```

### `max_buy(company)`

→ `int`. `floor(liquidity)`.

### `LEVY`

`0.01`.

---

## `run_bot(client, tick, *, ...)`

```python
import threading

stop = threading.Event()

def tick(market: DpraMarket, turn: int) -> None:
    ...  # look, decide, trade

run_bot(
    market,
    tick,
    every=60.0,       # seconds between the starts of two turns
    turns=None,       # stop after this many turns; never by default
    stop=stop,        # stop.set() from another thread ends the loop at once
    on_error=None,    # (error, turn) -> "stop" | None
)
```

Note that `every` is in **seconds** in Python. The loop behaves exactly like
the TypeScript one:

- the first turn runs at once; each next one starts `every` seconds after the
  previous one started, or at once if that one took longer;
- turns never overlap; `turn` counts from 1;
- an exception in a turn does not stop the loop: without `on_error` it is
  printed to stderr with its traceback; `on_error` returning `"stop"` ends it;
- it always stops on `unauthorized`;
- it ends after `turns` turns, with no wait after the last;
- it ends as soon as `stop` is set, even mid-wait (a running turn finishes);
- **Ctrl+C** (`KeyboardInterrupt`) ends it cleanly too.

`run_bot` returns when the loop ends.

---

## Errors

### `DpraApiError`

Raised by every failed request. A subclass of `Exception`.

| Attribute | Meaning |
| --- | --- |
| `code` | The API's code; `"failed"` for an answer that is not JSON; `"network"` when no answer came back. |
| `status` | The HTTP status, or 0 for `"network"`. |
| `retry_after` | Seconds from `Retry-After`, or `None`. |
| `message` | Also `str(error)`. |

For `"network"`, the original exception is chained as `__cause__`.

### `is_dpra_api_error(error, *codes)`

→ `bool`. Whether `error` is a `DpraApiError`, with one of `codes` if given.

```python
try:
    market.buy("TLSC", 1)
except DpraApiError as error:
    if error.code == "insufficient_coins":
        print("Not enough coins.")
    else:
        raise
```

`ERROR_CODES` is a tuple of every known code. See [Errors and retries](errors.md).

---

## Types

`TypedDict`s in `dpra_market.types`, all exported from the package:
`Me` (with `KeyInfo`), `Company`, `Market`, `PricePoint`, `History`,
`NewsItem`, `Holding`, `Portfolio`, `Trade`, `OrderResult`, `Leader`; and the
`Literal`s `Language`, `Sector`, `Side`. The fields are the same as in the
[HTTP API](http-api.md). Fields that can be null are `Optional`.

---

## Transports

A transport is a function `HttpRequest -> HttpResponse` that sends one
request. The default, `urllib_transport`, uses `urllib.request`. Pass your own
to go through a proxy, to use `requests` or `httpx`, or to fake the API in
tests:

```python
from dpra_market import DpraMarket, HttpResponse

def fake(request):
    assert request.headers["authorization"].startswith("Bearer dpra_")
    return HttpResponse(200, '{"username": "Winston", "coins": 1, "key": {}}')

market = DpraMarket("dpra_" + "0" * 64, "https://example.test", transport=fake)
print(market.me())
```

`HttpRequest` has `method`, `url`, `headers` (a dict), `body` (bytes or
`None`) and `timeout`. `HttpResponse` has `status`, `body` (str) and
`headers` (a dict with lower-case names). A transport raises any exception
when no answer came back; the client turns it into `network`.
