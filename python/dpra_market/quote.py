"""What a trade costs, worked out without a request, with the market's formulas.

Each company has a fixed liquidity L. Buying n shares at price p costs
``ceil(p * L * (e^(n/L) - 1) * 1.01)`` and leaves the price at
``p * e^(n/L)``. Selling them brings in
``floor(p * L * (1 - e^(-n/L)) * 0.99)`` and leaves it at
``max(0.01, p * e^(-n/L))``.

The server has the last word: the price may move between a quote and an
order, so treat a quote as an estimate.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Mapping, Optional, Union

#: The Ministry of Plenty's share of every trade: 1%.
LEVY = 0.01


@dataclass(frozen=True)
class Quote:
    """What a trade would cost or bring in."""

    shares: int
    coins: int  #: Paid for a purchase, or received for a sale, levy included.
    after: float  #: The price once the trade is done.


def _price_and_liquidity(company: Union[Mapping[str, Any], Any]) -> "tuple[float, float]":
    if isinstance(company, Mapping):
        return float(company["price"]), float(company["liquidity"])
    return float(company.price), float(company.liquidity)


def _whole(shares: Any) -> Optional[int]:
    if isinstance(shares, bool):
        return None
    if isinstance(shares, int):
        return shares if shares >= 1 else None
    if isinstance(shares, float) and shares.is_integer() and shares >= 1:
        return int(shares)
    return None


def max_buy(company: Union[Mapping[str, Any], Any]) -> int:
    """The most shares one purchase may take: ``floor(liquidity)``."""
    return math.floor(_price_and_liquidity(company)[1])


def buy_quote(company: Union[Mapping[str, Any], Any], shares: Any) -> Optional[Quote]:
    """What buying ``shares`` shares would cost.

    ``company`` is anything with a price and a liquidity: a company dict from
    the API, or an object with those attributes. Returns None if ``shares``
    is not a whole number of at least 1, or is more than the liquidity.
    """
    n = _whole(shares)
    if n is None:
        return None
    price, liquidity = _price_and_liquidity(company)
    if n > liquidity:
        return None
    return Quote(
        shares=n,
        coins=math.ceil(price * liquidity * math.expm1(n / liquidity) * (1 + LEVY)),
        after=price * math.exp(n / liquidity),
    )


def sell_quote(company: Union[Mapping[str, Any], Any], shares: Any) -> Optional[Quote]:
    """What selling ``shares`` shares would bring in.

    Returns None if ``shares`` is not a whole number of at least 1. Sales have
    no size limit.
    """
    n = _whole(shares)
    if n is None:
        return None
    price, liquidity = _price_and_liquidity(company)
    return Quote(
        shares=n,
        coins=math.floor(price * liquidity * -math.expm1(-n / liquidity) * (1 - LEVY)),
        after=max(0.01, price * math.exp(-n / liquidity)),
    )


def affordable_shares(company: Union[Mapping[str, Any], Any], coins: float) -> int:
    """The most shares ``coins`` coins can buy in one purchase.

    The largest n with ``buy_quote(company, n).coins <= coins``, and at most
    ``floor(liquidity)``. 0 when ``coins`` is 0 or less.
    """
    if not coins > 0:
        return 0
    price, liquidity = _price_and_liquidity(company)
    n = min(math.floor(liquidity), math.floor(liquidity * math.log1p(coins / (price * liquidity * (1 + LEVY)))))
    while n > 0:
        quote = buy_quote(company, n)
        if quote is not None and quote.coins <= coins:
            break
        n -= 1
    return max(0, n)
