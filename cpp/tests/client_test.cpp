#include "dpra_stock/client.hpp"

#include <cassert>
#include <ctime>
#include <string>
#include <vector>

using dpra_stock::Config;
using dpra_stock::DpraStockClient;
using dpra_stock::DpraStockError;
using dpra_stock::HttpRequest;
using dpra_stock::HttpResponse;

int main() {
  std::vector<HttpRequest> requests;
  Config config;
  config.supabase_url = "https://example.supabase.co/";
  config.anon_key = "public-key";
  config.access_token = "user-token";
  config.transport = [&requests](const HttpRequest& request) {
    requests.push_back(request);
    return HttpResponse{200, "OK", R"([{"bought":2,"paid":51}])"};
  };
  DpraStockClient client(std::move(config));

  const auto result = client.buy(" tlsc ", 2);
  assert(result["bought"] == 2);
  assert(requests.size() == 1);
  assert(requests[0].url == "https://example.supabase.co/rest/v1/rpc/market_buy");
  assert(requests[0].access_token == "user-token");
  const dpra_stock::Json expected_body{{"company", "TLSC"}, {"shares", 2}};
  assert(dpra_stock::Json::parse(requests[0].body) == expected_body);

  bool invalid_symbol_thrown = false;
  try {
    client.buy("bad-symbol", 1);
  } catch (const std::invalid_argument&) {
    invalid_symbol_thrown = true;
  }
  assert(invalid_symbol_thrown);
  assert(requests.size() == 1);

  Config error_config;
  error_config.supabase_url = "https://example.supabase.co";
  error_config.anon_key = "public-key";
  error_config.transport = [](const HttpRequest&) {
    return HttpResponse{400, "Bad Request",
                        R"({"code":"P0001","message":"insufficient_coins","details":"balance too low"})"};
  };
  DpraStockClient error_client(std::move(error_config));
  bool api_error_thrown = false;
  try {
    error_client.buy("TLSC", 1);
  } catch (const DpraStockError& error) {
    api_error_thrown = error.status == 400 && error.code == "P0001" &&
                       std::string(error.what()) == "insufficient_coins";
  }
  assert(api_error_thrown);

  Config refresh_config;
  refresh_config.supabase_url = "https://example.supabase.co";
  refresh_config.anon_key = "public-key";
  refresh_config.access_token = "expired-token";
  refresh_config.refresh_token = "old-refresh-token";
  refresh_config.expires_at = static_cast<std::int64_t>(std::time(nullptr)) - 1;
  std::vector<HttpRequest> refresh_requests;
  refresh_config.transport = [&refresh_requests](const HttpRequest& request) {
    refresh_requests.push_back(request);
    if (request.url.find("grant_type=refresh_token") != std::string::npos) {
      return HttpResponse{200, "OK",
                          R"({"access_token":"new-token","refresh_token":"new-refresh-token","expires_in":3600})"};
    }
    return HttpResponse{200, "OK", "[]"};
  };
  DpraStockClient refresh_client(std::move(refresh_config));
  assert(refresh_client.getCompanies().empty());
  assert(refresh_requests.size() == 2);
  assert(refresh_requests[1].access_token == "new-token");
}
