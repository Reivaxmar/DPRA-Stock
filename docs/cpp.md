# C++ reference

The `dpra_market` library: C++17, built with CMake 3.16 or newer. It has its
own small JSON parser and needs only **libcurl** for HTTP. You can turn libcurl
off and pass your own transport.

- [Build and install](#build-and-install)
- [`dpra::DpraMarket`](#dpradpramarket): [constructor](#dpramarketoptions), [`from_env`](#from_envoptions)
- Reads: [`me`](#me), [`market`](#market), [`companies`](#companies), [`company`](#companysymbol), [`history`](#historysymbol-hours), [`news`](#newsquery), [`portfolio`](#portfolio), [`trades`](#tradesquery), [`leaderboard`](#leaderboardlimit)
- Orders: [`buy`](#buysymbol-shares), [`sell`](#sellsymbol-shares), [`order`](#ordersymbol-side-shares)
- Extras: [`all_trades`](#all_tradespage_size), [`all_news`](#all_newssymbol-page_size), [`news_since`](#news_sinceid-symbol-max), [`wait_for_next_minute`](#wait_for_next_minutemargin-stop), [`request`](#requestmethod-path-query-body)
- Quotes: [`buy_quote`](#buy_quotecompany-shares), [`sell_quote`](#sell_quotecompany-shares), [`affordable_shares`](#affordable_sharescompany-coins), [`max_buy`](#max_buycompany), [`LEVY`](#levy)
- [`run_bot`](#run_bot) and [`StopSignal`](#stopsignal)
- [Errors](#errors)
- [Types](#types)
- [`Json`](#json)
- [Transports](#transports)

## Build and install

You need a C++17 compiler, CMake, and libcurl's headers:

| Platform | Install |
| --- | --- |
| Debian, Ubuntu | `sudo apt-get install cmake g++ libcurl4-openssl-dev` |
| Fedora | `sudo dnf install cmake gcc-c++ libcurl-devel` |
| macOS | Xcode's command line tools include libcurl; `brew install cmake` |
| Windows | `vcpkg install curl`, then pass vcpkg's toolchain file to CMake |

```sh
cmake -S cpp -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build
ctest --test-dir build --output-on-failure   # the unit tests
./build/market_report                         # an example
```

CMake options:

| Option | Default | Meaning |
| --- | --- | --- |
| `DPRA_MARKET_WITH_CURL` | `ON` | Build the libcurl transport. With `OFF`, pass `Options::transport`. |
| `DPRA_MARKET_BUILD_EXAMPLES` | `ON` at top level | Build the example bots. |
| `DPRA_MARKET_BUILD_TESTS` | `ON` at top level | Build the unit tests. |

**In your own project**, add it as a subdirectory (or with `FetchContent`) and
link the target:

```cmake
add_subdirectory(path/to/DPRA-Stock/cpp dpra_market)
target_link_libraries(my_bot PRIVATE dpra_market::dpra_market)
```

```cpp
#include "dpra_market/dpra_market.hpp"  // everything
```

Everything is in the `dpra` namespace.

## `dpra::DpraMarket`

### `DpraMarket(Options)`

```cpp
dpra::Options options;
options.api_key = "dpra_...";                 // required
options.base_url = "https://dpra.example.com"; // required: the site, without /api/v1
options.lang = "en";                          // "en" | "es" | "ca"
options.retries = 2;                          // extra attempts, see docs/errors.md
options.timeout = std::chrono::seconds(30);   // before a request gives up
options.transport = nullptr;                  // defaults to dpra::curl_transport
options.sleep = nullptr;                      // waits between retries; defaults to sleep_for
dpra::DpraMarket market(options);
```

Throws `std::invalid_argument` for a malformed key (with a message pointing
to `/games/market/bots`, never repeating the key), an empty `base_url`, or a
negative `retries`.

Accessors: `base_url()`, `lang()`, `retries()`.

### `from_env(options)`

```cpp
auto market = dpra::DpraMarket::from_env();
```

Reads `DPRA_API_KEY`, `DPRA_URL` and optionally `DPRA_LANG` for the fields of
`options` left empty. Throws `std::invalid_argument` naming a missing variable.

---

The methods below are synchronous and throw `dpra::ApiError` on failure.

### `me()`

`GET /me` → `Me`.

```cpp
auto me = market.me();
std::cout << me.username << " has " << me.coins << " coins\n";
```

### `market()`

`GET /market` → `Market` (`open`, `at`, `companies`).

```cpp
auto snapshot = market.market();
for (const auto& c : snapshot.companies) std::cout << c.symbol << " " << c.price << "\n";
```

### `companies()`

`GET /market` → `std::vector<Company>`.

### `company(symbol)`

`GET /market/{symbol}` → `Company`. Throws `unknown_company` if there is none.

### `history(symbol, hours)`

`GET /market/{symbol}/history` → `History`. `hours` is a
`std::optional<int>`, 24 by default.

```cpp
auto week = market.history("TLSC", 24 * 7);
for (const auto& point : week.prices) std::cout << point.at << " " << point.price << "\n";
```

### `news(query)`

`GET /news` → `std::vector<NewsItem>`, newest first. `NewsQuery` has
`std::optional` fields `symbol`, `limit` and `before`, in that order.

```cpp
auto latest = market.news({"TLSC", 5, std::nullopt});
for (const auto& n : latest) std::cout << n.shock << "% " << n.headline.value_or(n.kind) << "\n";
```

### `portfolio()`

`GET /portfolio` → `Portfolio` (`coins`, `holdings`, `worth`).

### `trades(query)`

`GET /trades` → `std::vector<Trade>`. `TradesQuery` has `limit` and `before`.

```cpp
auto last = market.trades({1, std::nullopt});
```

### `leaderboard(limit)`

`GET /leaderboard` → `std::vector<Leader>`.

---

### `buy(symbol, shares)`

`POST /orders` → `OrderResult`. **Never retried** after a 500 or a network error.

```cpp
auto result = market.buy("TLSC", 5);
std::cout << "Paid " << result.coins << ", " << result.balance.value_or(-1) << " left\n";
```

### `sell(symbol, shares)`

`POST /orders` → `OrderResult`.

### `order(symbol, side, shares)`

`POST /orders` with `side` `"buy"` or `"sell"`.

---

### `all_trades(page_size)`

→ `std::vector<Trade>`: every trade, newest first (page size 200 by default).
It reads every page into memory.

### `all_news(symbol, page_size)`

→ `std::vector<NewsItem>`: every piece of news, newest first.

### `news_since(id, symbol, max)`

→ `std::vector<NewsItem>`: news with an id greater than `id`, **oldest
first**, at most `max` (500).

### `wait_for_next_minute(margin, stop)`

Sleeps until `margin` (1 s by default) after the next UTC minute. Returns early
if `stop` (a `StopSignal*`) is requested.

### `request(method, path, query, body)`

→ `Json`. The low-level call every method uses, with the same errors and
retries. `path` is relative to `/api/v1`. Use it for an endpoint the SDK does
not know yet:

```cpp
dpra::Json answer = market.request("GET", "/market", {{"lang", "ca"}});
```

---

## Quotes

Free functions with no request. They take a `dpra::Priced{price, liquidity}`
or any type with `price` and `liquidity` members, such as `Company`.

### `buy_quote(company, shares)`

→ `std::optional<Quote>` (`shares`, `coins`, `after`). Empty if `shares` is
not a whole number of at least 1, or is more than the liquidity. `shares` is a
`double`, so `1.5` is refused as on the other SDKs.

```cpp
if (auto quote = dpra::buy_quote(tlsc, 10); quote && quote->coins <= coins) market.buy("TLSC", 10);
```

### `sell_quote(company, shares)`

→ `std::optional<Quote>`.

### `affordable_shares(company, coins)`

→ `long long`: the most shares `coins` can buy in one purchase.

### `max_buy(company)`

→ `long long`: `floor(liquidity)`.

### `LEVY`

`inline constexpr double LEVY = 0.01;`

---

## `run_bot`

```cpp
dpra::StopSignal stop;  // global, so a signal handler can reach it
std::signal(SIGINT, [](int) { stop.request_stop(); });

dpra::BotOptions options;
options.every = std::chrono::minutes(1);  // between the starts of two turns
options.turns = std::nullopt;             // stop after this many turns
options.stop = &stop;                     // stop when requested, even mid-wait
options.on_error = [](const std::exception& error, int turn) {
  std::cerr << "turn " << turn << ": " << error.what() << "\n";
  return dpra::ErrorDecision::Continue;   // or Stop
};

dpra::run_bot(market, [](dpra::DpraMarket& m, int turn) {
  // look, decide, trade
}, options);
```

There are two forms: `run_bot(client, tick(client&, turn), options)` and
`run_bot(tick(turn), options)`. They behave like the other SDKs:

- the first turn runs at once; each next one starts `every` after the
  previous one started, or at once if that one took longer;
- turns never overlap; `turn` counts from 1;
- an exception in a turn does not stop the loop: without `on_error` it is
  printed to `std::cerr`; `ErrorDecision::Stop` ends it;
- it always stops on an `ApiError` with code `unauthorized`;
- it ends after `turns` turns, with no wait after the last;
- it ends within 50 ms of a stop request, even mid-wait. A running turn
  finishes first.

### `StopSignal`

| Member | Meaning |
| --- | --- |
| `request_stop()` | Asks the loop to end. Only sets an atomic flag, so it is safe in a signal handler. |
| `stop_requested()` | Whether a stop was requested. |
| `wait_for(duration)` | Sleeps, waking early on a stop. Returns whether one was requested. |

---

## Errors

### `dpra::ApiError`

Derives from `std::runtime_error`.

| Member | Type | Meaning |
| --- | --- | --- |
| `code` | `std::string` | The API's code; `"failed"` for an answer that is not JSON; `"network"` when no answer came back. |
| `status` | `int` | The HTTP status, or 0. |
| `retry_after` | `std::optional<double>` | Seconds from `Retry-After`. |
| `what()` | `const char*` | The message. |

```cpp
try {
  market.buy("TLSC", 1);
} catch (const dpra::ApiError& error) {
  if (error.code == "insufficient_coins") std::cout << "Not enough coins\n";
  else throw;
}
```

Also: `dpra::TransportError` (thrown by a transport when no answer came back;
the client turns it into `network`) and `dpra::JsonError` (malformed JSON,
or an answer that lacks a required field). See [Errors and retries](errors.md).

---

## Types

Structs in `dpra_market/types.hpp`. Each keeps the JSON it was read from in
`raw`, so a field the site adds later is still reachable:
`company.raw["new_field"]`.

| Struct | Fields |
| --- | --- |
| `Me` | `username`, `coins`, `key` (`name`, `prefix`, `can_trade`) |
| `Company` | `symbol`, `name`, `sector`, `price`, `liquidity`, `max_buy`, `day_ago`, `week_ago` (`std::optional<double>`) |
| `Market` | `open`, `at`, `companies` |
| `PricePoint` | `at`, `price` |
| `History` | `symbol`, `hours`, `prices` |
| `NewsItem` | `id`, `kind`, `symbol` and `headline` (`std::optional<std::string>`), `shock`, `at` |
| `Holding` | `symbol`, `shares`, `cost`, `price`, `value` |
| `Portfolio` | `coins`, `holdings`, `worth` |
| `Trade` | `id`, `symbol`, `side`, `shares`, `coins`, `price`, `at` |
| `OrderResult` | `symbol`, `side`, `shares`, `coins`, `price`, `balance` (`std::optional<long long>`) |
| `Leader` | `rank`, `username`, `profit`, `holdings`, `trades` |

Coins and share counts are `long long`; prices are `double`.

---

## `Json`

`dpra::Json` is a small JSON value: `Json::parse(text)`, `dump()`, `is_*()`
tests, `as_bool()`, `as_number()`, `as_int()`, `as_string()`, `as_array()`,
`as_object()`, `contains(key)`, `operator[](key)` (a null value when missing)
and `set(key, value)` to build objects. The examples use it to build Discord
messages.

---

## Transports

A transport is a `std::function<HttpResponse(const HttpRequest&)>`. The
default, `dpra::curl_transport`, uses libcurl. You can also call it yourself
to send other HTTP requests, as the Discord example does. Pass your own for
tests or another HTTP library:

```cpp
dpra::Options options;
options.api_key = "dpra_" + std::string(64, '0');
options.base_url = "https://example.test";
options.transport = [](const dpra::HttpRequest& request) {
  return dpra::HttpResponse{200, R"({"username":"Winston","coins":1,"key":{}})", {}};
};
dpra::DpraMarket market(options);
```

`HttpRequest` has `method`, `url`, `headers`, `body` and `timeout`.
`HttpResponse` has `status`, `body` and `headers` (lower-case names). Throw
`dpra::TransportError` (or any `std::exception`) when no answer came back.
