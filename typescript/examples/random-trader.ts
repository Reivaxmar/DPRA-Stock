/**
 * A random trader: every minute it flips a coin, picks a random company,
 * and buys or sells a random, small number of shares. A way to see the SDK
 * work, not a way to get rich: each trade pays the 1% levy.
 *
 * Safety rails:
 *   - orders are only printed unless DPRA_LIVE=1;
 *   - it never spends more than DPRA_MAX_SPEND coins per trade (100 by default);
 *   - it stops after DPRA_TURNS turns (30 by default), or on Ctrl+C.
 *
 *   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com node examples/random-trader.ts
 */
import { DpraMarket, affordableShares, buyQuote, runBot, sellQuote } from "dpra-market";
import type { Company } from "dpra-market";

const live = process.env.DPRA_LIVE === "1";
const maxSpend = Number(process.env.DPRA_MAX_SPEND ?? 100);
const turns = Number(process.env.DPRA_TURNS ?? 30);

const market = DpraMarket.fromEnv();
const controller = new AbortController();
process.on("SIGINT", () => controller.abort());

const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)]!;
const between = (low: number, high: number) => low + Math.floor(Math.random() * (high - low + 1));

console.log(`Random trader: ${turns} turns, at most ${maxSpend} coins a trade${live ? "" : " (dry run: set DPRA_LIVE=1 to trade)"}`);

await runBot({
  client: market,
  every: Number(process.env.DPRA_EVERY_MS ?? 60_000),
  turns,
  signal: controller.signal,
  async tick(m, turn) {
    const [{ open, companies }, portfolio] = await Promise.all([m.market(), m.portfolio()]);
    if (!open) return console.log(`Turn ${turn}: the market is closed.`);

    const wantsToSell = portfolio.holdings.length > 0 && Math.random() < 0.5;
    if (wantsToSell) {
      const holding = pick(portfolio.holdings);
      const company = companies.find((c) => c.symbol === holding.symbol)!;
      const shares = between(1, holding.shares);
      const quote = sellQuote(company, shares)!;
      console.log(`Turn ${turn}: sell ${shares} ${holding.symbol}, expecting ${quote.coins} coins`);
      if (live) console.log("  ->", await m.sell(holding.symbol, shares));
      return;
    }

    const company: Company = pick(companies);
    const most = affordableShares(company, Math.min(maxSpend, portfolio.coins));
    if (most < 1) return console.log(`Turn ${turn}: cannot afford ${company.symbol} at ${company.price}`);
    const shares = between(1, most);
    const quote = buyQuote(company, shares)!;
    console.log(`Turn ${turn}: buy ${shares} ${company.symbol}, expecting to pay ${quote.coins} coins`);
    if (live) console.log("  ->", await m.buy(company.symbol, shares));
  },
});

const final = await market.portfolio();
console.log(`Done. ${final.coins} coins, worth ${final.worth}.`);
