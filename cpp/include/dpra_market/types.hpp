#pragma once
// The answers of the DPRA market API, /api/v1, as structs.
//
// Every struct keeps the JSON it was read from in `raw`, so a field the site
// adds later is still there: `company.raw["new_field"]`.

#include <optional>
#include <string>
#include <vector>

#include "dpra_market/json.hpp"

namespace dpra {

/** `GET /me`: the key's citizen, and what the key may do. */
struct Me {
  std::string username;
  long long coins = 0;
  struct Key {
    std::string name;
    std::string prefix;  ///< The key's first 11 characters, such as "dpra_3f9c1a".
    bool can_trade = false;
  } key;
  Json raw;
};

/** A listed company. */
struct Company {
  std::string symbol;  ///< 3 to 5 capital letters or digits, such as "TLSC".
  std::string name;    ///< In the client's language.
  std::string sector;  ///< tech, consumer, food, transport, defence, media, finance or energy.
  double price = 0;
  double liquidity = 0;             ///< How many shares move the price by a factor of e.
  long long max_buy = 0;            ///< The most shares one purchase may take: floor(liquidity).
  std::optional<double> day_ago;    ///< The price 24 hours ago (or the first known).
  std::optional<double> week_ago;   ///< The price 7 days ago (or the first known).
  Json raw;
};

/** `GET /market`. */
struct Market {
  bool open = false;  ///< False when trading is closed; prices still move.
  std::string at;     ///< The server's time, ISO 8601.
  std::vector<Company> companies;
  Json raw;
};

struct PricePoint {
  std::string at;
  double price = 0;
};

/** `GET /market/{symbol}/history`. */
struct History {
  std::string symbol;
  int hours = 0;
  std::vector<PricePoint> prices;  ///< At most about 480 points, oldest first.
  Json raw;
};

/** A piece of market news. */
struct NewsItem {
  long long id = 0;                    ///< Grows with every item.
  std::string kind;                    ///< Such as "ceo_affair".
  std::optional<std::string> symbol;   ///< Empty for news about the whole market.
  std::optional<std::string> headline; ///< Empty if this kind has no text yet.
  double shock = 0;                    ///< The immediate move of the price, in percent.
  std::string at;
  Json raw;
};

struct Holding {
  std::string symbol;
  long long shares = 0;
  double cost = 0;      ///< Coins paid for the shares still held, levy included.
  double price = 0;
  long long value = 0;  ///< What selling them all at once would bring in now.
  Json raw;
};

/** `GET /portfolio`. */
struct Portfolio {
  long long coins = 0;
  std::vector<Holding> holdings;  ///< Sorted by symbol.
  long long worth = 0;            ///< coins plus every holding's value.
  Json raw;
};

struct Trade {
  long long id = 0;
  std::string symbol;
  std::string side;      ///< "buy" or "sell".
  long long shares = 0;  ///< Negative for a sale.
  long long coins = 0;   ///< Positive when paid, negative when received.
  double price = 0;      ///< The price after the trade.
  std::string at;
  Json raw;
};

/** The answer to `POST /orders`. */
struct OrderResult {
  std::string symbol;
  std::string side;
  long long shares = 0;
  long long coins = 0;               ///< Paid or received; always positive.
  double price = 0;                  ///< The price after the trade.
  std::optional<long long> balance;  ///< The citizen's coins afterwards, if they could be read.
  Json raw;
};

struct Leader {
  int rank = 0;
  std::string username;
  long long profit = 0;
  long long holdings = 0;
  long long trades = 0;
  Json raw;
};

// Reading the structs from JSON. Throw JsonError if a required field is missing.
Me parse_me(const Json& json);
Company parse_company(const Json& json);
Market parse_market(const Json& json);
History parse_history(const Json& json);
NewsItem parse_news_item(const Json& json);
Portfolio parse_portfolio(const Json& json);
Trade parse_trade(const Json& json);
OrderResult parse_order_result(const Json& json);
Leader parse_leader(const Json& json);

}  // namespace dpra
