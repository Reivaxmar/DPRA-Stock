#include "dpra_market/client.hpp"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <regex>
#include <stdexcept>
#include <thread>

#include "dpra_market/bot.hpp"

namespace dpra {
namespace {

const char* KEY_HELP = "Make one on the site's /games/market/bots page.";

std::string trim(const std::string& text) {
  const auto begin = std::find_if_not(text.begin(), text.end(), [](unsigned char c) { return std::isspace(c); });
  const auto end = std::find_if_not(text.rbegin(), text.rend(), [](unsigned char c) { return std::isspace(c); }).base();
  return begin < end ? std::string(begin, end) : std::string();
}

bool valid_key(const std::string& key) {
  if (key.size() != 69 || key.compare(0, 5, "dpra_") != 0) return false;
  return std::all_of(key.begin() + 5, key.end(), [](char c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'); });
}

std::string env(const char* name) {
  const char* value = std::getenv(name);
  return value == nullptr ? std::string() : std::string(value);
}

std::optional<double> parse_retry_after(const std::map<std::string, std::string>& headers) {
  const auto found = headers.find("retry-after");
  if (found == headers.end()) return std::nullopt;
  char* end = nullptr;
  const std::string text = trim(found->second);
  const double seconds = std::strtod(text.c_str(), &end);
  if (end == text.c_str() || *end != '\0' || !std::isfinite(seconds) || seconds < 0) return std::nullopt;
  return seconds;
}

}  // namespace

std::string url_encode(const std::string& text) {
  static const char* hex = "0123456789ABCDEF";
  std::string out;
  for (unsigned char c : text) {
    if (std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') {
      out += static_cast<char>(c);
    } else {
      out += '%';
      out += hex[c >> 4];
      out += hex[c & 0xF];
    }
  }
  return out;
}

DpraMarket::DpraMarket(Options options) {
  api_key_ = trim(options.api_key);
  if (!valid_key(api_key_)) {
    throw std::invalid_argument(std::string("api_key must be \"dpra_\" followed by 64 lowercase hex digits. ") + KEY_HELP);
  }
  base_url_ = trim(options.base_url);
  while (!base_url_.empty() && base_url_.back() == '/') base_url_.pop_back();
  if (base_url_.empty()) throw std::invalid_argument("base_url is required: the site's address, such as https://dpra.example.com.");
  if (options.retries < 0) throw std::invalid_argument("retries must be 0 or more.");
  lang_ = options.lang.empty() ? "en" : options.lang;
  retries_ = options.retries;
  timeout_ = options.timeout;
  transport_ = options.transport ? std::move(options.transport) : Transport(curl_transport);
  sleep_ = options.sleep ? std::move(options.sleep) : [](std::chrono::milliseconds ms) { std::this_thread::sleep_for(ms); };
}

DpraMarket DpraMarket::from_env(Options options) {
  if (options.api_key.empty()) options.api_key = env("DPRA_API_KEY");
  if (options.base_url.empty()) options.base_url = env("DPRA_URL");
  if (options.api_key.empty()) throw std::invalid_argument(std::string("Set DPRA_API_KEY to your API key. ") + KEY_HELP);
  if (options.base_url.empty()) throw std::invalid_argument("Set DPRA_URL to the site's address, such as https://dpra.example.com.");
  if ((options.lang.empty() || options.lang == "en") && !env("DPRA_LANG").empty()) options.lang = env("DPRA_LANG");
  return DpraMarket(std::move(options));
}

// ------------------------------------------------------------------ reads

Me DpraMarket::me() { return parse_me(request("GET", "/me")); }

Market DpraMarket::market() { return parse_market(request("GET", "/market", {{"lang", lang_}})); }

std::vector<Company> DpraMarket::companies() { return market().companies; }

Company DpraMarket::company(const std::string& symbol) {
  return parse_company(request("GET", "/market/" + url_encode(symbol), {{"lang", lang_}}));
}

History DpraMarket::history(const std::string& symbol, std::optional<int> hours) {
  std::optional<std::string> h;
  if (hours) h = std::to_string(*hours);
  return parse_history(request("GET", "/market/" + url_encode(symbol) + "/history", {{"hours", h}}));
}

std::vector<NewsItem> DpraMarket::news(const NewsQuery& query) {
  std::optional<std::string> limit, before;
  if (query.limit) limit = std::to_string(*query.limit);
  if (query.before) before = std::to_string(*query.before);
  const Json answer = request("GET", "/news", {{"symbol", query.symbol}, {"limit", limit}, {"before", before}, {"lang", lang_}});
  std::vector<NewsItem> items;
  for (const Json& item : answer["news"].as_array()) items.push_back(parse_news_item(item));
  return items;
}

Portfolio DpraMarket::portfolio() { return parse_portfolio(request("GET", "/portfolio")); }

std::vector<Trade> DpraMarket::trades(const TradesQuery& query) {
  std::optional<std::string> limit, before;
  if (query.limit) limit = std::to_string(*query.limit);
  if (query.before) before = std::to_string(*query.before);
  const Json answer = request("GET", "/trades", {{"limit", limit}, {"before", before}});
  std::vector<Trade> items;
  for (const Json& item : answer["trades"].as_array()) items.push_back(parse_trade(item));
  return items;
}

std::vector<Leader> DpraMarket::leaderboard(std::optional<int> limit) {
  std::optional<std::string> l;
  if (limit) l = std::to_string(*limit);
  const Json answer = request("GET", "/leaderboard", {{"limit", l}});
  std::vector<Leader> items;
  for (const Json& item : answer["leaders"].as_array()) items.push_back(parse_leader(item));
  return items;
}

// ----------------------------------------------------------------- orders

OrderResult DpraMarket::buy(const std::string& symbol, long long shares) { return order(symbol, "buy", shares); }

OrderResult DpraMarket::sell(const std::string& symbol, long long shares) { return order(symbol, "sell", shares); }

OrderResult DpraMarket::order(const std::string& symbol, const std::string& side, long long shares) {
  Json body;
  body.set("symbol", symbol);
  body.set("side", side);
  body.set("shares", shares);
  return parse_order_result(request("POST", "/orders", {}, body));
}

// ----------------------------------------------------------------- extras

std::vector<Trade> DpraMarket::all_trades(int page_size) {
  std::vector<Trade> all;
  std::optional<long long> before;
  for (;;) {
    auto page = trades({page_size, before});
    all.insert(all.end(), page.begin(), page.end());
    if (page.empty() || static_cast<int>(page.size()) < page_size) return all;
    before = page.back().id;
  }
}

std::vector<NewsItem> DpraMarket::all_news(std::optional<std::string> symbol, int page_size) {
  std::vector<NewsItem> all;
  std::optional<long long> before;
  for (;;) {
    auto page = news({symbol, page_size, before});
    all.insert(all.end(), page.begin(), page.end());
    if (page.empty() || static_cast<int>(page.size()) < page_size) return all;
    before = page.back().id;
  }
}

std::vector<NewsItem> DpraMarket::news_since(long long id, std::optional<std::string> symbol, int max) {
  const int page_size = std::clamp(max, 1, 100);
  std::vector<NewsItem> found;
  std::optional<long long> before;
  for (;;) {
    auto page = news({symbol, page_size, before});
    for (auto& item : page) {
      if (item.id <= id || static_cast<int>(found.size()) >= max) {
        std::reverse(found.begin(), found.end());
        return found;
      }
      found.push_back(std::move(item));
    }
    if (page.empty() || static_cast<int>(page.size()) < page_size) break;
    before = found.back().id;
  }
  std::reverse(found.begin(), found.end());
  return found;
}

void DpraMarket::wait_for_next_minute(std::chrono::milliseconds margin, StopSignal* stop) {
  using namespace std::chrono;
  const auto now = duration_cast<milliseconds>(system_clock::now().time_since_epoch());
  const auto next = (now / minutes(1) + 1) * minutes(1) + margin;
  const auto wait = duration_cast<milliseconds>(next - now);
  if (stop != nullptr) stop->wait_for(wait);
  else std::this_thread::sleep_for(wait);
}

// --------------------------------------------------------------- requests

Json DpraMarket::request(const std::string& method, const std::string& path,
                         const std::vector<std::pair<std::string, std::optional<std::string>>>& query,
                         const std::optional<Json>& body) {
  HttpRequest req;
  req.method = method;
  req.url = base_url_ + "/api/v1" + path;
  char separator = '?';
  for (const auto& [name, value] : query) {
    if (!value) continue;
    req.url += separator + url_encode(name) + "=" + url_encode(*value);
    separator = '&';
  }
  req.headers["accept"] = "application/json";
  req.headers["authorization"] = "Bearer " + api_key_;
  if (body) {
    req.headers["content-type"] = "application/json";
    req.body = body->dump();
  }
  req.timeout = timeout_;
  const std::string where = method + " " + path;
  const bool is_read = method == "GET";

  for (int attempt = 0;; ++attempt) {
    const bool can_retry = attempt < retries_;
    const auto backoff = std::chrono::milliseconds(1000LL << std::min(attempt, 20));

    HttpResponse response;
    try {
      response = transport_(req);
    } catch (const std::exception& error) {
      // No answer: an order may or may not have happened, so it is never sent again.
      if (is_read && can_retry) {
        sleep_(backoff);
        continue;
      }
      throw ApiError("network", 0, where + ": no answer from the server (" + error.what() + ").");
    }

    const int status = response.status;
    Json payload;
    bool is_json = true;
    try {
      payload = Json::parse(response.body);
    } catch (const JsonError&) {
      is_json = false;
    }
    const bool is_object = is_json && payload.is_object();
    if (status >= 200 && status < 300 && is_object) return payload;

    const auto retry_after = parse_retry_after(response.headers);
    std::string code = status == 429 ? "rate_limited" : "failed";
    if (is_object && payload["error"].is_string()) code = payload["error"].as_string();
    std::string message;
    if (is_object && payload["message"].is_string() && !payload["message"].as_string().empty()) {
      message = payload["message"].as_string();
    } else {
      message = where + " answered " + std::to_string(status) + (is_json ? "." : " with a body that is not JSON.");
    }

    // Rate limited: the server refused before doing anything, so even an order is safe to resend.
    if (status == 429 && can_retry) {
      sleep_(std::chrono::milliseconds(static_cast<long long>(retry_after.value_or(5.0) * 1000)));
      continue;
    }
    // A server failure: retry reads only. An order may have happened before the failure.
    const bool server_failed = status == 500 || status == 502 || status == 504 || (!is_object && (status >= 500 || status < 300));
    if (is_read && can_retry && server_failed) {
      sleep_(backoff);
      continue;
    }
    throw ApiError(code, status, message, retry_after);
  }
}

}  // namespace dpra
