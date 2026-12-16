import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DpraApiError, DpraMarket, isDpraApiError } from "../src/index.js";
import { BASE, KEY, client, fakeFetch, json, untilTimer } from "./helpers.js";

const COMPANY = {
  symbol: "TLSC",
  name: "Telescreen Industries",
  sector: "tech",
  price: 120.5,
  liquidity: 500,
  max_buy: 500,
  day_ago: 110,
  week_ago: null,
};

describe("the constructor", () => {
  it("accepts a well-formed key, trims it, and strips trailing slashes", () => {
    const market = new DpraMarket({ apiKey: `  ${KEY}\n`, baseUrl: `${BASE}///`, fetch: vi.fn() });
    expect(market.baseUrl).toBe(BASE);
    expect(market.lang).toBe("en");
    expect(market.retries).toBe(2);
  });

  it.each(["", "dpra_123", `dpra_${"A".repeat(64)}`, `DPRA_${"a".repeat(64)}`, `dpra_${"a".repeat(65)}`, `sk_${"a".repeat(64)}`])(
    "refuses the malformed key %j without repeating it",
    (apiKey) => {
      let error: unknown;
      try {
        new DpraMarket({ apiKey, baseUrl: BASE, fetch: vi.fn() });
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toContain("/games/market/bots");
      if (apiKey) expect((error as Error).message).not.toContain(apiKey);
    },
  );

  it("refuses an empty baseUrl", () => {
    expect(() => new DpraMarket({ apiKey: KEY, baseUrl: " / ", fetch: vi.fn() })).toThrow(/baseUrl/);
    expect(() => new DpraMarket({ apiKey: KEY, baseUrl: "", fetch: vi.fn() })).toThrow(/baseUrl/);
  });

  it("never shows the key", () => {
    const market = client(vi.fn());
    expect(String(market)).not.toContain(KEY);
    expect(JSON.stringify(market)).not.toContain(KEY);
  });
});

describe("fromEnv", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reads DPRA_API_KEY, DPRA_URL and DPRA_LANG", () => {
    vi.stubEnv("DPRA_API_KEY", KEY);
    vi.stubEnv("DPRA_URL", `${BASE}/`);
    vi.stubEnv("DPRA_LANG", "ca");
    const market = DpraMarket.fromEnv({ fetch: vi.fn() });
    expect(market.baseUrl).toBe(BASE);
    expect(market.lang).toBe("ca");
  });

  it("lets options win over the environment", () => {
    vi.stubEnv("DPRA_API_KEY", "nonsense");
    vi.stubEnv("DPRA_URL", "https://elsewhere.test");
    const market = DpraMarket.fromEnv({ apiKey: KEY, baseUrl: BASE, lang: "es", fetch: vi.fn() });
    expect(market.baseUrl).toBe(BASE);
    expect(market.lang).toBe("es");
  });

  it("says what is missing", () => {
    vi.stubEnv("DPRA_API_KEY", "");
    vi.stubEnv("DPRA_URL", "");
    expect(() => DpraMarket.fromEnv()).toThrow(/DPRA_API_KEY/);
    vi.stubEnv("DPRA_API_KEY", KEY);
    expect(() => DpraMarket.fromEnv()).toThrow(/DPRA_URL/);
  });
});

describe("requests and answers", () => {
  const cases = [
    { name: "me", run: (m: DpraMarket) => m.me(), path: "/api/v1/me", query: {}, answer: { username: "Winston", coins: 1, key: {} } },
    { name: "market", run: (m: DpraMarket) => m.market(), path: "/api/v1/market", query: { lang: "es" }, answer: { open: true, at: "x", companies: [COMPANY] } },
    { name: "companies", run: (m: DpraMarket) => m.companies(), path: "/api/v1/market", query: { lang: "es" }, answer: { open: true, at: "x", companies: [COMPANY] }, returns: [COMPANY] },
    { name: "company", run: (m: DpraMarket) => m.company("tl/sc"), path: "/api/v1/market/tl%2Fsc", query: { lang: "es" }, answer: COMPANY },
    { name: "history", run: (m: DpraMarket) => m.history("TLSC", { hours: 48 }), path: "/api/v1/market/TLSC/history", query: { hours: "48" }, answer: { symbol: "TLSC", hours: 48, prices: [] } },
    { name: "history default", run: (m: DpraMarket) => m.history("TLSC"), path: "/api/v1/market/TLSC/history", query: {}, answer: { symbol: "TLSC", hours: 24, prices: [] } },
    { name: "news", run: (m: DpraMarket) => m.news({ symbol: "TLSC", limit: 5, before: 99 }), path: "/api/v1/news", query: { symbol: "TLSC", limit: "5", before: "99", lang: "es" }, answer: { news: [{ id: 1 }] }, returns: [{ id: 1 }] },
    { name: "news default", run: (m: DpraMarket) => m.news(), path: "/api/v1/news", query: { lang: "es" }, answer: { news: [] }, returns: [] },
    { name: "portfolio", run: (m: DpraMarket) => m.portfolio(), path: "/api/v1/portfolio", query: {}, answer: { coins: 1, holdings: [], worth: 1 } },
    { name: "trades", run: (m: DpraMarket) => m.trades({ limit: 3 }), path: "/api/v1/trades", query: { limit: "3" }, answer: { trades: [{ id: 7 }] }, returns: [{ id: 7 }] },
    { name: "leaderboard", run: (m: DpraMarket) => m.leaderboard({ limit: 2 }), path: "/api/v1/leaderboard", query: { limit: "2" }, answer: { leaders: [{ rank: 1 }] }, returns: [{ rank: 1 }] },
  ];

  it.each(cases)("$name", async ({ run, path, query, answer, returns }) => {
    const { fetch, calls } = fakeFetch(json({ ...answer, extra_field: "ignored" }));
    const result = await run(client(fetch, { lang: "es" }));
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.method).toBe("GET");
    expect(call!.url.origin + call!.url.pathname).toBe(BASE + path);
    expect(Object.fromEntries(call!.url.searchParams)).toEqual(query);
    expect(call!.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(call!.headers.accept).toBe("application/json");
    expect(call!.headers["content-type"]).toBeUndefined();
    expect(result).toEqual(returns ?? { ...answer, extra_field: "ignored" });
  });

  it.each([
    ["buy", (m: DpraMarket) => m.buy("TLSC", 5), "buy"],
    ["sell", (m: DpraMarket) => m.sell("TLSC", 5), "sell"],
    ["order", (m: DpraMarket) => m.order("TLSC", "sell", 5), "sell"],
  ] as const)("%s posts an order", async (_name, run, side) => {
    const answer = { symbol: "TLSC", side, shares: 5, coins: 610, price: 121.71, balance: 3390 };
    const { fetch, calls } = fakeFetch(json(answer));
    expect(await run(client(fetch))).toEqual(answer);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.url.toString()).toBe(`${BASE}/api/v1/orders`);
    expect(calls[0]!.headers["content-type"]).toBe("application/json");
    expect(calls[0]!.body).toEqual({ symbol: "TLSC", side, shares: 5 });
  });
});

describe("errors", () => {
  it("turns an error body into a DpraApiError", async () => {
    const { fetch } = fakeFetch(json({ error: "insufficient_coins", message: "Not enough coins for this purchase." }, 409));
    const error = await client(fetch).buy("TLSC", 1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DpraApiError);
    expect(error).toMatchObject({ code: "insufficient_coins", status: 409, message: "Not enough coins for this purchase.", retryAfter: null });
    expect(isDpraApiError(error, "insufficient_coins")).toBe(true);
    expect(isDpraApiError(error, "forbidden")).toBe(false);
  });

  it("calls a body that is not JSON failed, naming the method, path and status", async () => {
    const { fetch } = fakeFetch(new Response("<html>Bad gateway</html>", { status: 418 }));
    const error = (await client(fetch).me().catch((e: unknown) => e)) as DpraApiError;
    expect(error.code).toBe("failed");
    expect(error.status).toBe(418);
    expect(error.message).toContain("GET /me");
    expect(error.message).toContain("418");
    expect(error.message).not.toContain(KEY);
  });

  it("reads retryAfter from the header", async () => {
    const { fetch } = fakeFetch(json({ error: "rate_limited", message: "Too many" }, 429, { "retry-after": "17" }));
    const error = (await client(fetch, { retries: 0 }).me().catch((e: unknown) => e)) as DpraApiError;
    expect(error.code).toBe("rate_limited");
    expect(error.retryAfter).toBe(17);
  });

  it("never puts the key in a network error", async () => {
    const { fetch } = fakeFetch(new TypeError("fetch failed"));
    const error = (await client(fetch).buy("TLSC", 1).catch((e: unknown) => e)) as DpraApiError;
    expect(error.code).toBe("network");
    expect(error.status).toBe(0);
    expect(error.message).not.toContain(KEY);
  });
});

describe("retries", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
  afterEach(() => vi.useRealTimers());

  it("waits for Retry-After on 429, then succeeds", async () => {
    const { fetch, calls } = fakeFetch(json({ error: "rate_limited" }, 429, { "retry-after": "3" }), json({ coins: 1, holdings: [], worth: 1 }));
    const promise = client(fetch).portfolio();
    await untilTimer();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toEqual({ coins: 1, holdings: [], worth: 1 });
    expect(calls).toHaveLength(2);
  });

  it("waits 5 s on 429 without Retry-After, even for an order", async () => {
    const order = { symbol: "TLSC", side: "buy", shares: 1, coins: 1, price: 1, balance: 1 };
    const { fetch, calls } = fakeFetch(json({ error: "rate_limited" }, 429), json(order));
    const promise = client(fetch).buy("TLSC", 1);
    await untilTimer();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toEqual(order);
  });

  it("tries a GET that gets a 500 retries + 1 times, backing off 1 s, 2 s", async () => {
    const { fetch, calls } = fakeFetch(json({ error: "failed" }, 500));
    const promise = client(fetch).me().catch((e: unknown) => e);
    await untilTimer();
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await untilTimer();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toHaveLength(3);
    expect(await promise).toMatchObject({ code: "failed", status: 500 });
  });

  it.each([502, 504])("retries a GET on %i with a body that is not JSON", async (status) => {
    const { fetch, calls } = fakeFetch(new Response("gateway", { status }), json({ news: [] }));
    const promise = client(fetch).news();
    await untilTimer();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(promise).resolves.toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it("retries a GET after a network error", async () => {
    const { fetch, calls } = fakeFetch(new TypeError("socket hang up"), json({ leaders: [] }));
    const promise = client(fetch).leaderboard();
    await untilTimer();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(promise).resolves.toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it("tries a POST that gets a 500 exactly once", async () => {
    const { fetch, calls } = fakeFetch(json({ error: "failed" }, 500));
    const error = await client(fetch, { retries: 5 }).buy("TLSC", 1).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "failed", status: 500 });
    expect(calls).toHaveLength(1);
  });

  it("tries a POST that hits a network error exactly once", async () => {
    const { fetch, calls } = fakeFetch(new TypeError("fetch failed"));
    const error = await client(fetch, { retries: 5 }).sell("TLSC", 1).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "network", status: 0 });
    expect(calls).toHaveLength(1);
  });

  it.each([
    [503, "market_closed"],
    [400, "bad_request"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "unknown_company"],
    [409, "not_enough_shares"],
    [422, "too_large"],
  ])("does not retry %i %s", async (status, code) => {
    const { fetch, calls } = fakeFetch(json({ error: code, message: code }, status));
    const error = await client(fetch).company("TLSC").catch((e: unknown) => e);
    expect(error).toMatchObject({ code, status });
    expect(calls).toHaveLength(1);
  });

  it("does not retry at all with retries: 0", async () => {
    const { fetch, calls } = fakeFetch(json({ error: "failed" }, 500));
    await client(fetch, { retries: 0 }).me().catch(() => undefined);
    expect(calls).toHaveLength(1);
  });
});

describe("extras", () => {
  it("allTrades pages back with before until the list ends", async () => {
    const page = (ids: number[]) => json({ trades: ids.map((id) => ({ id })) });
    const { fetch, calls } = fakeFetch(page([9, 8]), page([7, 6]), page([5]));
    const ids: number[] = [];
    for await (const trade of client(fetch).allTrades({ pageSize: 2 })) ids.push(trade.id);
    expect(ids).toEqual([9, 8, 7, 6, 5]);
    expect(calls.map((c) => c.url.searchParams.get("before"))).toEqual([null, "8", "6"]);
  });

  it("allNews stops on an empty page", async () => {
    const { fetch, calls } = fakeFetch(json({ news: [{ id: 3 }, { id: 2 }] }), json({ news: [] }));
    const ids: number[] = [];
    for await (const item of client(fetch).allNews({ pageSize: 2, symbol: "TLSC" })) ids.push(item.id);
    expect(ids).toEqual([3, 2]);
    expect(calls[1]!.url.searchParams.get("symbol")).toBe("TLSC");
  });

  it("newsSince returns newer items, oldest first", async () => {
    const { fetch, calls } = fakeFetch(json({ news: [{ id: 12 }, { id: 11 }, { id: 10 }, { id: 9 }] }));
    const items = await client(fetch).newsSince(10);
    expect(items.map((n) => n.id)).toEqual([11, 12]);
    expect(calls).toHaveLength(1);
  });

  it("waitForNextMinute resolves just after the next minute", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2026-12-16T10:00:42.000Z"));
    let done = false;
    const promise = client(vi.fn()).waitForNextMinute().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(18_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(done).toBe(true);
    vi.useRealTimers();
  });
});
