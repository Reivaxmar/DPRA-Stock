import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DpraApiError, runBot } from "../src/index.js";

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
afterEach(() => vi.useRealTimers());

/** Runs fake time forward until `promise` settles. */
async function drive<T>(promise: Promise<T>): Promise<T> {
  let settled = false;
  void promise.finally(() => (settled = true));
  while (!settled) await vi.advanceTimersByTimeAsync(10);
  return promise;
}

describe("runBot", () => {
  it("runs the first turn at once and the next ones every ms apart", async () => {
    const starts: number[] = [];
    const t0 = Date.now();
    const done = runBot({ client: "c", every: 1_000, turns: 3, tick: () => void starts.push(Date.now() - t0) });
    await vi.advanceTimersByTimeAsync(0);
    expect(starts).toEqual([0]);
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(starts).toEqual([0, 1_000, 2_000]);
  });

  it("passes the client and a turn number from 1", async () => {
    const seen: [string, number][] = [];
    await drive(runBot({ client: "c", every: 0, turns: 2, tick: (c, turn) => void seen.push([c, turn]) }));
    expect(seen).toEqual([["c", 1], ["c", 2]]);
  });

  it("measures every from the start of a turn, and starts at once after a long turn", async () => {
    const starts: number[] = [];
    const t0 = Date.now();
    const durations = [400, 1_500, 0];
    const done = runBot({
      client: null,
      every: 1_000,
      turns: 3,
      tick: async () => {
        starts.push(Date.now() - t0);
        await new Promise((r) => setTimeout(r, durations[starts.length - 1]));
      },
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await done;
    expect(starts.slice(0, 2)).toEqual([0, 1_000]);
    // The third turn starts at once after the long second one (a timer of 0 ms may take 1 ms).
    expect(starts[2]).toBeGreaterThanOrEqual(2_500);
    expect(starts[2]).toBeLessThanOrEqual(2_501);
  });

  it("never overlaps turns", async () => {
    let running = 0;
    let most = 0;
    const done = runBot({
      client: null,
      every: 10,
      turns: 5,
      tick: async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((r) => setTimeout(r, 50));
        running -= 1;
      },
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await done;
    expect(most).toBe(1);
  });

  it("survives a failing turn, logging it by default", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let turns = 0;
    await drive(runBot({
      client: null,
      every: 0,
      turns: 3,
      tick: () => {
        turns += 1;
        if (turns === 1) throw new Error("boom");
      },
    }));
    expect(turns).toBe(3);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it("stops on unauthorized", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let turns = 0;
    await drive(runBot({
      client: null,
      every: 0,
      turns: 10,
      tick: () => {
        turns += 1;
        throw new DpraApiError("unauthorized", 401, "gone");
      },
    }));
    expect(turns).toBe(1);
    log.mockRestore();
  });

  it("stops when onError returns stop, and goes on otherwise", async () => {
    const errors: number[] = [];
    let turns = 0;
    await drive(runBot({
      client: null,
      every: 0,
      tick: () => {
        turns += 1;
        throw new Error("x");
      },
      onError: (_error, turn) => {
        errors.push(turn);
        return turn === 3 ? "stop" : undefined;
      },
    }));
    expect(turns).toBe(3);
    expect(errors).toEqual([1, 2, 3]);
  });

  it("ends after turns turns with no wait after the last", async () => {
    let turns = 0;
    const done = runBot({ client: null, every: 60_000, turns: 1, tick: () => void (turns += 1) });
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(turns).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends at once when aborted mid-wait", async () => {
    const controller = new AbortController();
    let turns = 0;
    let finished = false;
    const done = runBot({ client: null, every: 60_000, signal: controller.signal, tick: () => void (turns += 1) }).then(() => (finished = true));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(finished).toBe(false);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(turns).toBe(1);
  });

  it("lets a running turn finish when aborted", async () => {
    const controller = new AbortController();
    let finishedTurn = false;
    const done = runBot({
      client: null,
      signal: controller.signal,
      tick: async () => {
        controller.abort();
        await new Promise((r) => setTimeout(r, 100));
        finishedTurn = true;
      },
    });
    await vi.advanceTimersByTimeAsync(100);
    await done;
    expect(finishedTurn).toBe(true);
  });

  it("does nothing when already aborted", async () => {
    const tick = vi.fn();
    await drive(runBot({ client: null, signal: AbortSignal.abort(), tick }));
    expect(tick).not.toHaveBeenCalled();
  });
});
