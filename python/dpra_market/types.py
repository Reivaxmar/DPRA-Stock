"""The answers of the DPRA market API, /api/v1, as ``TypedDict``s.

The SDK returns the API's JSON as plain dicts, so ``company["price"]`` works
and any field the site adds later is passed through as it came. These types
are for editors and type checkers.
"""

from __future__ import annotations

from typing import List, Literal, Optional, TypedDict

Language = Literal["en", "es", "ca"]
Sector = Literal["tech", "consumer", "food", "transport", "defence", "media", "finance", "energy"]
Side = Literal["buy", "sell"]


class KeyInfo(TypedDict):
    name: str
    prefix: str  #: The key's first 11 characters, such as "dpra_3f9c1a".
    can_trade: bool  #: Whether the key may place orders.


class Me(TypedDict):
    """``GET /me``: the key's citizen, and what the key may do."""

    username: str
    coins: int
    key: KeyInfo


class Company(TypedDict):
    """A listed company."""

    symbol: str  #: 3 to 5 capital letters or digits, such as "TLSC".
    name: str  #: In the client's language.
    sector: Sector
    price: float
    liquidity: float  #: How many shares move the price by a factor of e.
    max_buy: int  #: The most shares one purchase may take: floor(liquidity).
    day_ago: Optional[float]  #: The price 24 hours ago (or the first known), or None.
    week_ago: Optional[float]  #: The price 7 days ago (or the first known), or None.


class Market(TypedDict):
    """``GET /market``."""

    open: bool  #: False when trading is closed; prices still move.
    at: str  #: The server's time, ISO 8601.
    companies: List[Company]


class PricePoint(TypedDict):
    at: str
    price: float


class History(TypedDict):
    """``GET /market/{symbol}/history``."""

    symbol: str
    hours: int
    prices: List[PricePoint]  #: At most about 480 points, oldest first.


class NewsItem(TypedDict):
    """A piece of market news."""

    id: int  #: Grows with every item.
    kind: str  #: Such as "ceo_affair".
    symbol: Optional[str]  #: None for news about the whole market.
    headline: Optional[str]  #: None if this kind has no text yet.
    shock: float  #: The immediate move of the price, in percent.
    at: str


class Holding(TypedDict):
    symbol: str
    shares: int
    cost: float  #: Coins paid for the shares still held, levy included.
    price: float
    value: int  #: What selling them all at once would bring in now.


class Portfolio(TypedDict):
    """``GET /portfolio``."""

    coins: int
    holdings: List[Holding]  #: Sorted by symbol.
    worth: int  #: coins plus every holding's value.


class Trade(TypedDict):
    id: int
    symbol: str
    side: Side
    shares: int  #: Negative for a sale.
    coins: int  #: Positive when paid, negative when received.
    price: float  #: The price after the trade.
    at: str


class OrderResult(TypedDict):
    """The answer to ``POST /orders``."""

    symbol: str
    side: Side
    shares: int
    coins: int  #: Paid or received; always positive.
    price: float  #: The price after the trade.
    balance: Optional[int]  #: The citizen's coins afterwards, or None.


class Leader(TypedDict):
    rank: int
    username: str
    profit: int
    holdings: int
    trades: int
