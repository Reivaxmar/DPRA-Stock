#pragma once

#include <curl/curl.h>
#include <nlohmann/json.hpp>

#include <cstdint>
#include <functional>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>

namespace dpra_stock {

using Json = nlohmann::json;

class DpraStockError : public std::runtime_error {
 public:
  explicit DpraStockError(std::string message, long status = 0,
                          std::string code = {}, std::string details = {},
                          std::string hint = {})
      : std::runtime_error(std::move(message)),
        status(status),
        code(std::move(code)),
        details(std::move(details)),
        hint(std::move(hint)) {}

  long status;
  std::string code;
  std::string details;
  std::string hint;
};

struct HttpRequest {
  std::string url;
  std::string method;
  std::string body;
  long timeout_ms;
  std::string anon_key;
  std::string access_token;
};

struct HttpResponse {
  long status;
  std::string status_text;
  std::string body;
};

using HttpTransport = std::function<HttpResponse(const HttpRequest&)>;

struct Config {
  std::string supabase_url;
  std::string anon_key;
  std::string access_token;
  std::string refresh_token;
  std::optional<std::int64_t> expires_at;
  long timeout_ms = 15'000;
  HttpTransport transport;
};

class DpraStockClient {
 public:
  explicit DpraStockClient(Config config);

  static DpraStockClient signInWithPassword(Config config, const std::string& email,
                                             const std::string& password);
  static DpraStockClient fromEnvironment(HttpTransport transport = {});

  Json currentUser();
  Json getCompanies();
  Json getMarketOverview();
  Json getMarketHistory(const std::string& symbol, int hours = 24);
  Json getNews(std::optional<std::string> symbol = std::nullopt, int limit = 50);
  Json getAccount();
  Json getHoldings();
  Json getTrades(int limit = 50);
  Json getLeaderboard(int limit = 10);
  Json advanceMarket();
  Json buy(const std::string& symbol, int shares);
  Json sell(const std::string& symbol, int shares);

 private:
  Config config_;
  std::optional<Json> user_;

  Json send(const std::string& path, const std::string& method = "GET",
            const Json& body = nullptr);
  Json request(const std::string& path, const std::string& method = "GET",
               const Json& body = nullptr);
  Json trade(const std::string& operation, const std::string& symbol, int shares);
  void setSession(const Json& session);
  void refreshIfNeeded();
};

}  // namespace dpra_stock
