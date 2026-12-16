/**
 * A mean-reversion bot (DESC.md 4.7).
 *
 * Every 5 minutes:
 *   - sell any holding whose value is 5% above its cost (take the profit) or
 *     10% below it (cut the loss);
 *   - buy the company furthest below its price a day ago, with a tenth of
 *     the coins.
 *
 * Orders are only printed unless DPRA_LIVE=1.
 *
 *   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com node examples/mean-reversion.ts
 */
import { DpraMarket, affordableShares, isDpraApiError, runBot } from "dpra-market";

const live = process.env.DPRA_LIVE === "1";
const market = DpraMarket.fromEnv();
const controller = new AbortController();
process.on("SIGINT", () => controller.abort());

console.log(`Mean reversion on ${market.baseUrl}${live ? "" : " (dry run: set DPRA_LIVE=1 to trade)"}`);

await runBot({
  client: market,
  every: Number(process.env.DPRA_EVERY_MS ?? 5 * 60_000),
  signal: controller.signal,
  async tick(m, turn) {
    const [{ open, companies }, portfolio] = await Promise.all([m.market(), m.portfolio()]);
    console.log(`\nTurn ${turn}: ${portfolio.coins} coins, worth ${portfolio.worth}`);
    if (!open) return console.log("The market is closed; waiting.");

    for (const holding of portfolio.holdings) {
      const change = holding.value / holding.cost - 1;
      if (change >= 0.05 || change <= -0.1) {
        console.log(`Sell ${holding.shares} ${holding.symbol}: value ${holding.value} against cost ${holding.cost.toFixed(0)} (${(change * 100).toFixed(1)}%)`);
        if (live) await m.sell(holding.symbol, holding.shares);
      }
    }

    // The company that has fallen furthest since yesterday.
    const fallen = companies
      .filter((c) => c.day_ago)
      .map((c) => ({ company: c, change: c.price / c.day_ago! - 1 }))
      .sort((a, b) => a.change - b.change)[0];
    if (!fallen || fallen.change >= 0) return console.log("Nothing is below yesterday's price.");

    const shares = affordableShares(fallen.company, portfolio.coins / 10);
    if (shares < 1) return console.log(`A tenth of the coins cannot buy one ${fallen.company.symbol}.`);
    console.log(`Buy ${shares} ${fallen.company.symbol} at ${fallen.company.price} (${(fallen.change * 100).toFixed(1)}% in a day)`);
    if (live) {
      const result = await m.buy(fallen.company.symbol, shares);
      console.log(`Paid ${result.coins}; ${result.balance} coins left.`);
    }
  },
  onError(error) {
    if (isDpraApiError(error, "insufficient_coins", "not_enough_shares", "too_large", "market_closed")) {
      console.warn(`Order refused: ${error.code}`);
    } else {
      console.error(error);
    }
  },
});
