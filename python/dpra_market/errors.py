"""The error every failed request raises."""

from __future__ import annotations

from typing import Optional

#: The codes the API answers errors with, plus "network" when no answer came back.
ERROR_CODES = (
    "unauthorized",
    "forbidden",
    "bad_request",
    "invalid_shares",
    "unknown_company",
    "not_found",
    "insufficient_coins",
    "not_enough_shares",
    "too_large",
    "rate_limited",
    "market_closed",
    "failed",
    "network",
)


class DpraApiError(Exception):
    """A request to the DPRA market API failed.

    Programs should look at ``code``; the message is for people and never
    contains the API key.

    Attributes:
        code: The API's ``error`` (such as ``"insufficient_coins"``),
            ``"failed"`` for an answer that was not JSON, or ``"network"``
            if no answer came back at all.
        status: The HTTP status, or 0 for ``"network"``.
        retry_after: Seconds to wait, from the ``Retry-After`` header, or
            None. Set for ``rate_limited``.
        message: The API's message, or one naming the method, path and status.
    """

    def __init__(self, code: str, status: int, message: str, retry_after: Optional[float] = None) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.retry_after = retry_after
        self.message = message

    def __repr__(self) -> str:
        return f"DpraApiError(code={self.code!r}, status={self.status}, message={self.message!r})"


def is_dpra_api_error(error: object, *codes: str) -> bool:
    """Whether ``error`` is a :class:`DpraApiError`, optionally with one of ``codes``."""
    return isinstance(error, DpraApiError) and (not codes or error.code in codes)
