# Changelog

The SDKs follow [semver](https://semver.org). The SDK version is separate from
the API's: one SDK release talks to one API version (`/api/v1`).

## 0.1.0 — 2026-12-16

A rewrite of all three SDKs for the site's bot API, following `DESC.md`.
The earlier clients called Supabase directly with a user's session; these use
API keys and `/api/v1`.

- **TypeScript** (`typescript/`, npm `dpra-market`), **Python** (`python/`,
  `dpra_market`) and **C++** (`cpp/`, `dpra_market`) clients with one method
  per endpoint: `me`, `market`, `companies`, `company`, `history`, `news`,
  `portfolio`, `trades`, `leaderboard`, `buy`, `sell`, `order`.
- Extras: `allTrades` / `all_trades`, `allNews` / `all_news`, `newsSince` /
  `news_since`, `waitForNextMinute` / `wait_for_next_minute`.
- One error type with the API's codes, plus `network`. Rate limits are waited
  out and failed reads retried; orders are never retried after a 500 or a
  network error.
- Quotes with the market's formulas (`buyQuote`, `sellQuote`,
  `affordableShares`, `maxBuy`, `LEVY`), tested against the site's values.
- The bot loop `runBot` / `run_bot`.
- A local sandbox server, example bots (random trader, mean reversion, news
  trader, Discord news webhook, Discord bot, market report), documentation and
  a tutorial.
