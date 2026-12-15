const DEFAULT_TIMEOUT_MS = 15_000;
const COMPANY_SYMBOL = /^[A-Z0-9]{3,5}$/;

export class DpraStockError extends Error {
  constructor(message, { status, code, details, hint, cause } = {}) {
    super(message, { cause });
    this.name = "DpraStockError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.hint = hint;
  }
}

export class DpraStockClient {
  #supabaseUrl;
  #anonKey;
  #accessToken;
  #refreshToken;
  #expiresAt;
  #user;
  #fetch;
  #timeoutMs;
  #refreshPromise;

  constructor({
    supabaseUrl,
    anonKey,
    accessToken,
    refreshToken,
    expiresAt,
    fetch: fetchImplementation = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  }) {
    if (typeof supabaseUrl !== "string" || !supabaseUrl.trim()) {
      throw new TypeError("supabaseUrl is required");
    }
    if (typeof anonKey !== "string" || !anonKey.trim()) {
      throw new TypeError("anonKey is required");
    }
    if (typeof fetchImplementation !== "function") {
      throw new TypeError("A fetch implementation is required");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
      throw new TypeError("timeoutMs must be a positive integer");
    }

    this.#supabaseUrl = supabaseUrl.replace(/\/+$/, "");
    this.#anonKey = anonKey;
    this.#accessToken = accessToken;
    this.#refreshToken = refreshToken;
    this.#expiresAt = expiresAt ?? (accessToken ? tokenExpiration(accessToken) : undefined);
    this.#fetch = fetchImplementation;
    this.#timeoutMs = timeoutMs;
  }

  static async signInWithPassword({
    supabaseUrl,
    anonKey,
    email,
    password,
    fetch: fetchImplementation,
    timeoutMs,
  }) {
    if (typeof email !== "string" || !email.trim()) {
      throw new TypeError("email is required");
    }
    if (typeof password !== "string" || !password) {
      throw new TypeError("password is required");
    }

    const client = new DpraStockClient({
      supabaseUrl,
      anonKey,
      fetch: fetchImplementation,
      timeoutMs,
    });
    const session = await client.#send("auth/v1/token?grant_type=password", {
      method: "POST",
      body: { email, password },
    });
    client.#setSession(session);
    return client;
  }

  static async fromEnvironment({ env = process.env, fetch: fetchImplementation, timeoutMs } = {}) {
    const supabaseUrl = env.SUPABASE_URL;
    const anonKey = env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY are required");
    }

    if (env.DPRA_ACCESS_TOKEN) {
      return new DpraStockClient({
        supabaseUrl,
        anonKey,
        accessToken: env.DPRA_ACCESS_TOKEN,
        refreshToken: env.DPRA_REFRESH_TOKEN,
        fetch: fetchImplementation,
        timeoutMs,
      });
    }

    if (!env.DPRA_EMAIL || !env.DPRA_PASSWORD) {
      throw new Error("Set DPRA_ACCESS_TOKEN or both DPRA_EMAIL and DPRA_PASSWORD");
    }
    return DpraStockClient.signInWithPassword({
      supabaseUrl,
      anonKey,
      email: env.DPRA_EMAIL,
      password: env.DPRA_PASSWORD,
      fetch: fetchImplementation,
      timeoutMs,
    });
  }

  async #send(path, { method = "GET", body } = {}) {
    const headers = {
      apikey: this.#anonKey,
      Authorization: `Bearer ${this.#accessToken || this.#anonKey}`,
      Accept: "application/json",
    };
    const options = {
      method,
      headers,
      signal: AbortSignal.timeout(this.#timeoutMs),
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await this.#fetch(`${this.#supabaseUrl}/${path}`, options);
    } catch (error) {
      throw new DpraStockError(`Supabase request failed: ${error.message}`, {
        cause: error,
      });
    }

    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }
    if (!response.ok) {
      const message =
        payload?.message ||
        payload?.msg ||
        payload?.error_description ||
        payload?.error ||
        response.statusText ||
        `Supabase request failed with status ${response.status}`;
      throw new DpraStockError(message, {
        status: response.status,
        code: payload?.code,
        details: payload?.details,
        hint: payload?.hint,
      });
    }
    return payload;
  }

  #setSession(session) {
    if (!session?.access_token) {
      throw new DpraStockError("Supabase authentication response has no access token");
    }
    this.#accessToken = session.access_token;
    this.#refreshToken = session.refresh_token;
    this.#expiresAt = session.expires_at
      ? session.expires_at * 1000
      : Date.now() + (session.expires_in || 3600) * 1000;
    this.#user = session.user;
  }

  async #refreshIfNeeded() {
    if (!this.#refreshToken || !this.#expiresAt || this.#expiresAt > Date.now() + 60_000) {
      return;
    }
    if (!this.#refreshPromise) {
      this.#refreshPromise = this.#send("auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: { refresh_token: this.#refreshToken },
      })
        .then((session) => this.#setSession(session))
        .finally(() => {
          this.#refreshPromise = undefined;
        });
    }
    await this.#refreshPromise;
  }

  async #request(path, options) {
    await this.#refreshIfNeeded();
    return this.#send(path, options);
  }

  async currentUser() {
    if (this.#user) return this.#user;
    this.#user = await this.#request("auth/v1/user");
    return this.#user;
  }

  getCompanies() {
    const query = new URLSearchParams({
      select: "symbol,sector,price,listing_price,volatility,depth,position",
      order: "position.asc",
    });
    return this.#request(`rest/v1/market_companies?${query}`);
  }

  getMarketOverview() {
    return this.#request("rest/v1/rpc/market_overview", {
      method: "POST",
      body: {},
    });
  }

  getMarketHistory(symbol, { hours = 24 } = {}) {
    const company = normalizeSymbol(symbol);
    if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 366) {
      throw new RangeError("hours must be an integer from 1 to 8784");
    }
    return this.#request("rest/v1/rpc/market_history", {
      method: "POST",
      body: { company, hours },
    });
  }

  getNews({ symbol, limit = 50 } = {}) {
    validateLimit(limit, 100, "limit");
    const query = new URLSearchParams({
      select: "id,kind,symbol,shock,fair,published_at",
      order: "published_at.desc",
      limit: String(limit),
    });
    if (symbol !== undefined) query.set("symbol", `eq.${normalizeSymbol(symbol)}`);
    return this.#request(`rest/v1/market_news?${query}`);
  }

  async getAccount() {
    const user = await this.currentUser();
    if (!user?.id) {
      throw new DpraStockError("Supabase did not return an authenticated user");
    }
    const profileQuery = new URLSearchParams({
      select: "coins",
      id: `eq.${user.id}`,
      limit: "1",
    });
    const holdingsQuery = new URLSearchParams({
      select: "symbol,shares,cost",
      order: "symbol.asc",
    });
    const [profiles, holdings] = await Promise.all([
      this.#request(`rest/v1/profiles?${profileQuery}`),
      this.#request(`rest/v1/market_holdings?${holdingsQuery}`),
    ]);
    if (!profiles?.[0]) {
      throw new DpraStockError("No DPRA profile was found for the authenticated user");
    }
    return {
      user,
      coins: profiles[0].coins,
      holdings: holdings.map((holding) => ({
        ...holding,
        cost: Number(holding.cost),
      })),
    };
  }

  getHoldings() {
    const query = new URLSearchParams({
      select: "symbol,shares,cost",
      order: "symbol.asc",
    });
    return this.#request(`rest/v1/market_holdings?${query}`);
  }

  getTrades({ limit = 50 } = {}) {
    validateLimit(limit, 1000, "limit");
    const query = new URLSearchParams({
      select: "id,symbol,shares,coins,price,traded_at",
      order: "traded_at.desc",
      limit: String(limit),
    });
    return this.#request(`rest/v1/market_trades?${query}`);
  }

  getLeaderboard({ limit = 10 } = {}) {
    validateLimit(limit, 50, "limit");
    return this.#request("rest/v1/rpc/market_leaderboard", {
      method: "POST",
      body: { how_many: limit },
    });
  }

  advanceMarket() {
    return this.#request("rest/v1/rpc/market_advance", {
      method: "POST",
      body: {},
    });
  }

  buy(symbol, shares) {
    return this.#trade("market_buy", symbol, shares);
  }

  sell(symbol, shares) {
    return this.#trade("market_sell", symbol, shares);
  }

  async #trade(operation, symbol, shares) {
    const company = normalizeSymbol(symbol);
    if (!Number.isInteger(shares) || shares < 1) {
      throw new RangeError("shares must be a positive integer");
    }
    const result = await this.#request(`rest/v1/rpc/${operation}`, {
      method: "POST",
      body: { company, shares },
    });
    return result?.[0] ?? null;
  }
}

function normalizeSymbol(symbol) {
  if (typeof symbol !== "string") {
    throw new TypeError("symbol must be a string");
  }
  const normalized = symbol.trim().toUpperCase();
  if (!COMPANY_SYMBOL.test(normalized)) {
    throw new TypeError("symbol must contain 3 to 5 letters or digits");
  }
  return normalized;
}

function validateLimit(value, max, name) {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new RangeError(`${name} must be an integer from 1 to ${max}`);
  }
}

function tokenExpiration(token) {
  try {
    const payload = token.split(".")[1];
    const exp = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).exp;
    return Number.isFinite(exp) ? exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}
