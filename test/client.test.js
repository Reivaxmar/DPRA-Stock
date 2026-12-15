import assert from "node:assert/strict";
import test from "node:test";
import { DpraStockClient, DpraStockError } from "../src/index.js";

function response(payload, { status = 200, statusText = "OK" } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    text: async () => (payload === null ? "" : JSON.stringify(payload)),
  };
}

function clientWithFetch(fetch) {
  return new DpraStockClient({
    supabaseUrl: "https://example.supabase.co/",
    anonKey: "public-key",
    accessToken: "user-token",
    fetch,
  });
}

test("market overview calls the public Supabase RPC", async () => {
  let request;
  const client = clientWithFetch(async (url, options) => {
    request = { url, options };
    return response([{ symbol: "TLSC", price: 120 }]);
  });

  assert.deepEqual(await client.getMarketOverview(), [{ symbol: "TLSC", price: 120 }]);
  assert.equal(request.url, "https://example.supabase.co/rest/v1/rpc/market_overview");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer user-token");
});

test("buy normalizes symbols and returns the RPC trade result without retrying", async () => {
  const requests = [];
  const client = clientWithFetch(async (url, options) => {
    requests.push({ url, options });
    return response([{ bought: 2, paid: 51, price: "25.1" }]);
  });

  assert.deepEqual(await client.buy(" tlsc ", 2), {
    bought: 2,
    paid: 51,
    price: "25.1",
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://example.supabase.co/rest/v1/rpc/market_buy");
  assert.deepEqual(JSON.parse(requests[0].options.body), { company: "TLSC", shares: 2 });
});

test("invalid ticker, share count, and history range fail before making a request", async () => {
  let requests = 0;
  const client = clientWithFetch(async () => {
    requests += 1;
    return response([]);
  });

  await assert.rejects(client.buy("bad-symbol", 1), TypeError);
  await assert.rejects(client.sell("TLSC", 0), RangeError);
  assert.throws(() => client.getMarketHistory("TLSC", { hours: 9000 }), RangeError);
  assert.equal(requests, 0);
});

test("Supabase error details are preserved for callers", async () => {
  const client = clientWithFetch(async () =>
    response(
      { code: "P0001", message: "insufficient_coins", details: "balance too low" },
      { status: 400, statusText: "Bad Request" },
    ),
  );

  await assert.rejects(client.buy("TLSC", 1), (error) => {
    assert.ok(error instanceof DpraStockError);
    assert.equal(error.status, 400);
    assert.equal(error.code, "P0001");
    assert.equal(error.message, "insufficient_coins");
    assert.equal(error.details, "balance too low");
    return true;
  });
});

test("password sign-in stores session tokens and uses them for subsequent calls", async () => {
  const requests = [];
  const client = await DpraStockClient.signInWithPassword({
    supabaseUrl: "https://example.supabase.co",
    anonKey: "public-key",
    email: "trader@example.test",
    password: "example-password",
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (url.includes("/auth/v1/token")) {
        return response({
          access_token: "signed-in-token",
          refresh_token: "refresh-token",
          expires_in: 3600,
          user: { id: "user-id" },
        });
      }
      return response([]);
    },
  });

  assert.deepEqual(await client.getCompanies(), []);
  assert.equal(requests[0].url, "https://example.supabase.co/auth/v1/token?grant_type=password");
  assert.equal(requests[1].options.headers.Authorization, "Bearer signed-in-token");
});

test("expired sessions refresh once before parallel API calls", async () => {
  const requests = [];
  const expiredAccessToken = `header.${Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 1 }),
  ).toString("base64url")}.signature`;
  const client = new DpraStockClient({
    supabaseUrl: "https://example.supabase.co",
    anonKey: "public-key",
    accessToken: expiredAccessToken,
    refreshToken: "old-refresh-token",
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (url.includes("grant_type=refresh_token")) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return response({
          access_token: "new-access-token",
          refresh_token: "new-refresh-token",
          expires_in: 3600,
          user: { id: "user-id" },
        });
      }
      return response([]);
    },
  });

  await Promise.all([client.getCompanies(), client.getHoldings()]);
  assert.equal(requests.filter(({ url }) => url.includes("grant_type=refresh_token")).length, 1);
  assert.ok(
    requests
      .filter(({ url }) => url.includes("/rest/v1/"))
      .every(({ options }) => options.headers.Authorization === "Bearer new-access-token"),
  );
});

test("getAccount reads only the authenticated profile and its RLS-scoped holdings", async () => {
  const requests = [];
  const client = clientWithFetch(async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/auth/v1/user")) {
      return response({ id: "current-user" });
    }
    if (url.includes("/rest/v1/profiles?")) {
      return response([{ coins: 125 }]);
    }
    if (url.includes("/rest/v1/market_holdings?")) {
      return response([{ symbol: "TLSC", shares: 2, cost: "40.00" }]);
    }
    throw new Error(`Unexpected request: ${url}`);
  });

  assert.deepEqual(await client.getAccount(), {
    user: { id: "current-user" },
    coins: 125,
    holdings: [{ symbol: "TLSC", shares: 2, cost: 40 }],
  });
  const profileRequest = requests.find(({ url }) => url.includes("/rest/v1/profiles?"));
  assert.ok(profileRequest.url.includes("id=eq.current-user"));
  assert.equal(profileRequest.options.headers.Authorization, "Bearer user-token");
});
