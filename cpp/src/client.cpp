#include "dpra_stock/client.hpp"

#include <algorithm>
#include <array>
#include <cctype>
#include <cstdlib>
#include <ctime>
#include <mutex>
#include <sstream>
#include <string_view>
#include <vector>

namespace dpra_stock {
namespace {

constexpr int kMaxHistoryHours = 24 * 366;
constexpr long kDefaultTimeoutMs = 15'000;

HttpResponse curlTransport(const HttpRequest& request) {
  static std::once_flag initialized;
  std::call_once(initialized, [] {
    if (curl_global_init(CURL_GLOBAL_DEFAULT) != CURLE_OK) {
      throw DpraStockError("Unable to initialize libcurl");
    }
  });

  CURL* handle = curl_easy_init();
  if (!handle) throw DpraStockError("Unable to create a Supabase HTTP request");

  std::string response_body;
  curl_slist* headers = nullptr;
  headers = curl_slist_append(headers, ("apikey: " + request.anon_key).c_str());
  headers =
      curl_slist_append(headers, ("Authorization: Bearer " + request.access_token).c_str());
  headers = curl_slist_append(headers, "Accept: application/json");
  if (!request.body.empty()) {
    headers = curl_slist_append(headers, "Content-Type: application/json");
  }

  curl_easy_setopt(handle, CURLOPT_URL, request.url.c_str());
  curl_easy_setopt(handle, CURLOPT_CUSTOMREQUEST, request.method.c_str());
  curl_easy_setopt(handle, CURLOPT_HTTPHEADER, headers);
  curl_easy_setopt(handle, CURLOPT_TIMEOUT_MS, request.timeout_ms);
  curl_easy_setopt(handle, CURLOPT_WRITEFUNCTION,
                   +[](char* data, std::size_t size, std::size_t count, void* output) {
                     static_cast<std::string*>(output)->append(data, size * count);
                     return size * count;
                   });
  curl_easy_setopt(handle, CURLOPT_WRITEDATA, &response_body);
  if (!request.body.empty()) {
    curl_easy_setopt(handle, CURLOPT_POSTFIELDS, request.body.c_str());
    curl_easy_setopt(handle, CURLOPT_POSTFIELDSIZE, request.body.size());
  }

  const CURLcode result = curl_easy_perform(handle);
  long status = 0;
  curl_easy_getinfo(handle, CURLINFO_RESPONSE_CODE, &status);
  const std::string transport_error = curl_easy_strerror(result);
  curl_slist_free_all(headers);
  curl_easy_cleanup(handle);
  if (result != CURLE_OK) {
    throw DpraStockError("Supabase request failed: " + transport_error);
  }
  return {status, "HTTP status " + std::to_string(status), std::move(response_body)};
}

std::string environmentValue(const char* name) {
  const char* value = std::getenv(name);
  return value == nullptr ? std::string{} : std::string(value);
}

std::string normalizeSymbol(const std::string& symbol) {
  std::string normalized = symbol;
  const auto first = std::find_if_not(normalized.begin(), normalized.end(),
                                      [](unsigned char ch) { return std::isspace(ch); });
  const auto last = std::find_if_not(normalized.rbegin(), normalized.rend(),
                                     [](unsigned char ch) { return std::isspace(ch); })
                        .base();
  normalized = first < last ? std::string(first, last) : std::string{};
  std::transform(normalized.begin(), normalized.end(), normalized.begin(),
                 [](unsigned char ch) { return static_cast<char>(std::toupper(ch)); });
  if (normalized.size() < 3 || normalized.size() > 5 ||
      !std::all_of(normalized.begin(), normalized.end(), [](unsigned char ch) {
        return std::isalnum(ch) != 0;
      })) {
    throw std::invalid_argument("symbol must contain 3 to 5 letters or digits");
  }
  return normalized;
}

void validateLimit(int value, int maximum, const std::string& name) {
  if (value < 1 || value > maximum) {
    throw std::out_of_range(name + " must be an integer from 1 to " +
                            std::to_string(maximum));
  }
}

std::string base64UrlDecode(const std::string& input) {
  static constexpr std::string_view alphabet =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  std::string output;
  int value = 0;
  int bits = -8;
  for (const unsigned char ch : input) {
    const auto index = alphabet.find(static_cast<char>(ch));
    if (index == std::string_view::npos) break;
    value = (value << 6) | static_cast<int>(index);
    bits += 6;
    if (bits >= 0) {
      output.push_back(static_cast<char>((value >> bits) & 0xFF));
      bits -= 8;
    }
  }
  return output;
}

std::optional<std::int64_t> tokenExpiration(const std::string& token) {
  const auto first_dot = token.find('.');
  if (first_dot == std::string::npos) return std::nullopt;
  const auto second_dot = token.find('.', first_dot + 1);
  if (second_dot == std::string::npos) return std::nullopt;
  try {
    const Json payload = Json::parse(base64UrlDecode(
        token.substr(first_dot + 1, second_dot - first_dot - 1)));
    if (payload.contains("exp") && payload["exp"].is_number()) {
      return payload["exp"].get<std::int64_t>();
    }
  } catch (const Json::exception&) {
  }
  return std::nullopt;
}

std::string jsonStringField(const Json& value, const char* key) {
  if (!value.is_object() || !value.contains(key) || value[key].is_null()) return {};
  if (value[key].is_string()) return value[key].get<std::string>();
  return value[key].dump();
}

std::string errorMessage(const Json& payload, const std::string& status_text, long status) {
  for (const char* key : {"message", "msg", "error_description", "error"}) {
    const auto message = jsonStringField(payload, key);
    if (!message.empty()) return message;
  }
  return status_text.empty() ? "Supabase request failed with status " + std::to_string(status)
                             : status_text;
}

std::string encodeQuery(const std::string& value) {
  static constexpr char hex[] = "0123456789ABCDEF";
  std::string encoded;
  for (const unsigned char ch : value) {
    if (std::isalnum(ch) || ch == '-' || ch == '_' || ch == '.' || ch == '~') {
      encoded.push_back(static_cast<char>(ch));
    } else {
      encoded.push_back('%');
      encoded.push_back(hex[ch >> 4]);
      encoded.push_back(hex[ch & 0x0F]);
    }
  }
  return encoded;
}

}  // namespace

DpraStockClient::DpraStockClient(Config config) : config_(std::move(config)) {
  if (config_.supabase_url.empty()) throw std::invalid_argument("supabase_url is required");
  if (config_.anon_key.empty()) throw std::invalid_argument("anon_key is required");
  if (config_.timeout_ms < 1) throw std::invalid_argument("timeout_ms must be positive");
  while (!config_.supabase_url.empty() && config_.supabase_url.back() == '/') {
    config_.supabase_url.pop_back();
  }
  if (!config_.expires_at) config_.expires_at = tokenExpiration(config_.access_token);
}

DpraStockClient DpraStockClient::signInWithPassword(Config config, const std::string& email,
                                                     const std::string& password) {
  if (email.empty()) throw std::invalid_argument("email is required");
  if (password.empty()) throw std::invalid_argument("password is required");
  DpraStockClient client(std::move(config));
  const Json session = client.send("auth/v1/token?grant_type=password", "POST",
                                   Json{{"email", email}, {"password", password}});
  client.setSession(session);
  return client;
}

DpraStockClient DpraStockClient::fromEnvironment(HttpTransport transport) {
  Config config;
  config.supabase_url = environmentValue("SUPABASE_URL");
  config.anon_key = environmentValue("SUPABASE_ANON_KEY");
  config.access_token = environmentValue("DPRA_ACCESS_TOKEN");
  config.refresh_token = environmentValue("DPRA_REFRESH_TOKEN");
  config.transport = std::move(transport);
  if (config.supabase_url.empty() || config.anon_key.empty()) {
    throw std::invalid_argument("SUPABASE_URL and SUPABASE_ANON_KEY are required");
  }
  if (!config.access_token.empty()) return DpraStockClient(std::move(config));
  const auto email = environmentValue("DPRA_EMAIL");
  const auto password = environmentValue("DPRA_PASSWORD");
  if (email.empty() || password.empty()) {
    throw std::invalid_argument("Set DPRA_ACCESS_TOKEN or both DPRA_EMAIL and DPRA_PASSWORD");
  }
  return signInWithPassword(std::move(config), email, password);
}

Json DpraStockClient::send(const std::string& path, const std::string& method,
                           const Json& body) {
  const bool has_body = !body.is_null();
  const HttpRequest http_request{config_.supabase_url + "/" + path,
                                 method,
                                 has_body ? body.dump() : std::string{},
                                 config_.timeout_ms,
                                 config_.anon_key,
                                 config_.access_token.empty() ? config_.anon_key
                                                              : config_.access_token};

  HttpResponse response;
  try {
    response = config_.transport ? config_.transport(http_request) : curlTransport(http_request);
  } catch (const DpraStockError&) {
    throw;
  } catch (const std::exception& error) {
    throw DpraStockError("Supabase request failed: " + std::string(error.what()));
  }

  Json payload = nullptr;
  if (!response.body.empty()) {
    try {
      payload = Json::parse(response.body);
    } catch (const Json::parse_error&) {
      payload = response.body;
    }
  }
  if (response.status < 200 || response.status >= 300) {
    throw DpraStockError(errorMessage(payload, response.status_text, response.status),
                         response.status, jsonStringField(payload, "code"),
                         jsonStringField(payload, "details"), jsonStringField(payload, "hint"));
  }
  return payload;
}

void DpraStockClient::setSession(const Json& session) {
  if (!session.is_object() || !session.contains("access_token") ||
      !session["access_token"].is_string() || session["access_token"].get<std::string>().empty()) {
    throw DpraStockError("Supabase authentication response has no access token");
  }
  config_.access_token = session["access_token"].get<std::string>();
  config_.refresh_token = session.value("refresh_token", std::string{});
  const auto now = static_cast<std::int64_t>(std::time(nullptr));
  if (session.contains("expires_at") && session["expires_at"].is_number()) {
    config_.expires_at = session["expires_at"].get<std::int64_t>();
  } else {
    config_.expires_at = now + session.value("expires_in", 3600);
  }
  if (session.contains("user") && !session["user"].is_null()) {
    user_ = session["user"];
  } else {
    user_.reset();
  }
}

void DpraStockClient::refreshIfNeeded() {
  if (config_.refresh_token.empty() || !config_.expires_at ||
      *config_.expires_at > static_cast<std::int64_t>(std::time(nullptr)) + 60) {
    return;
  }
  const Json session =
      send("auth/v1/token?grant_type=refresh_token", "POST",
           Json{{"refresh_token", config_.refresh_token}});
  setSession(session);
}

Json DpraStockClient::request(const std::string& path, const std::string& method,
                              const Json& body) {
  refreshIfNeeded();
  return send(path, method, body);
}

Json DpraStockClient::currentUser() {
  if (user_) return *user_;
  user_ = request("auth/v1/user");
  return *user_;
}

Json DpraStockClient::getCompanies() {
  return request("rest/v1/market_companies?select=symbol%2Csector%2Cprice%2Clisting_price%2Cvolatility%2Cdepth%2Cposition&order=position.asc");
}

Json DpraStockClient::getMarketOverview() {
  return request("rest/v1/rpc/market_overview", "POST", Json::object());
}

Json DpraStockClient::getMarketHistory(const std::string& symbol, int hours) {
  const auto company = normalizeSymbol(symbol);
  if (hours < 1 || hours > kMaxHistoryHours) {
    throw std::out_of_range("hours must be an integer from 1 to 8784");
  }
  return request("rest/v1/rpc/market_history", "POST",
                 Json{{"company", company}, {"hours", hours}});
}

Json DpraStockClient::getNews(std::optional<std::string> symbol, int limit) {
  validateLimit(limit, 100, "limit");
  std::string query =
      "select=id%2Ckind%2Csymbol%2Cshock%2Cfair%2Cpublished_at&order=published_at.desc&limit=" +
      std::to_string(limit);
  if (symbol) query += "&symbol=eq." + encodeQuery(normalizeSymbol(*symbol));
  return request("rest/v1/market_news?" + query);
}

Json DpraStockClient::getAccount() {
  const Json user = currentUser();
  if (!user.is_object() || !user.contains("id") || user["id"].is_null()) {
    throw DpraStockError("Supabase did not return an authenticated user");
  }
  const std::string user_id =
      user["id"].is_string() ? user["id"].get<std::string>() : user["id"].dump();
  const Json profiles = request("rest/v1/profiles?select=coins&id=eq." +
                                encodeQuery(user_id) + "&limit=1");
  const Json holdings = request("rest/v1/market_holdings?select=symbol%2Cshares%2Ccost&order=symbol.asc");
  if (!profiles.is_array() || profiles.empty()) {
    throw DpraStockError("No DPRA profile was found for the authenticated user");
  }
  Json normalized_holdings = holdings;
  for (auto& holding : normalized_holdings) {
    if (holding.contains("cost") && holding["cost"].is_string()) {
      const auto text = holding["cost"].get<std::string>();
      std::size_t parsed = 0;
      const auto cost = std::stod(text, &parsed);
      if (parsed != text.size()) {
        throw DpraStockError("Supabase returned an invalid holding cost");
      }
      holding["cost"] = cost;
    }
  }
  return Json{{"user", user},
              {"coins", profiles[0].value("coins", Json{})},
              {"holdings", normalized_holdings}};
}

Json DpraStockClient::getHoldings() {
  return request("rest/v1/market_holdings?select=symbol%2Cshares%2Ccost&order=symbol.asc");
}

Json DpraStockClient::getTrades(int limit) {
  validateLimit(limit, 1000, "limit");
  return request("rest/v1/market_trades?select=id%2Csymbol%2Cshares%2Ccoins%2Cprice%2Ctraded_at&order=traded_at.desc&limit=" +
                 std::to_string(limit));
}

Json DpraStockClient::getLeaderboard(int limit) {
  validateLimit(limit, 50, "limit");
  return request("rest/v1/rpc/market_leaderboard", "POST", Json{{"how_many", limit}});
}

Json DpraStockClient::advanceMarket() {
  return request("rest/v1/rpc/market_advance", "POST", Json::object());
}

Json DpraStockClient::buy(const std::string& symbol, int shares) {
  return trade("market_buy", symbol, shares);
}

Json DpraStockClient::sell(const std::string& symbol, int shares) {
  return trade("market_sell", symbol, shares);
}

Json DpraStockClient::trade(const std::string& operation, const std::string& symbol, int shares) {
  const auto company = normalizeSymbol(symbol);
  if (shares < 1) throw std::out_of_range("shares must be a positive integer");
  const Json result = request("rest/v1/rpc/" + operation, "POST",
                              Json{{"company", company}, {"shares", shares}});
  return result.is_array() && !result.empty() ? result[0] : Json(nullptr);
}

}  // namespace dpra_stock
