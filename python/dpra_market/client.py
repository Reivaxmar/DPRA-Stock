"""The client for the DPRA market API."""

from __future__ import annotations

import email.utils
import json
import math
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Iterator, List, Mapping, Optional, cast

from .errors import DpraApiError
from .types import Company, History, Language, Leader, Market, Me, NewsItem, OrderResult, Portfolio, Trade

_KEY_PATTERN = re.compile(r"^dpra_[0-9a-f]{64}$")
_KEY_HELP = "Make one on the site's /games/market/bots page."


@dataclass
class HttpRequest:
    """A request, as handed to a transport."""

    method: str
    url: str
    headers: Dict[str, str]
    body: Optional[bytes] = None
    timeout: Optional[float] = None


@dataclass
class HttpResponse:
    """A transport's answer. ``headers`` names must be lower case."""

    status: int
    body: str
    headers: Dict[str, str] = field(default_factory=dict)


#: Sends a request and returns the answer, whatever its status. Raises any
#: exception (such as ``OSError``) when no answer came back.
Transport = Callable[[HttpRequest], HttpResponse]


def urllib_transport(request: HttpRequest) -> HttpResponse:
    """The default transport, with ``urllib.request``."""
    req = urllib.request.Request(request.url, data=request.body, headers=request.headers, method=request.method)
    try:
        with urllib.request.urlopen(req, timeout=request.timeout) as response:
            body = response.read().decode("utf-8", errors="replace")
            return HttpResponse(response.status, body, {k.lower(): v for k, v in response.headers.items()})
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", errors="replace") if error.fp else ""
        headers = {k.lower(): v for k, v in error.headers.items()} if error.headers else {}
        return HttpResponse(error.code, body, headers)


class DpraMarket:
    """A client for the DPRA market API.

    >>> market = DpraMarket(api_key=os.environ["DPRA_API_KEY"], base_url="https://dpra.example.com")
    >>> market.market()["companies"][0]["price"]
    120.5

    Args:
        api_key: A key from the site's /games/market/bots page: ``dpra_``
            and 64 lowercase hex digits.
        base_url: The site's address, without /api/v1.
        lang: The language of company names and headlines: "en" (default),
            "es" or "ca".
        retries: Extra attempts after a failure that is safe to retry (2).
        timeout: Seconds before a request is given up as a network error (30).
        transport: A function that sends requests, for tests or proxies.
            Defaults to :func:`urllib_transport`.
        sleep: The function used to wait between retries. Defaults to
            ``time.sleep``; tests can pass a fake.
    """

    def __init__(
        self,
        api_key: str,
        base_url: str,
        *,
        lang: Language = "en",
        retries: int = 2,
        timeout: Optional[float] = 30.0,
        transport: Optional[Transport] = None,
        sleep: Optional[Callable[[float], None]] = None,
    ) -> None:
        key = api_key.strip() if isinstance(api_key, str) else ""
        if not _KEY_PATTERN.match(key):
            raise ValueError(f'api_key must be "dpra_" followed by 64 lowercase hex digits. {_KEY_HELP}')
        url = base_url.strip().rstrip("/") if isinstance(base_url, str) else ""
        if not url:
            raise ValueError("base_url is required: the site's address, such as https://dpra.example.com.")
        if not isinstance(retries, int) or isinstance(retries, bool) or retries < 0:
            raise ValueError("retries must be a whole number of 0 or more.")
        self.__api_key = key
        self.base_url = url
        self.lang: Language = lang
        self.retries = retries
        self.timeout = timeout
        self._transport: Transport = transport or urllib_transport
        self._sleep = sleep or time.sleep

    @classmethod
    def from_env(cls, **options: Any) -> "DpraMarket":
        """A client from ``DPRA_API_KEY``, ``DPRA_URL`` and optionally ``DPRA_LANG``.

        Keyword arguments win over the environment.
        """
        api_key = options.pop("api_key", None) or os.environ.get("DPRA_API_KEY")
        base_url = options.pop("base_url", None) or os.environ.get("DPRA_URL")
        if not api_key:
            raise ValueError(f"Set DPRA_API_KEY to your API key. {_KEY_HELP}")
        if not base_url:
            raise ValueError("Set DPRA_URL to the site's address, such as https://dpra.example.com.")
        if "lang" not in options and os.environ.get("DPRA_LANG"):
            options["lang"] = os.environ["DPRA_LANG"]
        return cls(api_key, base_url, **options)

    def __repr__(self) -> str:
        return f"DpraMarket({self.base_url!r})"

    # ------------------------------------------------------------- reads

    def me(self) -> Me:
        """``GET /me``: the key's citizen, their coins, and what the key may do."""
        return cast(Me, self._request("GET", "/me"))

    def market(self) -> Market:
        """``GET /market``: every company, whether trading is open, and the server's time."""
        return cast(Market, self._request("GET", "/market", {"lang": self.lang}))

    def companies(self) -> List[Company]:
        """``GET /market``, only the companies."""
        return self.market()["companies"]

    def company(self, symbol: str) -> Company:
        """``GET /market/{symbol}``: one company. Raises ``unknown_company`` if there is none."""
        return cast(Company, self._request("GET", f"/market/{_path(symbol)}", {"lang": self.lang}))

    def history(self, symbol: str, hours: Optional[int] = None) -> History:
        """``GET /market/{symbol}/history``: prices over the last ``hours`` hours (24 by default), oldest first."""
        return cast(History, self._request("GET", f"/market/{_path(symbol)}/history", {"hours": hours}))

    def news(self, symbol: Optional[str] = None, limit: Optional[int] = None, before: Optional[int] = None) -> List[NewsItem]:
        """``GET /news``: the latest news, newest first."""
        answer = self._request("GET", "/news", {"symbol": symbol, "limit": limit, "before": before, "lang": self.lang})
        return cast(List[NewsItem], answer["news"])

    def portfolio(self) -> Portfolio:
        """``GET /portfolio``: the citizen's coins, holdings and worth."""
        return cast(Portfolio, self._request("GET", "/portfolio"))

    def trades(self, limit: Optional[int] = None, before: Optional[int] = None) -> List[Trade]:
        """``GET /trades``: the citizen's own trades, newest first."""
        return cast(List[Trade], self._request("GET", "/trades", {"limit": limit, "before": before})["trades"])

    def leaderboard(self, limit: Optional[int] = None) -> List[Leader]:
        """``GET /leaderboard``: the citizens who have made the most from the market."""
        return cast(List[Leader], self._request("GET", "/leaderboard", {"limit": limit})["leaders"])

    # ------------------------------------------------------------ orders

    def buy(self, symbol: str, shares: int) -> OrderResult:
        """Buys ``shares`` shares at the market price. Never retried after a 500 or a network error."""
        return self.order(symbol, "buy", shares)

    def sell(self, symbol: str, shares: int) -> OrderResult:
        """Sells ``shares`` shares at the market price. Never retried after a 500 or a network error."""
        return self.order(symbol, "sell", shares)

    def order(self, symbol: str, side: str, shares: int) -> OrderResult:
        """``POST /orders``: buys or sells at once. Happens completely or not at all."""
        return cast(OrderResult, self._request("POST", "/orders", body={"symbol": symbol, "side": side, "shares": shares}))

    # ------------------------------------------------------------ extras

    def all_trades(self, page_size: int = 200) -> Iterator[Trade]:
        """Every trade, newest first, paging back with ``before`` until the list ends."""
        before: Optional[int] = None
        while True:
            page = self.trades(limit=page_size, before=before)
            yield from page
            if len(page) < page_size or not page:
                return
            before = page[-1]["id"]

    def all_news(self, symbol: Optional[str] = None, page_size: int = 100) -> Iterator[NewsItem]:
        """Every piece of news, newest first, paging back with ``before`` until the list ends."""
        before: Optional[int] = None
        while True:
            page = self.news(symbol=symbol, limit=page_size, before=before)
            yield from page
            if len(page) < page_size or not page:
                return
            before = page[-1]["id"]

    def news_since(self, id: int, symbol: Optional[str] = None, max: int = 500) -> List[NewsItem]:
        """News with an ``id`` greater than ``id``, **oldest first**.

        Reads at most ``max`` items: the newest ones, if there are more.
        """
        found: List[NewsItem] = []
        for item in self.all_news(symbol=symbol, page_size=min(100, max if max > 0 else 1)):
            if item["id"] <= id or len(found) >= max:
                break
            found.append(item)
        found.reverse()
        return found

    def wait_for_next_minute(self, margin: float = 1.0, stop: Optional[threading.Event] = None) -> None:
        """Sleeps until ``margin`` seconds after the next UTC minute starts, when prices have moved.

        Returns early if ``stop`` is set.
        """
        now = time.time()
        delay = (math.floor(now / 60) + 1) * 60 + margin - now
        if stop is not None:
            stop.wait(delay)
        else:
            time.sleep(delay)

    # ---------------------------------------------------------- requests

    def _request(self, method: str, path: str, query: Optional[Mapping[str, Any]] = None, body: Any = None) -> Dict[str, Any]:
        params = {k: str(v) for k, v in (query or {}).items() if v is not None}
        url = f"{self.base_url}/api/v1{path}"
        if params:
            url += "?" + urllib.parse.urlencode(params)
        headers = {"accept": "application/json", "authorization": f"Bearer {self.__api_key}"}
        data = None
        if body is not None:
            headers["content-type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        where = f"{method} {path}"
        is_read = method == "GET"

        attempt = 0
        while True:
            can_retry = attempt < self.retries
            backoff = 2.0**attempt
            attempt += 1
            try:
                response = self._transport(HttpRequest(method, url, dict(headers), data, self.timeout))
            except Exception as error:  # noqa: BLE001 - any failure to get an answer
                # No answer: an order may or may not have happened, so it is never sent again.
                if is_read and can_retry:
                    self._sleep(backoff)
                    continue
                raise DpraApiError("network", 0, f"{where}: no answer from the server ({type(error).__name__}: {error}).") from error

            status = response.status
            try:
                parsed = json.loads(response.body)
                is_json = True
            except ValueError:
                parsed, is_json = None, False
            payload = parsed if isinstance(parsed, dict) else None

            if 200 <= status < 300 and payload is not None:
                return payload

            retry_after = _parse_retry_after(response.headers.get("retry-after"))
            api_code = payload.get("error") if payload else None
            code = api_code if isinstance(api_code, str) else ("rate_limited" if status == 429 else "failed")
            api_message = payload.get("message") if payload else None
            if isinstance(api_message, str) and api_message:
                message = api_message
            else:
                message = f"{where} answered {status}{'' if is_json else ' with a body that is not JSON'}."

            # Rate limited: the server refused before doing anything, so even an order is safe to resend.
            if status == 429 and can_retry:
                self._sleep(retry_after if retry_after is not None else 5.0)
                continue
            # A server failure: retry reads only. An order may have happened before the failure.
            server_failed = status in (500, 502, 504) or (payload is None and (status >= 500 or status < 300))
            if is_read and can_retry and server_failed:
                self._sleep(backoff)
                continue
            raise DpraApiError(code, status, message, retry_after)


def _path(part: str) -> str:
    return urllib.parse.quote(str(part), safe="")


def _parse_retry_after(header: Optional[str]) -> Optional[float]:
    if header is None:
        return None
    try:
        seconds = float(header.strip())
        if seconds >= 0 and math.isfinite(seconds):
            return seconds
    except ValueError:
        pass
    try:
        when = email.utils.parsedate_to_datetime(header)
        return max(0.0, math.ceil(when.timestamp() - time.time()))
    except (TypeError, ValueError):
        return None
