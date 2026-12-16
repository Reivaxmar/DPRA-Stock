#!/usr/bin/env node
/**
 * The DPRA market sandbox: a local, fake copy of the site's /api/v1, for
 * trying bots without spending real coins. No dependencies: Node 18+.
 *
 *   node sandbox/server.mjs                 # http://localhost:8787
 *   PORT=9000 SANDBOX_MINUTE_MS=5000 node sandbox/server.mjs
 *
 * Then point any SDK at it:
 *
 *   DPRA_URL=http://localhost:8787 DPRA_API_KEY=dpra_<64 hex digits> ...
 *
 * How it differs from the real site:
 *   - Any well-formed key works, and each key is its own citizen, starting
 *     with SANDBOX_COINS coins (10 000 by default). Keys starting with
 *     `dpra_ffff` are read-only. The key `dpra_` + 64 zeros is "deleted"
 *     and answers 401.
 *   - The market moves every SANDBOX_MINUTE_MS ms (60 000 by default), so
 *     you can speed time up. Prices wander and drift back to a fair value;
 *     news breaks at random. The numbers are made up.
 *   - Trades use the real formulas (DESC.md 2.4): the same costs, levy and
 *     max_buy.
 *   - The rate limit (60 requests a minute per key) is the same.
 *   - POST /sandbox/close and /sandbox/open switch trading off and on;
 *     POST /sandbox/news?symbol=TLSC&shock=-5 makes news break now.
 *   - Everything lives in memory and is lost when the server stops.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 8787);
const MINUTE = Number(process.env.SANDBOX_MINUTE_MS ?? 60_000);
const START_COINS = Number(process.env.SANDBOX_COINS ?? 10_000);
const LEVY = 0.01;

// ----------------------------------------------------------------- the market

const COMPANIES = [
  ["TLSC", "Telescreen Industries", "tech", 120, 500],
  ["SPKW", "Speakwrite Systems", "tech", 64, 700],
  ["ATZR", "ATZAR Machines", "tech", 210, 300],
  ["VGIN", "Victory Gin", "consumer", 9, 1666.6667],
  ["VCIG", "Victory Cigarettes", "consumer", 14, 1200],
  ["RAZR", "Razor Blade Co.", "consumer", 3.5, 2500],
  ["PLTY", "Plenty Grain Collective", "food", 42, 595.2381],
  ["CHOC", "Chocolate Ration Co.", "food", 30, 1666.6667],
  ["PIGS", "Animal Farm Holdings", "food", 77, 450],
  ["AIR1", "Airstrip One Railways", "transport", 55, 800],
  ["FORT", "Floating Fortress Shipyards", "defence", 310, 250],
  ["HATE", "Two Minutes Hate Media", "media", 22, 1100],
  ["NWSP", "Newspeak Press", "media", 18, 1300],
  ["TWO2", "Two Plus Two Accounting", "finance", 95, 520],
  ["LOTT", "Prole Lottery", "finance", 0.5, 300],
  ["MHOL", "Memory Hole Disposal", "energy", 33, 900],
].map(([symbol, name, sector, price, liquidity]) => ({ symbol, name, sector, price, liquidity, fair: price, history: [] }));
const bySymbol = new Map(COMPANIES.map((c) => [c.symbol, c]));

const HEADLINES = {
  viral_hit: [+6, "{company}'s new product goes viral overnight."],
  guidance_blowout: [+8, "{company} raises its forecast far above expectations."],
  acquired: [+12, "{company} agrees to be bought at a premium."],
  iconic_ad: [+4, "{company}'s advertisement becomes a national catchphrase."],
  ceo_affair: [-4, "{company}'s chief executive resigns over a relationship with a subordinate."],
  data_breach: [-6, "{company} admits that hackers took its customers' data."],
  strike: [-3, "Workers at {company} walk out."],
  spreadsheet_error: [-7, "{company}'s results were wrong: someone sorted one column of a spreadsheet."],
  flash_crash: [-5, "The whole market falls in minutes, then nobody can say why."],
  chocolate_ration: [+3, "The chocolate ration is raised to 20 grammes. Markets rejoice."],
};
const news = [];
let nextNewsId = 1;
let open = true;
let marketMinute = Math.floor(Date.now() / MINUTE);

const round4 = (x) => Math.round(x * 10_000) / 10_000;
const gaussian = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

function breakNews(symbol, shock, kind) {
  const company = symbol ? bySymbol.get(symbol) : null;
  const kinds = Object.keys(HEADLINES).filter(
    (k) => (symbol ? k !== "flash_crash" && k !== "chocolate_ration" : true) && (shock === undefined || Math.sign(HEADLINES[k][0]) === Math.sign(shock)),
  );
  kind ??= symbol ? kinds[Math.floor(Math.random() * kinds.length)] : shock !== undefined ? (shock < 0 ? "flash_crash" : "chocolate_ration") : Math.random() < 0.5 ? "flash_crash" : "chocolate_ration";
  shock ??= HEADLINES[kind]?.[0] ?? 0;
  for (const c of company ? [company] : COMPANIES) {
    c.price = Math.max(0.01, round4(c.price * (1 + shock / 100)));
    c.fair *= 1 + shock / 200;
  }
  news.push({ id: nextNewsId++, kind, symbol: company?.symbol ?? null, shock, at: new Date().toISOString() });
}

/** Brings the market up to the current minute, as every read on the site does. */
function advance() {
  const now = Math.floor(Date.now() / MINUTE);
  for (; marketMinute < now; marketMinute += 1) {
    for (const c of COMPANIES) {
      const pull = Math.log(c.fair / c.price) * (Math.LN2 / 360); // half-life about 6 hours
      c.price = Math.max(0.01, round4(c.price * Math.exp(pull + 0.004 * gaussian())));
      c.history.push({ minute: marketMinute + 1, price: c.price });
      if (c.history.length > 3 * 24 * 60) c.history.shift();
    }
    if (Math.random() < 0.15) {
      const target = Math.random() < 0.85 ? COMPANIES[Math.floor(Math.random() * COMPANIES.length)].symbol : null;
      breakNews(target);
    }
  }
}
for (const c of COMPANIES) c.history.push({ minute: marketMinute - 7 * 24 * 60, price: c.price });

function priceAgo(c, minutes) {
  const at = marketMinute - minutes;
  let found = null;
  for (const point of c.history) if (point.minute <= at) found = point.price;
  return found ?? c.history[0]?.price ?? null;
}

const apiCompany = (c) => ({
  symbol: c.symbol,
  name: c.name,
  sector: c.sector,
  price: c.price,
  liquidity: c.liquidity,
  max_buy: Math.floor(c.liquidity),
  day_ago: priceAgo(c, 24 * 60),
  week_ago: priceAgo(c, 7 * 24 * 60),
});

const buyCost = (c, n) => Math.ceil(c.price * c.liquidity * Math.expm1(n / c.liquidity) * (1 + LEVY));
const sellGain = (c, n) => Math.floor(c.price * c.liquidity * -Math.expm1(-n / c.liquidity) * (1 - LEVY));

// ------------------------------------------------------------------ citizens

const citizens = new Map();
const requestsThisMinute = new Map();

function citizenFor(key) {
  if (!citizens.has(key)) {
    citizens.set(key, {
      username: `sandbox_${key.slice(5, 11)}`,
      coins: START_COINS,
      holdings: new Map(),
      trades: [],
      key: { name: "Sandbox key", prefix: key.slice(0, 11), can_trade: !key.startsWith("dpra_ffff") },
    });
  }
  return citizens.get(key);
}
let nextTradeId = 1;

// ---------------------------------------------------------------------- http

const ERRORS = {
  unauthorized: [401, "Send a valid API key: Authorization: Bearer dpra_..."],
  forbidden: [403, "This key can only read. Make a key with trading on to buy and sell."],
  bad_request: [400, "The request is not valid."],
  invalid_shares: [400, "Shares must be a whole number of at least 1."],
  unknown_company: [404, "No company has that symbol."],
  not_found: [404, "Nothing here."],
  insufficient_coins: [409, "Not enough coins for this purchase."],
  not_enough_shares: [409, "Not enough shares to sell."],
  too_large: [422, "One purchase can move a price by at most a factor of e: buy fewer shares."],
  rate_limited: [429, "Too many requests: a key may make 60 a minute."],
  market_closed: [503, "The market is closed for trading. Prices still move."],
  failed: [500, "Something went wrong."],
};

class ApiError extends Error {
  constructor(code, message = ERRORS[code][1], headers = {}) {
    super(message);
    this.code = code;
    this.headers = headers;
  }
}

function intParam(params, name, fallback, min, max) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new ApiError("bad_request", `${name} must be a whole number.`);
  return Math.min(max, Math.max(min, value));
}

function authenticate(req) {
  const token = /^Bearer\s+(dpra_[0-9a-f]{64})\s*$/i.exec(req.headers.authorization ?? "")?.[1];
  if (!token || token === `dpra_${"0".repeat(64)}`) throw new ApiError("unauthorized");
  const minute = Math.floor(Date.now() / 60_000);
  const seen = requestsThisMinute.get(token);
  const count = seen?.minute === minute ? seen.count + 1 : 1;
  requestsThisMinute.set(token, { minute, count });
  if (count > 60) throw new ApiError("rate_limited", undefined, { "Retry-After": String(60 - new Date().getUTCSeconds()) });
  return citizenFor(token);
}

function portfolioOf(citizen) {
  const holdings = [...citizen.holdings.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([symbol, h]) => {
      const c = bySymbol.get(symbol);
      return { symbol, shares: h.shares, cost: round4(h.cost), price: c.price, value: sellGain(c, h.shares) };
    });
  return { coins: citizen.coins, holdings, worth: citizen.coins + holdings.reduce((sum, h) => sum + h.value, 0) };
}

/** Checks an order's body, as the site does before it reads the key. */
function parseOrder(body) {
  const symbol = typeof body?.symbol === "string" ? body.symbol.trim().toUpperCase() : "";
  const { side, shares } = body ?? {};
  if (!symbol || (side !== "buy" && side !== "sell")) {
    throw new ApiError("bad_request", 'Send JSON: { "symbol": "TLSC", "side": "buy" or "sell", "shares": 10 }.');
  }
  if (typeof shares !== "number" || !Number.isInteger(shares) || shares < 1) throw new ApiError("invalid_shares");
  return { symbol, side, shares };
}

function order(citizen, { symbol, side, shares }) {
  {
    if (!citizen.key.can_trade) throw new ApiError("forbidden");
    if (!open) throw new ApiError("market_closed");
    advance();
    const c = bySymbol.get(symbol);
    if (!c) throw new ApiError("unknown_company");
    const holding = citizen.holdings.get(symbol) ?? { shares: 0, cost: 0 };
    let coins;
    if (side === "buy") {
      if (shares > Math.floor(c.liquidity)) throw new ApiError("too_large");
      coins = buyCost(c, shares);
      if (coins > citizen.coins) throw new ApiError("insufficient_coins");
      citizen.coins -= coins;
      c.price = round4(c.price * Math.exp(shares / c.liquidity));
      citizen.holdings.set(symbol, { shares: holding.shares + shares, cost: holding.cost + coins });
    } else {
      if (shares > holding.shares) throw new ApiError("not_enough_shares");
      coins = sellGain(c, shares);
      citizen.coins += coins;
      c.price = Math.max(0.01, round4(c.price * Math.exp(-shares / c.liquidity)));
      const left = holding.shares - shares;
      if (left === 0) citizen.holdings.delete(symbol);
      else citizen.holdings.set(symbol, { shares: left, cost: (holding.cost * left) / holding.shares });
    }
    citizen.trades.push({
      id: nextTradeId++,
      symbol,
      side,
      shares: side === "buy" ? shares : -shares,
      coins: side === "buy" ? coins : -coins,
      price: c.price,
      at: new Date().toISOString(),
    });
    return { symbol, side, shares, coins, price: c.price, balance: citizen.coins };
  }
}

function route(req, url, body) {
  const path = url.pathname.replace(/\/+$/, "");
  const params = url.searchParams;

  if (req.method === "POST" && path === "/sandbox/close") return (open = false), { open };
  if (req.method === "POST" && path === "/sandbox/open") return (open = true), { open };
  if (req.method === "POST" && path === "/sandbox/news") {
    const symbol = params.get("symbol")?.toUpperCase() || null;
    if (symbol && !bySymbol.has(symbol)) throw new ApiError("unknown_company");
    breakNews(symbol, params.has("shock") ? Number(params.get("shock")) : undefined);
    return news.at(-1);
  }

  if (req.method === "POST" && path === "/api/v1/orders") {
    // Like the site: the body is checked before the key.
    let parsed = null;
    try {
      parsed = JSON.parse(body);
    } catch {}
    const parsedOrder = parseOrder(parsed);
    return order(authenticate(req), parsedOrder);
  }
  if (req.method !== "GET" || !path.startsWith("/api/v1/")) throw new ApiError("not_found");

  // Check parameters before the key, as the site does.
  const hours = path.endsWith("/history") ? intParam(params, "hours", 24, 1, 8784) : null;
  const limits = { "/api/v1/news": [20, 100], "/api/v1/trades": [50, 200], "/api/v1/leaderboard": [10, 50] }[path];
  const limit = limits ? intParam(params, "limit", limits[0], 1, limits[1]) : null;
  const before = path === "/api/v1/news" || path === "/api/v1/trades" ? intParam(params, "before", 0, 1, Number.MAX_SAFE_INTEGER) : 0;

  const citizen = authenticate(req);
  advance();

  if (path === "/api/v1/me") return { username: citizen.username, coins: citizen.coins, key: citizen.key };
  if (path === "/api/v1/market") return { open, at: new Date().toISOString(), companies: COMPANIES.map(apiCompany) };
  if (path === "/api/v1/portfolio") return portfolioOf(citizen);
  if (path === "/api/v1/news") {
    const symbol = params.get("symbol")?.trim().toUpperCase() || null;
    const items = news
      .filter((n) => (!symbol || n.symbol === symbol) && (!before || n.id < before))
      .slice(-limit)
      .reverse()
      .map((n) => ({ ...n, headline: HEADLINES[n.kind]?.[1].replaceAll("{company}", n.symbol ? bySymbol.get(n.symbol).name : "") ?? null }));
    return { news: items };
  }
  if (path === "/api/v1/trades") {
    return { trades: citizen.trades.filter((t) => !before || t.id < before).slice(-limit).reverse() };
  }
  if (path === "/api/v1/leaderboard") {
    const leaders = [...citizens.values()]
      .filter((c) => c.trades.length > 0)
      .map((c) => {
        const holdings = portfolioOf(c).holdings.reduce((sum, h) => sum + h.value, 0);
        const flow = c.trades.reduce((sum, t) => sum - t.coins, 0);
        return { username: c.username, profit: flow + holdings, holdings, trades: c.trades.length };
      })
      .sort((a, b) => b.profit - a.profit)
      .slice(0, limit)
      .map((row, i) => ({ rank: i + 1, ...row }));
    return { leaders };
  }

  const match = /^\/api\/v1\/market\/([^/]+)(\/history)?$/.exec(path);
  if (match) {
    const c = bySymbol.get(decodeURIComponent(match[1]).trim().toUpperCase());
    if (!c) throw new ApiError("unknown_company");
    if (!match[2]) return apiCompany(c);
    const from = marketMinute - hours * 60;
    const points = c.history.filter((p) => p.minute > from);
    const step = Math.max(1, Math.ceil(points.length / 480));
    const prices = points
      .filter((_, i) => (points.length - 1 - i) % step === 0)
      .map((p) => ({ at: new Date(p.minute * MINUTE).toISOString(), price: p.price }));
    return { symbol: c.symbol, hours, prices };
  }
  throw new ApiError("not_found");
}

const server = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    let status = 200;
    let payload;
    let headers = {};
    try {
      payload = route(req, url, body);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "failed";
      if (!(error instanceof ApiError)) console.error(error);
      status = ERRORS[code][0];
      payload = { error: code, message: error.message || ERRORS[code][1] };
      headers = error.headers ?? {};
    }
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(payload));
    if (process.env.SANDBOX_QUIET !== "1") console.log(`${req.method} ${url.pathname}${url.search} → ${status}`);
  });
});

server.listen(PORT, () => {
  console.log(`DPRA market sandbox on http://localhost:${PORT} (a market minute is ${MINUTE} ms).`);
  console.log(`Try: DPRA_URL=http://localhost:${PORT} DPRA_API_KEY=dpra_${"1".repeat(64)}`);
});
