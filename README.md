# DPRA Stock SDK

Client libraries for the DPRA stock-market Supabase API. The repository
currently provides JavaScript, Python, and C++ clients. Bots run in your own
process and call the API directly; these SDKs do not run inside the webpage.

## Requirements

- JavaScript: Node.js 20+
- Python: Python 3.10+ (standard library only)
- C++: C++17, CMake 3.16+, libcurl, and nlohmann/json 3.2+
- A Supabase project URL and public anon key for `Miqueler/dpra-webpage`
- A DPRA user account for account reads and trading

The webpage's `0029_stock_market.sql` migration must be installed. It provides
the Supabase PostgREST RPCs used by these clients. The clients use the public
anon key and a user's access token; never use a service-role key. Live buy and
sell calls are real trades, and the clients do not provide paper trading.

## JavaScript

```js
import { DpraStockClient } from "dpra-stock-sdk";

const client = await DpraStockClient.fromEnvironment();
const market = await client.getMarketOverview();
console.log(market);
```

Set `SUPABASE_URL` and `SUPABASE_ANON_KEY`, then either `DPRA_ACCESS_TOKEN`
(optionally `DPRA_REFRESH_TOKEN`) or both `DPRA_EMAIL` and `DPRA_PASSWORD`.
The helper does not read `.env` files; use your runtime's environment/secrets
support. For local development, Node 20 can load a file with
`cp .env.example .env` followed by `node --env-file=.env your-script.js`. The
`.env` file is ignored by git.

## Python

The Python SDK uses only the standard library. From the repository root:

```sh
PYTHONPATH=python python - <<'PY'
from dpra_stock_sdk import DpraStockClient

client = DpraStockClient.from_environment()
print(client.get_market_overview())
PY
```

`from_environment()` reads the same `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
`DPRA_*` variables as the JavaScript client. It does not load `.env` files.
See [`examples/python_market.py`](examples/python_market.py) for a runnable
read-only example.

## C++

Install CMake, libcurl, and nlohmann/json using your platform's package
manager. For example, on Debian or Ubuntu:

```sh
sudo apt-get install cmake libcurl4-openssl-dev nlohmann-json3-dev
cmake -S cpp -B build
cmake --build build
```

The compiled example is read-only:

```sh
./build/dpra_stock_example
```

The C++ client reads the same environment variables with
`DpraStockClient::fromEnvironment()`; it does not load `.env` files. See
[`examples/cpp_market.cpp`](examples/cpp_market.cpp).

## Client capabilities

All three clients provide market companies and overview, price history, news,
the authenticated account and holdings, trades, leaderboard, market advance,
and buy/sell operations. Authentication supports an existing access token
(with an optional refresh token) or email/password sign-in. Buy and sell use
authenticated Supabase RPCs, validate symbols and share counts locally, and
are never automatically retried. `advanceMarket`/`advance_market` and live
trading should only be used by authorized accounts.

The Python and C++ clients expose mockable HTTP transports for tests. The
included tests use mocked responses and do not require a Supabase account.

## Examples

Randomized JavaScript live trading is intentionally opt-in:

```sh
DPRA_ENABLE_TRADING=true node --env-file=.env examples/random-trader.js
```

The Discord example is an optional application; install `discord.js` in the
host project and set `DPRA_DISCORD_TOKEN` plus a comma-separated
`DPRA_DISCORD_ALLOWED_USERS` allowlist. It provides `!dpra market` and
`!dpra portfolio`; `!dpra buy <SYMBOL> <SHARES>` and the corresponding sell
command also require `DPRA_ENABLE_TRADING=true`. Enable Discord's Message
Content intent for the bot.

## Tests

Run the mock-HTTP tests for each implementation:

```sh
npm test
PYTHONPATH=python python -m unittest discover -s python/tests
cmake -S cpp -B build
cmake --build build
ctest --test-dir build --output-on-failure
```

No Supabase account is needed for these tests.
