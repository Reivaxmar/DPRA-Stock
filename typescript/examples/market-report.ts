/**
 * Prints a one-off report: who you are, the market's biggest movers, your
 * portfolio, the latest news and the leaderboard. Makes 5 requests and
 * places no orders, so a read-only key is enough.
 *
 *   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com node examples/market-report.ts
 */
import { DpraMarket, sellQuote } from "dpra-market";

const market = DpraMarket.fromEnv();
const [me, { open, at, companies }, portfolio, news, leaders] = await Promise.all([
  market.me(),
  market.market(),
  market.portfolio(),
  market.news({ limit: 5 }),
  market.leaderboard({ limit: 5 }),
]);

const pct = (from: number | null, to: number) => (from ? `${((to / from - 1) * 100).toFixed(1).padStart(6)}%` : "     –");

console.log(`${me.username} · ${me.coins} coins · key "${me.key.name}" (${me.key.can_trade ? "can trade" : "read-only"})`);
console.log(`Market ${open ? "open" : "CLOSED"} at ${at}\n`);

console.log("Symbol  Price      Day     Week  Name");
for (const c of [...companies].sort((a, b) => (b.day_ago ? b.price / b.day_ago : 1) - (a.day_ago ? a.price / a.day_ago : 1))) {
  console.log(`${c.symbol.padEnd(6)} ${c.price.toFixed(2).padStart(7)} ${pct(c.day_ago, c.price)} ${pct(c.week_ago, c.price)}  ${c.name}`);
}

console.log(`\nPortfolio: ${portfolio.coins} coins + holdings = ${portfolio.worth}`);
for (const h of portfolio.holdings) {
  const company = companies.find((c) => c.symbol === h.symbol);
  const oneShare = company ? sellQuote(company, 1)?.coins : undefined;
  console.log(`  ${h.symbol.padEnd(6)} ${String(h.shares).padStart(5)} shares, cost ${h.cost.toFixed(0)}, value ${h.value}${oneShare ? ` (one sells for ${oneShare})` : ""}`);
}

console.log("\nNews:");
for (const n of news) console.log(`  ${n.at.slice(0, 16)} ${(n.symbol ?? "ALL").padEnd(5)} ${n.shock > 0 ? "+" : ""}${n.shock}%  ${n.headline ?? n.kind}`);

console.log("\nLeaderboard:");
for (const l of leaders) console.log(`  ${l.rank}. ${l.username.padEnd(16)} ${l.profit} profit over ${l.trades} trades`);
