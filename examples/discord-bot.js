import { Client as DiscordClient, GatewayIntentBits } from "discord.js";
import { DpraStockClient } from "../src/index.js";

const discordToken = process.env.DPRA_DISCORD_TOKEN;
const allowedUsers = new Set(
  (process.env.DPRA_DISCORD_ALLOWED_USERS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean),
);
const tradingEnabled = process.env.DPRA_ENABLE_TRADING === "true";

if (!discordToken) throw new Error("DPRA_DISCORD_TOKEN is required");
if (allowedUsers.size === 0) {
  throw new Error("Set DPRA_DISCORD_ALLOWED_USERS to one or more trusted Discord user IDs");
}

const stock = await DpraStockClient.fromEnvironment();
const discord = new DiscordClient({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

discord.on("messageCreate", async (message) => {
  if (message.author.bot || !message.content.startsWith("!dpra")) return;
  if (!allowedUsers.has(message.author.id)) {
    await message.reply("You are not allowed to use this bot.");
    return;
  }

  const [command, symbol, sharesText] = message.content.trim().split(/\s+/).slice(1);
  try {
    if (command === "market") {
      const companies = await stock.getMarketOverview();
      await message.reply(
        companies.map(({ symbol: ticker, price }) => `${ticker}: ${price}`).join(" | "),
      );
    } else if (command === "portfolio") {
      const account = await stock.getAccount();
      const holdings =
        account.holdings.map(({ symbol: ticker, shares }) => `${ticker} ×${shares}`).join(", ") ||
        "none";
      await message.reply(`Balance: ${account.coins} coins. Holdings: ${holdings}`);
    } else if (command === "buy" || command === "sell") {
      if (!tradingEnabled) {
        await message.reply("Trading is disabled; set DPRA_ENABLE_TRADING=true to enable it.");
        return;
      }
      const shares = Number(sharesText);
      const result =
        command === "buy"
          ? await stock.buy(symbol, shares)
          : await stock.sell(symbol, shares);
      await message.reply(`${command} result: ${JSON.stringify(result)}`);
    } else {
      await message.reply(
        "Commands: !dpra market, !dpra portfolio, !dpra buy <SYMBOL> <SHARES>, !dpra sell <SYMBOL> <SHARES>",
      );
    }
  } catch (error) {
    console.error(`Discord command failed for ${message.author.id}:`, error);
    await message.reply(`Request failed: ${error.message}`);
  }
});

discord.once("ready", () => console.log(`Discord bot ready as ${discord.user.tag}`));
await discord.login(discordToken);
