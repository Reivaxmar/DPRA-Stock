/**
 * Posts market news to a Discord channel as it breaks.
 *
 * It uses a Discord *webhook*, so it needs no Discord library and no bot
 * account: in Discord, open the channel's settings → Integrations →
 * Webhooks → New Webhook, and copy its URL. A read-only DPRA key is enough.
 *
 *   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com \
 *   DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/... \
 *   node examples/discord-news.ts
 *
 * Optional: DPRA_LANG=es|ca for headlines in Spanish or Catalan, and
 * DPRA_NEWS_BACKFILL=3 to post the latest 3 items at start.
 */
import { DpraMarket, runBot } from "dpra-market";
import type { Company, NewsItem } from "dpra-market";

const webhook = process.env.DISCORD_WEBHOOK_URL;
if (!webhook) throw new Error("Set DISCORD_WEBHOOK_URL to a Discord webhook's URL.");
const backfill = Number(process.env.DPRA_NEWS_BACKFILL ?? 0);

const market = DpraMarket.fromEnv();
const controller = new AbortController();
process.on("SIGINT", () => controller.abort());

/** Sends one message to the webhook, waiting out Discord's own rate limit. */
async function post(payload: unknown): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(webhook!, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.ok) return;
    if (response.status === 429) {
      const { retry_after } = (await response.json().catch(() => ({ retry_after: 2 }))) as { retry_after?: number };
      await new Promise((resolve) => setTimeout(resolve, (retry_after ?? 2) * 1_000));
      continue;
    }
    throw new Error(`Discord answered ${response.status}: ${await response.text()}`);
  }
}

function embed(item: NewsItem, companies: Map<string, Company>) {
  const company = item.symbol ? companies.get(item.symbol) : undefined;
  const arrow = item.shock > 0 ? "📈" : item.shock < 0 ? "📉" : "📰";
  const shock = `${item.shock > 0 ? "+" : ""}${item.shock.toFixed(1)}%`;
  return {
    title: `${arrow} ${company ? `${company.name} (${company.symbol})` : "The whole market"} ${shock}`,
    description: item.headline ?? item.kind.replaceAll("_", " "),
    color: item.shock > 0 ? 0x2e8b57 : item.shock < 0 ? 0xc0392b : 0x7f8c8d,
    fields: company ? [{ name: "Price now", value: String(company.price), inline: true }] : [],
    timestamp: item.at,
    footer: { text: `DPRA market · ${item.kind}` },
  };
}

// Start from the newest item, so a restart does not repost old news.
const latest = await market.news({ limit: Math.max(1, backfill) });
let lastId = backfill > 0 ? (latest.at(-1)?.id ?? 1) - 1 : (latest[0]?.id ?? 0);
console.log(`Watching news after #${lastId}. Ctrl+C to stop.`);

await runBot({
  client: market,
  every: Number(process.env.DPRA_EVERY_MS ?? 60_000),
  signal: controller.signal,
  async tick(m) {
    const fresh = await m.newsSince(lastId);
    if (fresh.length === 0) return;
    const companies = new Map((await m.companies()).map((c) => [c.symbol, c]));
    // Discord takes up to 10 embeds per message.
    for (let i = 0; i < fresh.length; i += 10) {
      const batch = fresh.slice(i, i + 10);
      await post({ username: "DPRA Market", embeds: batch.map((item) => embed(item, companies)) });
      lastId = batch.at(-1)!.id;
    }
    console.log(`Posted ${fresh.length} item(s); last #${lastId}.`);
  },
});
