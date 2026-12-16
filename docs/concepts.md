# Concepts

How the DPRA market works for a bot: keys, limits, how prices move, and what a
trade costs. Everything here is the same in all three SDKs.

- [API keys](#api-keys)
- [The rate limit](#the-rate-limit)
- [Companies](#companies)
- [How the market moves](#how-the-market-moves)
- [What a trade costs](#what-a-trade-costs)
- [Orders](#orders)
- [Your portfolio](#your-portfolio)
- [News](#news)
- [Languages](#languages)
- [What the API does not do yet](#what-the-api-does-not-do-yet)

## API keys

A key lets a program act for you on the market. Make one on the site: log in
and open **Games → Stock market → Write a bot** (`/games/market/bots`).

- A key is `dpra_` followed by 64 lowercase hex digits (69 characters).
  The SDKs refuse anything else as soon as you build the client, so a typo
  fails at once rather than on the first request.
- Each key has a name and is either **read-only** or **can trade**. Only a
  key that can trade may place orders; a read-only key gets `forbidden`.
  Use read-only keys for bots that only watch, like the Discord news bot.
- The key is shown **once**, when it is made. The site keeps only a hash and
  its first 11 characters (the *prefix*, such as `dpra_3f9c1a`), which is
  how you recognise it on the page and in `me()`.
- You may have **5 keys**, and can delete any of them at any time. A deleted
  key answers `unauthorized` from then on, and the bot loop stops by itself
  when it sees that.
- A key acts only for you: it sees only your portfolio and trades, and spends
  only your coins.

**Keep keys out of your code.** Put them in environment variables
(`DPRA_API_KEY`), a secrets manager, or a `.env` file that is never committed
(this repository's `.gitignore` already ignores `.env`). The SDKs never print
the key, not even in error messages.

## The rate limit

Each key may make **60 requests a minute**. A minute is a calendar minute in
UTC (from :00 to :59), not a sliding window. The 61st request answers
`rate_limited`, with a `Retry-After` header giving the seconds until the next
minute.

The SDKs wait out a rate limit by themselves and try again (see
[Errors and retries](errors.md)). Since the market moves only once a minute,
a bot that reads the market and its portfolio once a minute uses 2 of its 60.

Requests the API refuses before reading the key (a malformed order, for
example) do not count.

## Companies

There are 16 companies. Each has:

| Field | Meaning |
| --- | --- |
| `symbol` | 3 to 5 capital letters or digits, such as `TLSC`. You may send symbols in any case; answers use capitals. |
| `name` | Its name, in the client's language. |
| `sector` | `tech`, `consumer`, `food`, `transport`, `defence`, `media`, `finance` or `energy`. |
| `price` | The price now, with up to 4 decimals. |
| `liquidity` | How deep the market is: buying `liquidity` shares moves the price by a factor of e (×2.718). |
| `max_buy` | The most shares one purchase may take: `floor(liquidity)`. |
| `day_ago`, `week_ago` | The price 24 hours and 7 days ago, or the first known price for a younger company. Can be null. |

## How the market moves

- **Every minute** each price wanders at random, and drifts back towards the
  company's hidden *fair value*, with a half-life of about 6 hours. The fair
  value itself drifts back, over weeks, towards the price the company was
  listed at.
- **News** breaks now and then, about one company or the whole market. It
  moves the price at once (the `shock`, in percent) and moves the fair value
  for good. The API shows the shock but not the fair value.
- **Trades move the price.** Buying pushes it up and selling pushes it down.
  A crowd buying one company lifts it above its fair value, and it falls back
  over the following hours.
- **The market keeps moving even when closed.** Admins can switch trading
  off. Reads still work and `market().open` is `false`; orders answer
  `market_closed`.

Every read brings the market up to the current minute first, so prices are
never stale. The best moment to look is just after a minute starts: the SDKs
have `waitForNextMinute()` / `wait_for_next_minute()` for that.

Price history is kept by the minute for 2 days, by the hour for 30 days, and
by the day after that. `history()` returns at most about 480 points for any
span.

## What a trade costs

Each company has a fixed liquidity `L`. For a company at price `p`:

| | Coins | Price afterwards |
| --- | --- | --- |
| Buying `n` shares | `ceil(p × L × (e^(n/L) − 1) × 1.01)` | `p × e^(n/L)` |
| Selling `n` shares | `floor(p × L × (1 − e^(−n/L)) × 0.99)` | `max(0.01, p × e^(−n/L))` |

- The `× 1.01` and `× 0.99` are **the levy**: the Ministry of Plenty takes
  1% of every trade (`LEVY` in the SDKs).
- Each share you buy costs a little more than the last, because your own
  purchase lifts the price. For small orders (`n` much smaller than `L`) the
  cost is close to `n × p × 1.01`.
- **One purchase can take at most `floor(L)` shares.** Larger purchases
  answer `too_large`. To buy more, place several orders.
- **Sales have no limit**, but each extra share sells for less.
- **Selling right after buying undoes the price move exactly**, so a round
  trip costs only the levy: about 2%.
- **Coins are whole numbers.** Purchases round up and sales round down.

The SDKs compute all of this without a request:

| | TypeScript | Python | C++ |
| --- | --- | --- | --- |
| Cost of buying `n` | `buyQuote(company, n)` | `buy_quote(company, n)` | `dpra::buy_quote(company, n)` |
| Proceeds of selling `n` | `sellQuote(company, n)` | `sell_quote(company, n)` | `dpra::sell_quote(company, n)` |
| Most shares `coins` can buy | `affordableShares(company, coins)` | `affordable_shares(company, coins)` | `dpra::affordable_shares(company, coins)` |

Quotes are estimates: **the server has the last word**. Another citizen may
trade, or the minute may turn, between your quote and your order.

## Orders

An order buys or sells at once, at the market price, and either happens
completely or not at all: nothing is ever partly filled. The answer tells
you the coins paid or received, the price after the trade, and your coins
afterwards (`balance`).

An order can be refused with:

| Code | Why |
| --- | --- |
| `forbidden` | The key is read-only. |
| `invalid_shares` | `shares` is not a whole number of at least 1. |
| `unknown_company` | No company has that symbol. |
| `insufficient_coins` | Not enough coins for the purchase. |
| `not_enough_shares` | Selling more shares than you hold. |
| `too_large` | Buying more than `max_buy` shares in one order. |
| `market_closed` | Trading is switched off. |

**The SDKs never send an order twice.** If the server fails (`500`) or the
connection drops after an order was sent, the order may or may not have
happened. The SDK throws, and your bot can check `trades({ limit: 5 })` to
find out. See [Errors and retries](errors.md#why-orders-are-never-retried).

## Your portfolio

`portfolio()` returns:

- `coins`: your coins now;
- `holdings`: one entry per company you hold, sorted by symbol, with
  `shares`, `cost` (coins paid for the shares still held, levy included; it
  shrinks in proportion after a partial sale), `price`, and `value` (what
  selling them all at once would bring in now, levy and price impact
  included);
- `worth`: `coins` plus every `value`.

So `value / cost − 1` is your gain or loss on a holding if you sold it now.

`trades()` lists your own trades, from the site and from any of your keys,
newest first. `shares` is negative for a sale; `coins` is positive when you
paid and negative when you received.

`leaderboard()` ranks citizens by `profit`: coins from sales, minus coins
spent on purchases, plus what selling the shares still held would bring in.

## News

`news()` lists the latest news, newest first. Each item has an `id` that
grows with every item, a `kind` (such as `ceo_affair`; the same kinds happen
again and again), the `symbol` it is about (or null for the whole market), a
`headline` (null if that kind has no text yet), and the `shock` in percent.

To follow the news, remember the highest `id` you have seen and ask
regularly: `newsSince(id)` / `news_since(id)` return the newer items, oldest
first.

## Languages

Company names and headlines come in English (`en`, the default), Spanish
(`es`) or Catalan (`ca`). Set it once on the client (`lang`) or in the
environment (`DPRA_LANG`). Symbols, codes, sectors and `kind`s never change
with the language.

## What the API does not do yet

These need work on the site first:

- **CORS.** A browser page on another site cannot call the API, so bots run
  on a server or your computer, not in a web page.
- **Limit orders, stop losses and short selling.** Orders are filled at once.
  A bot can imitate a stop loss by checking its holdings every minute, as
  the mean-reversion example does.
- **Push updates** (WebSockets or webhooks). Bots poll, which is fine because
  prices change once a minute.
- **Paper trading.** Use the [sandbox](sandbox.md) to try bots without real
  coins.
