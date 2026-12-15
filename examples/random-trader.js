import { DpraStockClient } from "../src/index.js";

if (process.env.DPRA_ENABLE_TRADING !== "true") {
  throw new Error("Set DPRA_ENABLE_TRADING=true to enable live trades");
}

const intervalMs = Number(process.env.DPRA_INTERVAL_MS || 60_000);
if (!Number.isInteger(intervalMs) || intervalMs < 1_000) {
  throw new Error("DPRA_INTERVAL_MS must be an integer of at least 1000");
}

const client = await DpraStockClient.fromEnvironment();
let running = false;

async function tradeOnce() {
  if (running) return;
  running = true;
  try {
    const [companies, account] = await Promise.all([
      client.getMarketOverview(),
      client.getAccount(),
    ]);
    if (companies.length === 0) {
      throw new Error("The market returned no listed companies");
    }

    const company = companies[Math.floor(Math.random() * companies.length)];
    const holding = account.holdings.find((item) => item.symbol === company.symbol);
    const shouldSell = holding?.shares > 0 && Math.random() < 0.5;
    const result = shouldSell
      ? await client.sell(company.symbol, 1)
      : await client.buy(company.symbol, 1);
    console.log(
      `${new Date().toISOString()} ${shouldSell ? "sold" : "bought"} 1 ${company.symbol}: ${JSON.stringify(result)}`,
    );
  } catch (error) {
    console.error(`${new Date().toISOString()} trading cycle failed:`, error);
  } finally {
    running = false;
  }
}

console.log(`Random trader started; trading every ${intervalMs}ms. Press Ctrl+C to stop.`);
const timer = setInterval(tradeOnce, intervalMs);
await tradeOnce();

function stop() {
  clearInterval(timer);
  console.log("Random trader stopped.");
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
