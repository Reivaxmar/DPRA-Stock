#include "dpra_market/types.hpp"

namespace dpra {
namespace {

const Json& need(const Json& json, const char* key) {
  if (!json.contains(key)) throw JsonError(std::string("the answer has no \"") + key + "\" field");
  return json[key];
}

std::optional<double> optional_number(const Json& value) {
  if (value.is_null()) return std::nullopt;
  return value.as_number();
}

std::optional<std::string> optional_string(const Json& value) {
  if (value.is_null()) return std::nullopt;
  return value.as_string();
}

}  // namespace

Me parse_me(const Json& json) {
  Me me;
  me.username = need(json, "username").as_string();
  me.coins = need(json, "coins").as_int();
  const Json& key = need(json, "key");
  me.key.name = key["name"].is_string() ? key["name"].as_string() : "";
  me.key.prefix = key["prefix"].is_string() ? key["prefix"].as_string() : "";
  me.key.can_trade = key["can_trade"].is_bool() && key["can_trade"].as_bool();
  me.raw = json;
  return me;
}

Company parse_company(const Json& json) {
  Company c;
  c.symbol = need(json, "symbol").as_string();
  c.name = json["name"].is_string() ? json["name"].as_string() : c.symbol;
  c.sector = json["sector"].is_string() ? json["sector"].as_string() : "";
  c.price = need(json, "price").as_number();
  c.liquidity = need(json, "liquidity").as_number();
  c.max_buy = json["max_buy"].is_number() ? json["max_buy"].as_int() : static_cast<long long>(c.liquidity);
  c.day_ago = optional_number(json["day_ago"]);
  c.week_ago = optional_number(json["week_ago"]);
  c.raw = json;
  return c;
}

Market parse_market(const Json& json) {
  Market m;
  m.open = need(json, "open").as_bool();
  m.at = json["at"].is_string() ? json["at"].as_string() : "";
  for (const Json& item : need(json, "companies").as_array()) m.companies.push_back(parse_company(item));
  m.raw = json;
  return m;
}

History parse_history(const Json& json) {
  History h;
  h.symbol = need(json, "symbol").as_string();
  h.hours = static_cast<int>(need(json, "hours").as_int());
  for (const Json& point : need(json, "prices").as_array()) {
    h.prices.push_back(PricePoint{point["at"].as_string(), point["price"].as_number()});
  }
  h.raw = json;
  return h;
}

NewsItem parse_news_item(const Json& json) {
  NewsItem n;
  n.id = need(json, "id").as_int();
  n.kind = json["kind"].is_string() ? json["kind"].as_string() : "";
  n.symbol = optional_string(json["symbol"]);
  n.headline = optional_string(json["headline"]);
  n.shock = json["shock"].is_number() ? json["shock"].as_number() : 0;
  n.at = json["at"].is_string() ? json["at"].as_string() : "";
  n.raw = json;
  return n;
}

Portfolio parse_portfolio(const Json& json) {
  Portfolio p;
  p.coins = need(json, "coins").as_int();
  for (const Json& item : need(json, "holdings").as_array()) {
    Holding h;
    h.symbol = need(item, "symbol").as_string();
    h.shares = need(item, "shares").as_int();
    h.cost = item["cost"].is_number() ? item["cost"].as_number() : 0;
    h.price = item["price"].is_number() ? item["price"].as_number() : 0;
    h.value = item["value"].is_number() ? item["value"].as_int() : 0;
    h.raw = item;
    p.holdings.push_back(std::move(h));
  }
  p.worth = json["worth"].is_number() ? json["worth"].as_int() : p.coins;
  p.raw = json;
  return p;
}

Trade parse_trade(const Json& json) {
  Trade t;
  t.id = need(json, "id").as_int();
  t.symbol = json["symbol"].is_string() ? json["symbol"].as_string() : "";
  t.side = json["side"].is_string() ? json["side"].as_string() : "";
  t.shares = json["shares"].is_number() ? json["shares"].as_int() : 0;
  t.coins = json["coins"].is_number() ? json["coins"].as_int() : 0;
  t.price = json["price"].is_number() ? json["price"].as_number() : 0;
  t.at = json["at"].is_string() ? json["at"].as_string() : "";
  t.raw = json;
  return t;
}

OrderResult parse_order_result(const Json& json) {
  OrderResult o;
  o.symbol = need(json, "symbol").as_string();
  o.side = need(json, "side").as_string();
  o.shares = need(json, "shares").as_int();
  o.coins = need(json, "coins").as_int();
  o.price = need(json, "price").as_number();
  if (json["balance"].is_number()) o.balance = json["balance"].as_int();
  o.raw = json;
  return o;
}

Leader parse_leader(const Json& json) {
  Leader l;
  l.rank = static_cast<int>(need(json, "rank").as_int());
  l.username = json["username"].is_string() ? json["username"].as_string() : "";
  l.profit = json["profit"].is_number() ? json["profit"].as_int() : 0;
  l.holdings = json["holdings"].is_number() ? json["holdings"].as_int() : 0;
  l.trades = json["trades"].is_number() ? json["trades"].as_int() : 0;
  l.raw = json;
  return l;
}

}  // namespace dpra
