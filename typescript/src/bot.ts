import { isDpraApiError } from "./errors.js";
import { sleep } from "./sleep.js";

/** Return this from `onError` to end the loop. */
export type ErrorDecision = "stop" | "continue" | void;

/** Options for `runBot`. */
export type RunBotOptions<C> = {
  /** Handed to every turn; usually a `DpraMarket`. */
  client: C;
  /** One turn: look at the market, decide, trade. `turn` counts from 1. */
  tick: (client: C, turn: number) => unknown | Promise<unknown>;
  /** Milliseconds between the starts of two turns. 60 000 by default. */
  every?: number;
  /** Stop after this many turns. Never, by default. */
  turns?: number;
  /** Stop when aborted, even mid-wait. A turn already running is allowed to finish. */
  signal?: AbortSignal;
  /**
   * Called when a turn throws. Return `"stop"` to end the loop. Without it,
   * errors are logged with `console.error`. Either way, the loop ends on
   * `unauthorized`, because a deleted key never works again.
   */
  onError?: (error: unknown, turn: number) => ErrorDecision | Promise<ErrorDecision>;
};

/**
 * Calls `tick` every `every` ms until stopped, one turn at a time.
 *
 * - The first turn runs at once. Each next one starts `every` ms after the
 *   previous one started, or at once if that one took longer.
 * - A failing turn does not stop the loop, except on `unauthorized` or when
 *   `onError` returns `"stop"`.
 * - Resolves when the loop ends: after `turns` turns (with no wait after the
 *   last), when `signal` is aborted, or on a stopping error.
 */
export async function runBot<C>(options: RunBotOptions<C>): Promise<void> {
  const { client, tick, every = 60_000, turns, signal, onError } = options;
  if (typeof tick !== "function") throw new TypeError("runBot needs a tick function.");
  if (!(every >= 0)) throw new TypeError("every must be 0 or more milliseconds.");

  for (let turn = 1; ; turn += 1) {
    if (signal?.aborted) return;
    if (turns !== undefined && turn > turns) return;

    const started = Date.now();
    try {
      await tick(client, turn);
    } catch (error) {
      let decision: ErrorDecision = undefined;
      if (onError) decision = await onError(error, turn);
      else console.error(`[dpra-market] turn ${turn} failed:`, error);
      if (decision === "stop" || isDpraApiError(error, "unauthorized")) return;
    }

    if (signal?.aborted) return;
    if (turns !== undefined && turn >= turns) return;
    await sleep(started + every - Date.now(), signal);
  }
}
