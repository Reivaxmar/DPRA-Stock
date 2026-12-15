# DPRA Stock SDK

A dependency-free JavaScript client for the DPRA stock-market Supabase API.
Bots run in your Node.js process and interact with the API, not the webpage.

## Requirements

- Node.js 20+
- A Supabase project URL and public anon key for `Miqueler/dpra-webpage`
- A DPRA user account for account reads and trading

The webpage's `0029_stock_market.sql` migration must be installed. It provides
Supabase PostgREST RPCs for market data and trading; this package does not use a
service-role key and does not provide paper trading.

## Quick start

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

The client includes `getCompanies`, `getMarketOverview`, `getMarketHistory`,
`getNews`, `getAccount`, `getHoldings`, `getTrades`, `getLeaderboard`,
`advanceMarket`, `buy`, and `sell`. Buy and sell use authenticated Supabase
RPCs and are never automatically retried.

## Examples

Randomized live trading is intentionally opt-in:

```sh
DPRA_ENABLE_TRADING=true node --env-file=.env examples/random-trader.js
```

The Discord example is an optional application; install `discord.js` in the
host project and set `DPRA_DISCORD_TOKEN` plus a comma-separated
`DPRA_DISCORD_ALLOWED_USERS` allowlist. It provides `!dpra market` and
`!dpra portfolio`; `!dpra buy <SYMBOL> <SHARES>` and the corresponding sell
command also require `DPRA_ENABLE_TRADING=true`. Enable Discord's Message
Content intent for the bot.

Run the mock-HTTP tests with `npm test`. No Supabase account is needed.
