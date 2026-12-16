# Documentation

**New here? Start with [the tutorial](tutorial.md).**

| Page | What it covers |
| --- | --- |
| [Tutorial](tutorial.md) | From a key to a bot that trades every minute and posts news to Discord, step by step, in all three languages. |
| [Concepts](concepts.md) | Keys, the rate limit, companies, how prices move, what trades cost, orders, portfolios and news. |
| [Errors and retries](errors.md) | Every error code, what the SDKs retry, and why orders are never retried. |
| [TypeScript / JavaScript reference](typescript.md) | Every function and type of the `dpra-market` npm package. |
| [Python reference](python.md) | Every function and type of the `dpra_market` package. |
| [C++ reference](cpp.md) | Every class and function of the `dpra_market` library. |
| [HTTP API reference](http-api.md) | The endpoints themselves, for any language. |
| [Examples](examples.md) | The example bots, and how to run each one. |
| [Sandbox](sandbox.md) | A local fake market for trying bots without real coins. |
| [Testing](testing.md) | Unit tests, live contract tests and CI. |

## The three SDKs side by side

| | TypeScript | Python | C++ |
| --- | --- | --- | --- |
| Client | `new DpraMarket({ apiKey, baseUrl })` | `DpraMarket(api_key, base_url)` | `dpra::DpraMarket(options)` |
| From the environment | `DpraMarket.fromEnv()` | `DpraMarket.from_env()` | `dpra::DpraMarket::from_env()` |
| Calls | `await market.buy("TLSC", 5)` | `market.buy("TLSC", 5)` | `market.buy("TLSC", 5)` |
| Answers | typed objects | dicts (`TypedDict`s) | structs, with `raw` JSON |
| Quotes | `buyQuote`, `sellQuote`, `affordableShares` | `buy_quote`, `sell_quote`, `affordable_shares` | `dpra::buy_quote`, … |
| Bot loop | `runBot({ client, tick, every })`, `every` in ms | `run_bot(client, tick, every=)`, in seconds | `dpra::run_bot(client, tick, options)`, `std::chrono` |
| Stop a bot | `AbortSignal` | `threading.Event`, or Ctrl+C | `dpra::StopSignal` |
| Errors | `DpraApiError` | `DpraApiError` | `dpra::ApiError` |
| HTTP | `fetch` | `urllib` | libcurl |
| Fake HTTP for tests | `fetch` option | `transport=` | `Options::transport` |

The rules are the same in all three: one method per endpoint, the same
retries, the same quotes, and the same bot loop.

The SDKs follow the brief in [`DESC.md`](../DESC.md), which also documents
the site's side.
