#pragma once

#include <chrono>
#include <functional>
#include <map>
#include <optional>
#include <string>
#include <vector>

#include "dpra_market/errors.hpp"
#include "dpra_market/json.hpp"
#include "dpra_market/types.hpp"

namespace dpra {

class StopSignal;

/** A request, as handed to a transport. */
struct HttpRequest {
  std::string method;  ///< "GET" or "POST".
  std::string url;
  std::map<std::string, std::string> headers;
  std::string body;  ///< Empty for GET.
  std::chrono::milliseconds timeout{30'000};
};

/** A transport's answer, whatever its status. Header names in lower case. */
struct HttpResponse {
  int status = 0;
  std::string body;
  std::map<std::string, std::string> headers;
};

/** Sends a request. Throws TransportError (or any exception) when no answer came back. */
using Transport = std::function<HttpResponse(const HttpRequest&)>;

/** The libcurl transport, if the SDK was built with DPRA_MARKET_WITH_CURL (the default). */
HttpResponse curl_transport(const HttpRequest& request);

/** Options for DpraMarket. */
struct Options {
  /// A key from the site's /games/market/bots page: "dpra_" and 64 lowercase hex digits.
  std::string api_key;
  /// The site's address, without /api/v1, such as "https://dpra.example.com".
  std::string base_url;
  /// The language of company names and headlines: "en" (default), "es" or "ca".
  std::string lang = "en";
  /// Extra attempts after a failure that is safe to retry.
  int retries = 2;
  /// Time before a request is given up as a network error.
  std::chrono::milliseconds timeout{30'000};
  /// Sends requests. Defaults to curl_transport.
  Transport transport;
  /// Waits between retries. Defaults to std::this_thread::sleep_for; tests can pass a fake.
  std::function<void(std::chrono::milliseconds)> sleep;
};

struct NewsQuery {
  std::optional<std::string> symbol;
  std::optional<int> limit;
  std::optional<long long> before;
};

struct TradesQuery {
  std::optional<int> limit;
  std::optional<long long> before;
};

/**
 * A client for the DPRA market API.
 *
 *     auto market = dpra::DpraMarket::from_env();
 *     for (const auto& c : market.companies()) std::cout << c.symbol << " " << c.price << "\n";
 *     market.buy("TLSC", 5);
 */
class DpraMarket {
 public:
  /** Throws std::invalid_argument for a malformed key or an empty base_url. */
  explicit DpraMarket(Options options);

  /**
   * A client from DPRA_API_KEY, DPRA_URL and optionally DPRA_LANG. Fields
   * already set in `options` win over the environment.
   */
  static DpraMarket from_env(Options options = {});

  const std::string& base_url() const { return base_url_; }
  const std::string& lang() const { return lang_; }
  int retries() const { return retries_; }

  // Reads.
  Me me();                                                        ///< GET /me
  Market market();                                                ///< GET /market
  std::vector<Company> companies();                               ///< GET /market, the companies only
  Company company(const std::string& symbol);                     ///< GET /market/{symbol}
  History history(const std::string& symbol, std::optional<int> hours = std::nullopt);  ///< GET /market/{symbol}/history
  std::vector<NewsItem> news(const NewsQuery& query = {});        ///< GET /news, newest first
  Portfolio portfolio();                                          ///< GET /portfolio
  std::vector<Trade> trades(const TradesQuery& query = {});       ///< GET /trades, newest first
  std::vector<Leader> leaderboard(std::optional<int> limit = std::nullopt);  ///< GET /leaderboard

  // Orders: POST /orders. Never retried after a 500 or a network error.
  OrderResult buy(const std::string& symbol, long long shares);
  OrderResult sell(const std::string& symbol, long long shares);
  OrderResult order(const std::string& symbol, const std::string& side, long long shares);

  // Extras.
  /** Every trade, newest first, paging back with `before` until the list ends. */
  std::vector<Trade> all_trades(int page_size = 200);
  /** Every piece of news, newest first, paging back with `before` until the list ends. */
  std::vector<NewsItem> all_news(std::optional<std::string> symbol = std::nullopt, int page_size = 100);
  /** News with an id greater than `id`, oldest first; at most `max` items (the newest). */
  std::vector<NewsItem> news_since(long long id, std::optional<std::string> symbol = std::nullopt, int max = 500);
  /** Sleeps until `margin` after the next UTC minute starts. Returns early if `stop` is requested. */
  void wait_for_next_minute(std::chrono::milliseconds margin = std::chrono::milliseconds(1'000), StopSignal* stop = nullptr);

  /** Sends a request and returns the answer's JSON, with the SDK's errors and retries. */
  Json request(const std::string& method, const std::string& path,
               const std::vector<std::pair<std::string, std::optional<std::string>>>& query = {},
               const std::optional<Json>& body = std::nullopt);

 private:
  std::string api_key_;
  std::string base_url_;
  std::string lang_;
  int retries_;
  std::chrono::milliseconds timeout_;
  Transport transport_;
  std::function<void(std::chrono::milliseconds)> sleep_;
};

/** Percent-encodes a path part or a query value. */
std::string url_encode(const std::string& text);

}  // namespace dpra
