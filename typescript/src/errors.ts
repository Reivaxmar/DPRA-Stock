/** The codes the API answers errors with. */
export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "bad_request"
  | "invalid_shares"
  | "unknown_company"
  | "not_found"
  | "insufficient_coins"
  | "not_enough_shares"
  | "too_large"
  | "rate_limited"
  | "market_closed"
  | "failed";

/** An `ApiErrorCode`, or `"network"` when no answer came back at all. */
export type ErrorCode = ApiErrorCode | "network";

/**
 * Every failure of the SDK's requests throws this.
 *
 * Programs should look at `code`; `message` is for people. The message never
 * contains the API key.
 */
export class DpraApiError extends Error {
  /** The API's `error`, `"failed"` for an answer that was not JSON, or `"network"` if no answer came back. */
  readonly code: ErrorCode;
  /** The HTTP status, or 0 for `"network"`. */
  readonly status: number;
  /** Seconds to wait, from the `Retry-After` header, or null. Set for `rate_limited`. */
  readonly retryAfter: number | null;

  constructor(code: ErrorCode, status: number, message: string, retryAfter: number | null = null, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DpraApiError";
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** Is `error` a `DpraApiError`, optionally with one of the given codes? */
export function isDpraApiError(error: unknown, ...codes: ErrorCode[]): error is DpraApiError {
  return error instanceof DpraApiError && (codes.length === 0 || codes.includes(error.code));
}
