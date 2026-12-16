import { DpraApiError, type ApiErrorCode } from "./errors.js";
import { sleep } from "./sleep.js";
import type { Company, History, Language, Leader, Market, Me, NewsItem, OrderResult, Portfolio, Side, Trade } from "./types.js";

/** The shape of `fetch` the client needs. Pass your own for tests or old runtimes. */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Options for `new DpraMarket(...)`. */
export type DpraMarketOptions = {
  /** A key from the site's /games/market/bots page: `dpra_` and 64 hex digits. */
  apiKey: string;
  /** The site's address, without /api/v1, such as `https://dpra.example.com`. */
  baseUrl: string;
  /** The language of company names and headlines. English by default. */
  lang?: Language;
  /** Extra attempts after a failure that is safe to retry. 2 by default. */
  retries?: number;
  /** Milliseconds before a request is given up as a network error. 30 000 by default; 0 for none. */
  timeout?: number;
  /** A `fetch` to use instead of the global one. */
  fetch?: FetchLike;
};

export type HistoryOptions = { hours?: number };
export type NewsOptions = { symbol?: string; limit?: number; before?: number };
export type TradesOptions = { limit?: number; before?: number };
export type LeaderboardOptions = { limit?: number };

type Query = Record<string, string | number | undefined>;

const KEY_PATTERN = /^dpra_[0-9a-f]{64}$/;
const KEY_HELP = "Make one on the site's /games/market/bots page.";

/** Reads an environment variable where there is a `process.env` (Node, Bun), and nothing elsewhere. */
function env(name: string): string | undefined {
  const process = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const value = process?.env?.[name];
  return value === undefined || value === "" ? undefined : value;
}

/**
 * A client for the DPRA market API.
 *
 * ```ts
 * const market = new DpraMarket({ apiKey: process.env.DPRA_API_KEY!, baseUrl: "https://dpra.example.com" });
 * const { companies } = await market.market();
 * await market.buy("TLSC", 5);
 * ```
 */
export class DpraMarket {
  /** The site's address, without trailing slashes. */
  readonly baseUrl: string;
  /** The language sent with `market`, `company`, `companies` and `news`. */
  readonly lang: Language;
  /** Extra attempts after a failure that is safe to retry. */
  readonly retries: number;
  /** Milliseconds before a request is given up. */
  readonly timeout: number;

  // A private field, so the key never shows in console.log or JSON.stringify.
  readonly #apiKey: string;
  readonly #fetch: FetchLike;

  constructor(options: DpraMarketOptions) {
    const apiKey = typeof options?.apiKey === "string" ? options.apiKey.trim() : "";
    if (!KEY_PATTERN.test(apiKey)) {
      throw new TypeError(`apiKey must be "dpra_" followed by 64 lowercase hex digits. ${KEY_HELP}`);
    }
    const baseUrl = typeof options.baseUrl === "string" ? options.baseUrl.trim().replace(/\/+$/, "") : "";
    if (!baseUrl) throw new TypeError("baseUrl is required: the site's address, such as https://dpra.example.com.");
    const retries = options.retries ?? 2;
    if (!Number.isInteger(retries) || retries < 0) throw new TypeError("retries must be a whole number of 0 or more.");

    this.#apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.lang = options.lang ?? "en";
    this.retries = retries;
    this.timeout = options.timeout ?? 30_000;
    if (!options.fetch && typeof globalThis.fetch !== "function") {
      throw new TypeError("No fetch found: use Node 18 or newer, or pass one with the fetch option.");
    }
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  /**
   * A client from the environment: `DPRA_API_KEY`, `DPRA_URL`, and optionally
   * `DPRA_LANG`. Options passed here win over the environment. Reads
   * `process.env` only where it exists.
   */
  static fromEnv(options: Partial<DpraMarketOptions> = {}): DpraMarket {
    const apiKey = options.apiKey ?? env("DPRA_API_KEY");
    const baseUrl = options.baseUrl ?? env("DPRA_URL");
    if (!apiKey) throw new TypeError(`Set DPRA_API_KEY to your API key. ${KEY_HELP}`);
    if (!baseUrl) throw new TypeError("Set DPRA_URL to the site's address, such as https://dpra.example.com.");
    const lang = options.lang ?? (env("DPRA_LANG") as Language | undefined);
    return new DpraMarket({ ...options, apiKey, baseUrl, ...(lang ? { lang } : {}) });
  }

  // ---------------------------------------------------------------- reads

  /** `GET /me`: the key's citizen, their coins, and what the key may do. */
  me(): Promise<Me> {
    return this.request("GET", "/me");
  }

  /** `GET /market`: every company, whether trading is open, and the server's time. */
  market(): Promise<Market> {
    return this.request("GET", "/market", { lang: this.lang });
  }

  /** `GET /market`, only the companies. */
  async companies(): Promise<Company[]> {
    return (await this.market()).companies;
  }

  /** `GET /market/{symbol}`: one company. Throws `unknown_company` if there is none. */
  company(symbol: string): Promise<Company> {
    return this.request("GET", `/market/${encodeURIComponent(symbol)}`, { lang: this.lang });
  }

  /** `GET /market/{symbol}/history`: prices over the last `hours` hours (24 by default), oldest first. */
  history(symbol: string, options: HistoryOptions = {}): Promise<History> {
    return this.request("GET", `/market/${encodeURIComponent(symbol)}/history`, { hours: options.hours });
  }

  /** `GET /news`: the latest news, newest first. */
  async news(options: NewsOptions = {}): Promise<NewsItem[]> {
    const answer = await this.request<{ news: NewsItem[] }>("GET", "/news", {
      symbol: options.symbol,
      limit: options.limit,
      before: options.before,
      lang: this.lang,
    });
    return answer.news;
  }

  /** `GET /portfolio`: the citizen's coins, holdings and worth. */
  portfolio(): Promise<Portfolio> {
    return this.request("GET", "/portfolio");
  }

  /** `GET /trades`: the citizen's own trades, newest first. */
  async trades(options: TradesOptions = {}): Promise<Trade[]> {
    const answer = await this.request<{ trades: Trade[] }>("GET", "/trades", { limit: options.limit, before: options.before });
    return answer.trades;
  }

  /** `GET /leaderboard`: the citizens who have made the most from the market. */
  async leaderboard(options: LeaderboardOptions = {}): Promise<Leader[]> {
    const answer = await this.request<{ leaders: Leader[] }>("GET", "/leaderboard", { limit: options.limit });
    return answer.leaders;
  }

  // --------------------------------------------------------------- orders

  /** Buys `shares` shares at the market price. Needs a key that can trade. Never retried after a 500 or a network error. */
  buy(symbol: string, shares: number): Promise<OrderResult> {
    return this.order(symbol, "buy", shares);
  }

  /** Sells `shares` shares at the market price. Needs a key that can trade. Never retried after a 500 or a network error. */
  sell(symbol: string, shares: number): Promise<OrderResult> {
    return this.order(symbol, "sell", shares);
  }

  /** `POST /orders`: buys or sells at once. The order happens completely or not at all. */
  order(symbol: string, side: Side, shares: number): Promise<OrderResult> {
    return this.request("POST", "/orders", undefined, { symbol, side, shares });
  }

  // --------------------------------------------------------------- extras

  /** Every trade, newest first, paging back with `before` until the list ends. */
  async *allTrades(options: { pageSize?: number } = {}): AsyncGenerator<Trade> {
    const limit = options.pageSize ?? 200;
    let before: number | undefined;
    for (;;) {
      const page = await this.trades({ limit, before });
      yield* page;
      const last = page.at(-1);
      if (page.length < limit || !last) return;
      before = last.id;
    }
  }

  /** Every piece of news, newest first, paging back with `before` until the list ends. */
  async *allNews(options: { symbol?: string; pageSize?: number } = {}): AsyncGenerator<NewsItem> {
    const limit = options.pageSize ?? 100;
    let before: number | undefined;
    for (;;) {
      const page = await this.news({ symbol: options.symbol, limit, before });
      yield* page;
      const last = page.at(-1);
      if (page.length < limit || !last) return;
      before = last.id;
    }
  }

  /**
   * News with an `id` greater than `id`, **oldest first**, so they can be
   * handled in the order they happened. Reads at most `max` items (500 by
   * default): the newest ones, if there are more.
   */
  async newsSince(id: number, options: { symbol?: string; max?: number } = {}): Promise<NewsItem[]> {
    const max = options.max ?? 500;
    const found: NewsItem[] = [];
    for await (const item of this.allNews({ symbol: options.symbol, pageSize: Math.min(100, Math.max(1, max)) })) {
      if (item.id <= id || found.length >= max) break;
      found.push(item);
    }
    return found.reverse();
  }

  /**
   * Resolves just after the next minute starts (UTC, by this machine's
   * clock), when prices have moved. `margin` is how long after the minute,
   * in ms: 1 000 by default. Resolves at once if `signal` is aborted.
   */
  waitForNextMinute(options: { margin?: number; signal?: AbortSignal } = {}): Promise<void> {
    const margin = options.margin ?? 1_000;
    const now = Date.now();
    const next = Math.floor(now / 60_000) * 60_000 + 60_000 + margin;
    return sleep(next - now, options.signal);
  }

  // ------------------------------------------------------------- requests

  /** A string that never shows the key. */
  toString(): string {
    return `DpraMarket(${this.baseUrl})`;
  }

  private async request<T>(method: "GET" | "POST", path: string, query: Query = {}, body?: unknown): Promise<T> {
    const url = new URL(`${this.baseUrl}/api/v1${path}`);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${this.#apiKey}`,
    };
    if (body !== undefined) headers["content-type"] = "application/json";
    const where = `${method} ${path}`;
    const isRead = method === "GET";

    for (let attempt = 0; ; attempt += 1) {
      const canRetry = attempt < this.retries;
      const backoff = 1_000 * 2 ** attempt;

      let status: number;
      let text: string;
      let retryAfterHeader: string | null;
      try {
        const init: RequestInit = { method, headers };
        if (body !== undefined) init.body = JSON.stringify(body);
        if (this.timeout > 0 && typeof AbortSignal.timeout === "function") init.signal = AbortSignal.timeout(this.timeout);
        const response = await this.#fetch(url.toString(), init);
        status = response.status;
        retryAfterHeader = response.headers.get("retry-after");
        text = await response.text();
      } catch (cause) {
        // No answer: for an order we cannot know whether it happened, so never send it again.
        if (isRead && canRetry) {
          await sleep(backoff);
          continue;
        }
        const reason = cause instanceof Error ? cause.message : String(cause);
        throw new DpraApiError("network", 0, `${where}: no answer from the server (${reason}).`, null, { cause });
      }

      let json: unknown;
      let isJson = true;
      try {
        json = JSON.parse(text);
      } catch {
        isJson = false;
      }
      const payload = isJson && json !== null && typeof json === "object" ? (json as Record<string, unknown>) : null;

      if (status >= 200 && status < 300 && payload) return payload as T;

      const retryAfter = parseRetryAfter(retryAfterHeader);
      const apiCode = typeof payload?.error === "string" ? (payload.error as ApiErrorCode) : null;
      const code: ApiErrorCode = apiCode ?? (status === 429 ? "rate_limited" : "failed");
      const message =
        typeof payload?.message === "string" && payload.message
          ? payload.message
          : `${where} answered ${status}${isJson ? "" : " with a body that is not JSON"}.`;

      // Rate limited: the server refused before doing anything, so even an order is safe to send again.
      if (status === 429 && canRetry) {
        await sleep((retryAfter ?? 5) * 1_000);
        continue;
      }
      // A server failure: retry reads only. An order may have happened before the failure.
      if (isRead && canRetry && (status === 500 || status === 502 || status === 504 || (!payload && (status >= 500 || status < 300)))) {
        await sleep(backoff);
        continue;
      }
      throw new DpraApiError(code, status, message, retryAfter);
    }
  }
}

function parseRetryAfter(header: string | null): number | null {
  if (header === null) return null;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, Math.ceil((date - Date.now()) / 1_000));
}
