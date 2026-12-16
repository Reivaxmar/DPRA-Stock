/**
 * Contract tests against a running site (DESC.md 5.3). They run only with
 * `npm run test:live` and when DPRA_URL and DPRA_TEST_KEY are set. Use a
 * READ-ONLY key for a citizen made for testing, so they can never spend
 * coins. A whole run makes about 15 requests.
 */
import { describe, expect, it } from "vitest";
import { DpraApiError, DpraMarket } from "../../src/index.js";

const url = process.env.DPRA_URL;
const key = process.env.DPRA_TEST_KEY;
const live = Boolean(url && key);

const isTime = (value: unknown) => typeof value === "string" && !Number.isNaN(Date.parse(value));
const isNumberOrNull = (value: unknown) => value === null || typeof value === "number";

describe.skipIf(!live)("the live API", () => {
  const market = live ? new DpraMarket({ apiKey: key!, baseUrl: url! }) : (null as never);

  it("me", async () => {
    const me = await market.me();
    expect(typeof me.username).toBe("string");
    expect(Number.isInteger(me.coins)).toBe(true);
    expect(me.key.prefix).toMatch(/^dpra_[0-9a-f]{6}$/);
    expect(me.key.can_trade).toBe(false); // the test key must be read-only
  });

  it("market and company", async () => {
    const answer = await market.market();
    expect(typeof answer.open).toBe("boolean");
    expect(isTime(answer.at)).toBe(true);
    expect(answer.companies.length).toBeGreaterThan(0);
    for (const c of answer.companies) {
      expect(c.symbol).toMatch(/^[A-Z0-9]{3,5}$/);
      expect(typeof c.name).toBe("string");
      expect(["tech", "consumer", "food", "transport", "defence", "media", "finance", "energy"]).toContain(c.sector);
      expect(typeof c.price).toBe("number");
      expect(typeof c.liquidity).toBe("number");
      expect(c.max_buy).toBe(Math.floor(c.liquidity));
      expect(isNumberOrNull(c.day_ago)).toBe(true);
      expect(isNumberOrNull(c.week_ago)).toBe(true);
    }
    const first = answer.companies[0]!;
    const one = await market.company(first.symbol.toLowerCase());
    expect(one.symbol).toBe(first.symbol);
  });

  it("history", async () => {
    const symbol = (await market.companies())[0]!.symbol;
    const history = await market.history(symbol, { hours: 2 });
    expect(history.symbol).toBe(symbol);
    expect(history.hours).toBe(2);
    for (const point of history.prices) {
      expect(isTime(point.at)).toBe(true);
      expect(typeof point.price).toBe("number");
    }
  });

  it("news", async () => {
    const news = await market.news({ limit: 5 });
    expect(news.length).toBeLessThanOrEqual(5);
    for (const item of news) {
      expect(Number.isInteger(item.id)).toBe(true);
      expect(typeof item.kind).toBe("string");
      expect(item.symbol === null || typeof item.symbol === "string").toBe(true);
      expect(item.headline === null || typeof item.headline === "string").toBe(true);
      expect(typeof item.shock).toBe("number");
      expect(isTime(item.at)).toBe(true);
    }
  });

  it("portfolio, trades and leaderboard", async () => {
    const portfolio = await market.portfolio();
    expect(Number.isInteger(portfolio.coins)).toBe(true);
    expect(portfolio.worth).toBe(portfolio.coins + portfolio.holdings.reduce((sum, h) => sum + h.value, 0));
    const trades = await market.trades({ limit: 5 });
    for (const t of trades) expect(["buy", "sell"]).toContain(t.side);
    const leaders = await market.leaderboard({ limit: 3 });
    leaders.forEach((l, i) => expect(l.rank).toBe(i + 1));
  });

  it("a read-only key may not buy", async () => {
    await expect(market.buy("TLSC", 1)).rejects.toMatchObject({ code: "forbidden", status: 403 });
  });

  it("an unknown symbol", async () => {
    await expect(market.company("ZZZZZ")).rejects.toMatchObject({ code: "unknown_company", status: 404 });
  });

  it("a key that is not one", async () => {
    const stranger = new DpraMarket({ apiKey: `dpra_${"0".repeat(64)}`, baseUrl: url! });
    const error = await stranger.me().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DpraApiError);
    expect(error).toMatchObject({ code: "unauthorized", status: 401 });
  });
});
