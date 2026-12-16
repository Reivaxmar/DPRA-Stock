/**
 * Trades on the news: buys a little of a company right after good news
 * (a positive shock of at least DPRA_MIN_SHOCK percent, 3 by default), and
 * sells all of it right after bad news. Prices drift back towards their
 * fair value afterwards, so this is a gamble on news moving the fair value.
 *
 * Orders are only printed unless DPRA_LIVE=1.
 *
 *   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com node examples/news-trader.ts
 */
import { DpraMarket, affordableShares, isDpraApiError, runBot } from "dpra-market";

const live = process.env.DPRA_LIVE === "1";
const minShock = Number(process.env.DPRA_MIN_SHOCK ?? 3);
const market = DpraMarket.fromEnv();
const controller = new AbortController();
process.on("SIGINT", () => controller.abort());

let lastId = (await market.news({ limit: 1 }))[0]?.id ?? 0;
console.log(`Waiting for news after #${lastId}${live ? "" : " (dry run: set DPRA_LIVE=1 to trade)"}`);

await runBot({
  client: market,
  signal: controller.signal,
  async tick(m) {
    // Sleep until just after the minute turns, when news has broken.
    await m.waitForNextMinute({ signal: controller.signal });
    const fresh = await m.newsSince(lastId);
    if (fresh.length === 0) return;
    lastId = fresh.at(-1)!.id;

    const portfolio = await m.portfolio();
    for (const item of fresh) {
      console.log(`#${item.id} ${item.symbol ?? "MARKET"} ${item.shock}%: ${item.headline ?? item.kind}`);
      if (!item.symbol) continue;
      const held = portfolio.holdings.find((h) => h.symbol === item.symbol);
      if (item.shock <= -minShock && held) {
        console.log(`  sell all ${held.shares} ${held.symbol}`);
        if (live) await m.sell(held.symbol, held.shares);
      } else if (item.shock >= minShock) {
        const company = await m.company(item.symbol);
        const shares = affordableShares(company, portfolio.coins / 20);
        if (shares < 1) continue;
        console.log(`  buy ${shares} ${company.symbol} at ${company.price}`);
        if (live) await m.buy(company.symbol, shares);
      }
    }
  },
  onError(error) {
    console.error(isDpraApiError(error) ? `${error.code}: ${error.message}` : error);
  },
});
