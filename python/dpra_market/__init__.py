"""dpra-market: write bots that trade on the DPRA stock market.

>>> from dpra_market import DpraMarket, affordable_shares, run_bot
>>> market = DpraMarket.from_env()
>>> market.buy("TLSC", 5)
"""

from .bot import run_bot
from .client import DpraMarket, HttpRequest, HttpResponse, Transport, urllib_transport
from .errors import ERROR_CODES, DpraApiError, is_dpra_api_error
from .quote import LEVY, Quote, affordable_shares, buy_quote, max_buy, sell_quote
from .types import (
    Company,
    History,
    Holding,
    KeyInfo,
    Language,
    Leader,
    Market,
    Me,
    NewsItem,
    OrderResult,
    Portfolio,
    PricePoint,
    Sector,
    Side,
    Trade,
)

__version__ = "0.1.0"

__all__ = [
    "DpraMarket",
    "DpraApiError",
    "ERROR_CODES",
    "HttpRequest",
    "HttpResponse",
    "LEVY",
    "Quote",
    "Transport",
    "affordable_shares",
    "buy_quote",
    "is_dpra_api_error",
    "max_buy",
    "run_bot",
    "sell_quote",
    "urllib_transport",
    "Company",
    "History",
    "Holding",
    "KeyInfo",
    "Language",
    "Leader",
    "Market",
    "Me",
    "NewsItem",
    "OrderResult",
    "Portfolio",
    "PricePoint",
    "Sector",
    "Side",
    "Trade",
]
