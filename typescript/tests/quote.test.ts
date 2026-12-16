import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEVY, affordableShares, buyQuote, maxBuy, sellQuote } from "../src/index.js";

type Case = {
  price: number;
  liquidity: number;
  shares: number;
  buy: { coins: number; after: number } | null;
  sell: { coins: number; after: number };
  coins: number;
  affordable: number;
};
const table = JSON.parse(readFileSync(new URL("../../testdata/quotes.json", import.meta.url), "utf8")) as {
  cases: Case[];
  invalidShares: number[];
  nonPositiveCoins: number[];
};

describe("quotes match the site (DESC.md 5.2)", () => {
  it.each(table.cases)("price $price, liquidity $liquidity, $shares shares", (c) => {
    const company = { price: c.price, liquidity: c.liquidity };
    const buy = buyQuote(company, c.shares);
    if (c.buy === null) expect(buy).toBeNull();
    else {
      expect(buy?.coins).toBe(c.buy.coins);
      expect(buy?.after).toBeCloseTo(c.buy.after, 9);
      expect(buy?.shares).toBe(c.shares);
    }
    const sell = sellQuote(company, c.shares);
    expect(sell?.coins).toBe(c.sell.coins);
    expect(sell?.after).toBeCloseTo(c.sell.after, 9);
    expect(affordableShares(company, c.coins)).toBe(c.affordable);
  });

  it("refuses shares that are not a whole number of at least 1", () => {
    for (const shares of table.invalidShares) {
      expect(buyQuote({ price: 10, liquidity: 100 }, shares)).toBeNull();
      expect(sellQuote({ price: 10, liquidity: 100 }, shares)).toBeNull();
    }
  });

  it("affords nothing with no coins", () => {
    for (const coins of table.nonPositiveCoins) expect(affordableShares({ price: 10, liquidity: 100 }, coins)).toBe(0);
  });

  it("never affords more than one purchase may take", () => {
    expect(affordableShares({ price: 1, liquidity: 50.5 }, 1e12)).toBe(50);
    expect(maxBuy({ price: 1, liquidity: 50.5 })).toBe(50);
  });

  it("is the largest affordable n", () => {
    const company = { price: 37.25, liquidity: 812.5 };
    for (const coins of [1, 50, 999, 12_345, 80_000]) {
      const n = affordableShares(company, coins);
      if (n > 0) expect(buyQuote(company, n)!.coins).toBeLessThanOrEqual(coins);
      if (n < maxBuy(company)) expect(buyQuote(company, n + 1)!.coins).toBeGreaterThan(coins);
    }
  });

  it("a round trip costs only the levy", () => {
    const company = { price: 100, liquidity: 1000 };
    const buy = buyQuote(company, 100)!;
    const sell = sellQuote({ ...company, price: buy.after }, 100)!;
    expect(sell.after).toBeCloseTo(100, 9);
    expect(LEVY).toBe(0.01);
    expect(buy.coins - sell.coins).toBeLessThan(buy.coins * 2 * LEVY + 2);
  });
});
