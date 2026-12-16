import { vi } from "vitest";
import { DpraMarket, type DpraMarketOptions } from "../src/index.js";

export const KEY = `dpra_${"ab12".repeat(16)}`;
export const BASE = "https://dpra.test";

export type Call = { url: URL; method: string; headers: Record<string, string>; body: unknown };
type Reply = Response | Error | (() => Response | Error);

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

/** A fake fetch that answers with `replies` in order (the last one repeats) and records each call. */
export function fakeFetch(...replies: Reply[]) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (input: string, init: RequestInit) => {
    calls.push({
      url: new URL(input),
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    });
    const next = replies[Math.min(calls.length - 1, replies.length - 1)];
    const reply = typeof next === "function" ? next() : next;
    if (reply instanceof Error) throw reply;
    return reply!.clone();
  });
  return { fetch, calls };
}

export function client(fetch: DpraMarketOptions["fetch"], options: Partial<DpraMarketOptions> = {}) {
  return new DpraMarket({ apiKey: KEY, baseUrl: BASE, fetch, ...options });
}
