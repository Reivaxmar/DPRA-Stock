"""Synchronous, standard-library-only DPRA stock-market API client."""

from __future__ import annotations

import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Mapping

_DEFAULT_TIMEOUT_SECONDS = 15
_COMPANY_SYMBOL = re.compile(r"^[A-Z0-9]{3,5}$")


class DpraStockError(RuntimeError):
    """A Supabase, network, or API error with structured response details."""

    def __init__(
        self,
        message: str,
        *,
        status: int | None = None,
        code: str | None = None,
        details: str | None = None,
        hint: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.details = details
        self.hint = hint


Transport = Callable[[str, str, Mapping[str, str], str | None, float], tuple[int, str, str]]


class DpraStockClient:
    """Access DPRA market data and authenticated account/trading operations."""

    def __init__(
        self,
        *,
        supabase_url: str,
        anon_key: str,
        access_token: str | None = None,
        refresh_token: str | None = None,
        expires_at: float | None = None,
        timeout: float = _DEFAULT_TIMEOUT_SECONDS,
        transport: Transport | None = None,
    ) -> None:
        if not isinstance(supabase_url, str) or not supabase_url.strip():
            raise TypeError("supabase_url is required")
        if not isinstance(anon_key, str) or not anon_key.strip():
            raise TypeError("anon_key is required")
        if not isinstance(timeout, (int, float)) or timeout <= 0:
            raise ValueError("timeout must be a positive number")

        self._supabase_url = supabase_url.rstrip("/")
        self._anon_key = anon_key
        self._access_token = access_token
        self._refresh_token = refresh_token
        self._expires_at = expires_at if expires_at is not None else _token_expiration(access_token)
        self._timeout = timeout
        self._transport = transport or _http_transport
        self._user: dict[str, Any] | None = None
        self._refresh_lock = threading.Lock()

    @classmethod
    def sign_in_with_password(
        cls,
        *,
        supabase_url: str,
        anon_key: str,
        email: str,
        password: str,
        timeout: float = _DEFAULT_TIMEOUT_SECONDS,
        transport: Transport | None = None,
    ) -> DpraStockClient:
        if not isinstance(email, str) or not email.strip():
            raise TypeError("email is required")
        if not isinstance(password, str) or not password:
            raise TypeError("password is required")

        client = cls(
            supabase_url=supabase_url,
            anon_key=anon_key,
            timeout=timeout,
            transport=transport,
        )
        session = client._send(
            "auth/v1/token?grant_type=password",
            method="POST",
            body={"email": email, "password": password},
        )
        client._set_session(session)
        return client

    @classmethod
    def from_environment(
        cls,
        *,
        env: Mapping[str, str] | None = None,
        timeout: float = _DEFAULT_TIMEOUT_SECONDS,
        transport: Transport | None = None,
    ) -> DpraStockClient:
        values = os.environ if env is None else env
        supabase_url = values.get("SUPABASE_URL")
        anon_key = values.get("SUPABASE_ANON_KEY")
        if not supabase_url or not anon_key:
            raise ValueError("SUPABASE_URL and SUPABASE_ANON_KEY are required")

        if values.get("DPRA_ACCESS_TOKEN"):
            return cls(
                supabase_url=supabase_url,
                anon_key=anon_key,
                access_token=values["DPRA_ACCESS_TOKEN"],
                refresh_token=values.get("DPRA_REFRESH_TOKEN"),
                timeout=timeout,
                transport=transport,
            )
        if not values.get("DPRA_EMAIL") or not values.get("DPRA_PASSWORD"):
            raise ValueError("Set DPRA_ACCESS_TOKEN or both DPRA_EMAIL and DPRA_PASSWORD")
        return cls.sign_in_with_password(
            supabase_url=supabase_url,
            anon_key=anon_key,
            email=values["DPRA_EMAIL"],
            password=values["DPRA_PASSWORD"],
            timeout=timeout,
            transport=transport,
        )

    def _send(
        self,
        path: str,
        *,
        method: str = "GET",
        body: Any = None,
    ) -> Any:
        headers = {
            "apikey": self._anon_key,
            "Authorization": f"Bearer {self._access_token or self._anon_key}",
            "Accept": "application/json",
        }
        encoded_body = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            encoded_body = json.dumps(body)

        try:
            status, status_text, text = self._transport(
                f"{self._supabase_url}/{path}",
                method,
                headers,
                encoded_body,
                self._timeout,
            )
        except Exception as error:
            raise DpraStockError(f"Supabase request failed: {error}") from error

        try:
            payload = json.loads(text) if text else None
        except json.JSONDecodeError:
            payload = text
        if status < 200 or status >= 300:
            message = _error_field(payload, "message", "msg", "error_description", "error")
            raise DpraStockError(
                str(message or status_text or f"Supabase request failed with status {status}"),
                status=status,
                code=_error_field(payload, "code"),
                details=_error_field(payload, "details"),
                hint=_error_field(payload, "hint"),
            )
        return payload

    def _set_session(self, session: Any) -> None:
        if not isinstance(session, dict) or not session.get("access_token"):
            raise DpraStockError("Supabase authentication response has no access token")
        self._access_token = session["access_token"]
        self._refresh_token = session.get("refresh_token")
        self._expires_at = (
            session["expires_at"]
            if session.get("expires_at")
            else time.time() + session.get("expires_in", 3600)
        )
        self._user = session.get("user")

    def _refresh_if_needed(self) -> None:
        if not self._refresh_token or not self._expires_at:
            return
        with self._refresh_lock:
            if self._expires_at > time.time() + 60:
                return
            session = self._send(
                "auth/v1/token?grant_type=refresh_token",
                method="POST",
                body={"refresh_token": self._refresh_token},
            )
            self._set_session(session)

    def _request(self, path: str, *, method: str = "GET", body: Any = None) -> Any:
        self._refresh_if_needed()
        return self._send(path, method=method, body=body)

    def current_user(self) -> dict[str, Any]:
        if self._user is None:
            self._user = self._request("auth/v1/user")
        return self._user

    def get_companies(self) -> Any:
        query = urllib.parse.urlencode(
            {
                "select": "symbol,sector,price,listing_price,volatility,depth,position",
                "order": "position.asc",
            }
        )
        return self._request(f"rest/v1/market_companies?{query}")

    def get_market_overview(self) -> Any:
        return self._request("rest/v1/rpc/market_overview", method="POST", body={})

    def get_market_history(self, symbol: str, *, hours: int = 24) -> Any:
        company = _normalize_symbol(symbol)
        if not isinstance(hours, int) or isinstance(hours, bool) or not 1 <= hours <= 24 * 366:
            raise ValueError("hours must be an integer from 1 to 8784")
        return self._request(
            "rest/v1/rpc/market_history",
            method="POST",
            body={"company": company, "hours": hours},
        )

    def get_news(self, *, symbol: str | None = None, limit: int = 50) -> Any:
        _validate_limit(limit, 100, "limit")
        query_values = {
            "select": "id,kind,symbol,shock,fair,published_at",
            "order": "published_at.desc",
            "limit": str(limit),
        }
        if symbol is not None:
            query_values["symbol"] = f"eq.{_normalize_symbol(symbol)}"
        return self._request(f"rest/v1/market_news?{urllib.parse.urlencode(query_values)}")

    def get_account(self) -> dict[str, Any]:
        user = self.current_user()
        if not isinstance(user, dict) or not user.get("id"):
            raise DpraStockError("Supabase did not return an authenticated user")
        profile_query = urllib.parse.urlencode(
            {"select": "coins", "id": f"eq.{user['id']}", "limit": "1"}
        )
        holdings_query = urllib.parse.urlencode(
            {"select": "symbol,shares,cost", "order": "symbol.asc"}
        )
        profiles, holdings = (
            self._request(f"rest/v1/profiles?{profile_query}"),
            self._request(f"rest/v1/market_holdings?{holdings_query}"),
        )
        if not profiles:
            raise DpraStockError("No DPRA profile was found for the authenticated user")
        return {
            "user": user,
            "coins": profiles[0]["coins"],
            "holdings": [
                {**holding, "cost": float(holding["cost"])} for holding in holdings
            ],
        }

    def get_holdings(self) -> Any:
        query = urllib.parse.urlencode(
            {"select": "symbol,shares,cost", "order": "symbol.asc"}
        )
        return self._request(f"rest/v1/market_holdings?{query}")

    def get_trades(self, *, limit: int = 50) -> Any:
        _validate_limit(limit, 1000, "limit")
        query = urllib.parse.urlencode(
            {
                "select": "id,symbol,shares,coins,price,traded_at",
                "order": "traded_at.desc",
                "limit": str(limit),
            }
        )
        return self._request(f"rest/v1/market_trades?{query}")

    def get_leaderboard(self, *, limit: int = 10) -> Any:
        _validate_limit(limit, 50, "limit")
        return self._request(
            "rest/v1/rpc/market_leaderboard",
            method="POST",
            body={"how_many": limit},
        )

    def advance_market(self) -> Any:
        return self._request("rest/v1/rpc/market_advance", method="POST", body={})

    def buy(self, symbol: str, shares: int) -> Any:
        return self._trade("market_buy", symbol, shares)

    def sell(self, symbol: str, shares: int) -> Any:
        return self._trade("market_sell", symbol, shares)

    def _trade(self, operation: str, symbol: str, shares: int) -> Any:
        company = _normalize_symbol(symbol)
        if not isinstance(shares, int) or isinstance(shares, bool) or shares < 1:
            raise ValueError("shares must be a positive integer")
        result = self._request(
            f"rest/v1/rpc/{operation}",
            method="POST",
            body={"company": company, "shares": shares},
        )
        return result[0] if result else None


def _http_transport(
    url: str, method: str, headers: Mapping[str, str], body: str | None, timeout: float
) -> tuple[int, str, str]:
    request = urllib.request.Request(
        url,
        data=body.encode("utf-8") if body is not None else None,
        headers=dict(headers),
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.reason, response.read().decode("utf-8")
    except urllib.error.HTTPError as error:
        return error.code, error.reason, error.read().decode("utf-8")


def _normalize_symbol(symbol: str) -> str:
    if not isinstance(symbol, str):
        raise TypeError("symbol must be a string")
    normalized = symbol.strip().upper()
    if not _COMPANY_SYMBOL.fullmatch(normalized):
        raise TypeError("symbol must contain 3 to 5 letters or digits")
    return normalized


def _validate_limit(value: int, maximum: int, name: str) -> None:
    if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= maximum:
        raise ValueError(f"{name} must be an integer from 1 to {maximum}")


def _error_field(payload: Any, *fields: str) -> Any:
    if isinstance(payload, dict):
        for field in fields:
            if payload.get(field):
                return payload[field]
    return None


def _token_expiration(token: str | None) -> float | None:
    if not token:
        return None
    try:
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        expiration = json.loads(base64.urlsafe_b64decode(payload)).get("exp")
        return float(expiration) if isinstance(expiration, (int, float)) else None
    except (IndexError, ValueError, TypeError, json.JSONDecodeError):
        return None
