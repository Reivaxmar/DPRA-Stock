// Unit tests for the C++ SDK, with a fake transport. No framework needed:
// run the binary, or `ctest`.

#include <chrono>
#include <cmath>
#include <fstream>
#include <functional>
#include <iostream>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#include "dpra_market/dpra_market.hpp"

using namespace dpra;
using namespace std::chrono_literals;

namespace {

int failures = 0;
int checks = 0;
std::string current;

#define CHECK(condition)                                                                       \
  do {                                                                                         \
    ++checks;                                                                                  \
    if (!(condition)) {                                                                        \
      ++failures;                                                                              \
      std::cerr << "FAIL [" << current << "] " << __FILE__ << ":" << __LINE__ << ": " #condition \
                << std::endl;                                                                  \
    }                                                                                          \
  } while (false)

template <class F>
void test(const std::string& name, F body) {
  current = name;
  try {
    body();
  } catch (const std::exception& error) {
    ++failures;
    std::cerr << "FAIL [" << name << "] threw: " << error.what() << std::endl;
  }
}

template <class F>
std::optional<ApiError> api_error(F body) {
  try {
    body();
  } catch (const ApiError& error) {
    return error;
  }
  return std::nullopt;
}

const std::string KEY = "dpra_" + [] {
  std::string s;
  for (int i = 0; i < 16; ++i) s += "ab12";
  return s;
}();
const std::string BASE = "https://dpra.test";

struct Fake {
  std::vector<std::function<HttpResponse()>> replies;
  std::vector<HttpRequest> calls;
  std::vector<long long> sleeps;

  Transport transport() {
    return [this](const HttpRequest& request) {
      calls.push_back(request);
      return replies[std::min(calls.size(), replies.size()) - 1]();
    };
  }

  DpraMarket client(int retries = 2, std::string lang = "en") {
    Options options;
    options.api_key = KEY;
    options.base_url = BASE;
    options.lang = std::move(lang);
    options.retries = retries;
    options.transport = transport();
    options.sleep = [this](std::chrono::milliseconds ms) { sleeps.push_back(ms.count()); };
    return DpraMarket(options);
  }
};

std::function<HttpResponse()> reply(const std::string& body, int status = 200, std::map<std::string, std::string> headers = {}) {
  return [=] { return HttpResponse{status, body, headers}; };
}

std::function<HttpResponse()> no_answer() {
  return []() -> HttpResponse { throw TransportError("connection refused"); };
}

bool ends_with(const std::string& s, const std::string& suffix) {
  return s.size() >= suffix.size() && s.compare(s.size() - suffix.size(), suffix.size(), suffix) == 0;
}

const std::string COMPANY =
    R"({"symbol":"TLSC","name":"Telescreen Industries","sector":"tech","price":120.5,"liquidity":500,"max_buy":500,"day_ago":110,"week_ago":null,"new_field":7})";

}  // namespace

int main() {
  // ------------------------------------------------------------------ json
  test("json round trip", [] {
    Json v = Json::parse(R"({"a":[1,2.5,-3e2,true,false,null],"b":"x\"é📈","c":{}})");
    CHECK(v["a"].as_array().size() == 6);
    CHECK(v["a"].as_array()[2].as_number() == -300);
    CHECK(v["b"].as_string() == "x\"\xC3\xA9\xF0\x9F\x93\x88");
    CHECK(v["missing"].is_null());
    CHECK(Json::parse(v.dump()).dump() == v.dump());
    bool threw = false;
    try {
      Json::parse("{\"a\":}");
    } catch (const JsonError&) {
      threw = true;
    }
    CHECK(threw);
  });

  // ---------------------------------------------------------------- quotes
  test("quotes match the site (DESC.md 5.2)", [] {
    std::ifstream file(DPRA_TESTDATA);
    std::stringstream text;
    text << file.rdbuf();
    const Json table = Json::parse(text.str());
    for (const Json& c : table["cases"].as_array()) {
      const Priced company{c["price"].as_number(), c["liquidity"].as_number()};
      const double shares = c["shares"].as_number();
      const auto buy = buy_quote(company, shares);
      if (c["buy"].is_null()) {
        CHECK(!buy);
      } else {
        CHECK(buy && buy->coins == c["buy"]["coins"].as_int());
        CHECK(buy && std::fabs(buy->after - c["buy"]["after"].as_number()) < 1e-9);
      }
      const auto sell = sell_quote(company, shares);
      CHECK(sell && sell->coins == c["sell"]["coins"].as_int());
      CHECK(sell && std::fabs(sell->after - c["sell"]["after"].as_number()) < 1e-9);
      CHECK(affordable_shares(company, c["coins"].as_number()) == c["affordable"].as_int());
    }
    for (const Json& bad : table["invalidShares"].as_array()) {
      CHECK(!buy_quote(Priced{10, 100}, bad.as_number()));
      CHECK(!sell_quote(Priced{10, 100}, bad.as_number()));
    }
    for (const Json& coins : table["nonPositiveCoins"].as_array()) CHECK(affordable_shares(Priced{10, 100}, coins.as_number()) == 0);
    CHECK(affordable_shares(Priced{1, 50.5}, 1e12) == 50);
    CHECK(max_buy(Priced{1, 50.5}) == 50);
    Company tlsc;
    tlsc.price = 120;
    tlsc.liquidity = 500;
    CHECK(buy_quote(tlsc, 10)->coins == 1225);  // works with Company too
  });

  // ----------------------------------------------------------- constructor
  test("constructor accepts and normalises", [] {
    Options options;
    options.api_key = "  " + KEY + "\n";
    options.base_url = BASE + "///";
    options.transport = [](const HttpRequest&) { return HttpResponse{}; };
    DpraMarket market(options);
    CHECK(market.base_url() == BASE);
    CHECK(market.lang() == "en");
    CHECK(market.retries() == 2);
  });

  test("constructor refuses malformed keys without repeating them", [] {
    for (const std::string key : {std::string(""), std::string("dpra_123"), "dpra_" + std::string(64, 'A'), "DPRA_" + std::string(64, 'a'),
                                  "dpra_" + std::string(65, 'a')}) {
      Options options;
      options.api_key = key;
      options.base_url = BASE;
      bool threw = false;
      try {
        DpraMarket market(options);
      } catch (const std::invalid_argument& error) {
        threw = true;
        CHECK(std::string(error.what()).find("/games/market/bots") != std::string::npos);
        if (!key.empty()) CHECK(std::string(error.what()).find(key) == std::string::npos);
      }
      CHECK(threw);
    }
  });

  test("constructor refuses an empty base_url", [] {
    Options options;
    options.api_key = KEY;
    options.base_url = " / ";
    bool threw = false;
    try {
      DpraMarket market(options);
    } catch (const std::invalid_argument&) {
      threw = true;
    }
    CHECK(threw);
  });

  // --------------------------------------------------------------- requests
  test("reads: method, path, query, headers and answers", [] {
    struct Case {
      std::function<void(DpraMarket&)> run;
      std::string url;
      std::string answer;
    };
    std::vector<Case> cases = {
        {[](DpraMarket& m) { CHECK(m.me().username == "W"); }, "/api/v1/me", R"({"username":"W","coins":3,"key":{"name":"k","prefix":"dpra_ab12ab","can_trade":true}})"},
        {[](DpraMarket& m) {
           auto market = m.market();
           CHECK(market.open);
           CHECK(market.companies.size() == 1);
           CHECK(market.companies[0].day_ago == 110.0);
           CHECK(!market.companies[0].week_ago);
           CHECK(market.companies[0].raw["new_field"].as_int() == 7);
         },
         "/api/v1/market?lang=es", R"({"open":true,"at":"x","companies":[)" + COMPANY + "]}"},
        {[](DpraMarket& m) { CHECK(m.companies().size() == 1); }, "/api/v1/market?lang=es", R"({"open":true,"at":"x","companies":[)" + COMPANY + "]}"},
        {[](DpraMarket& m) { CHECK(m.company("tl/sc").symbol == "TLSC"); }, "/api/v1/market/tl%2Fsc?lang=es", COMPANY},
        {[](DpraMarket& m) { CHECK(m.history("TLSC", 48).hours == 48); }, "/api/v1/market/TLSC/history?hours=48",
         R"({"symbol":"TLSC","hours":48,"prices":[{"at":"t","price":1.5}]})"},
        {[](DpraMarket& m) { CHECK(m.history("TLSC").prices.empty()); }, "/api/v1/market/TLSC/history", R"({"symbol":"TLSC","hours":24,"prices":[]})"},
        {[](DpraMarket& m) {
           auto news = m.news({"TLSC", 5, 99});
           CHECK(news.size() == 2);
           CHECK(news[0].symbol == std::optional<std::string>("TLSC"));
           CHECK(!news[1].symbol);
           CHECK(!news[1].headline);
         },
         "/api/v1/news?symbol=TLSC&limit=5&before=99&lang=es",
         R"({"news":[{"id":2,"kind":"k","symbol":"TLSC","headline":"h","shock":-4.2,"at":"t"},{"id":1,"kind":"k","symbol":null,"headline":null,"shock":1,"at":"t"}]})"},
        {[](DpraMarket& m) { CHECK(m.news().empty()); }, "/api/v1/news?lang=es", R"({"news":[]})"},
        {[](DpraMarket& m) {
           auto p = m.portfolio();
           CHECK(p.worth == 1276);
           CHECK(p.holdings[0].value == 1176);
         },
         "/api/v1/portfolio", R"({"coins":100,"holdings":[{"symbol":"TLSC","shares":10,"cost":1200.5,"price":120,"value":1176}],"worth":1276})"},
        {[](DpraMarket& m) { CHECK(m.trades({3, std::nullopt})[0].shares == -2); }, "/api/v1/trades?limit=3",
         R"({"trades":[{"id":77,"symbol":"TLSC","side":"sell","shares":-2,"coins":-230,"price":119,"at":"t"}]})"},
        {[](DpraMarket& m) { CHECK(m.leaderboard(2)[0].rank == 1); }, "/api/v1/leaderboard?limit=2",
         R"({"leaders":[{"rank":1,"username":"W","profit":300,"holdings":100,"trades":4}]})"},
    };
    for (auto& c : cases) {
      Fake fake;
      fake.replies = {reply(c.answer)};
      DpraMarket market = fake.client(2, "es");
      c.run(market);
      CHECK(fake.calls.size() == 1);
      CHECK(fake.calls[0].method == "GET");
      CHECK(fake.calls[0].url == BASE + c.url);
      CHECK(fake.calls[0].headers["authorization"] == "Bearer " + KEY);
      CHECK(fake.calls[0].headers["accept"] == "application/json");
      CHECK(fake.calls[0].headers.count("content-type") == 0);
      CHECK(fake.calls[0].body.empty());
    }
  });

  test("orders", [] {
    for (const std::string side : {"buy", "sell"}) {
      Fake fake;
      fake.replies = {reply(R"({"symbol":"TLSC","side":")" + side + R"(","shares":5,"coins":610,"price":121.71,"balance":null})")};
      DpraMarket market = fake.client();
      OrderResult result = side == "buy" ? market.buy("TLSC", 5) : market.sell("TLSC", 5);
      CHECK(result.coins == 610);
      CHECK(!result.balance);
      CHECK(fake.calls[0].method == "POST");
      CHECK(fake.calls[0].url == BASE + "/api/v1/orders");
      CHECK(fake.calls[0].headers["content-type"] == "application/json");
      CHECK(fake.calls[0].body == R"({"symbol":"TLSC","side":")" + side + R"(","shares":5})");
    }
  });

  // ----------------------------------------------------------------- errors
  test("an error body becomes an ApiError", [] {
    Fake fake;
    fake.replies = {reply(R"({"error":"insufficient_coins","message":"Not enough coins for this purchase."})", 409)};
    DpraMarket market = fake.client();
    auto error = api_error([&] { market.buy("TLSC", 1); });
    CHECK(error && error->code == "insufficient_coins" && error->status == 409);
    CHECK(error && std::string(error->what()) == "Not enough coins for this purchase.");
  });

  test("a body that is not JSON is failed", [] {
    Fake fake;
    fake.replies = {reply("<html>teapot</html>", 418)};
    DpraMarket market = fake.client();
    auto error = api_error([&] { market.me(); });
    CHECK(error && error->code == "failed" && error->status == 418);
    CHECK(error && std::string(error->what()).find("GET /me") != std::string::npos);
    CHECK(error && std::string(error->what()).find(KEY) == std::string::npos);
  });

  test("retry_after is read from the header", [] {
    Fake fake;
    fake.replies = {reply(R"({"error":"rate_limited"})", 429, {{"retry-after", "17"}})};
    DpraMarket market = fake.client(0);
    auto error = api_error([&] { market.me(); });
    CHECK(error && error->code == "rate_limited" && error->retry_after == 17.0);
  });

  // ---------------------------------------------------------------- retries
  test("429 waits for Retry-After then succeeds, even for an order", [] {
    Fake fake;
    fake.replies = {reply(R"({"error":"rate_limited"})", 429, {{"retry-after", "3"}}),
                    reply(R"({"symbol":"TLSC","side":"buy","shares":1,"coins":1,"price":1,"balance":1})")};
    DpraMarket market = fake.client();
    CHECK(market.buy("TLSC", 1).coins == 1);
    CHECK(fake.sleeps == std::vector<long long>{3000});
  });

  test("429 without Retry-After waits 5 s", [] {
    Fake fake;
    fake.replies = {reply(R"({"error":"rate_limited"})", 429), reply(R"({"news":[]})")};
    DpraMarket market = fake.client();
    market.news();
    CHECK(fake.sleeps == std::vector<long long>{5000});
  });

  test("a GET that gets a 500 is tried retries + 1 times", [] {
    Fake fake;
    fake.replies = {reply(R"({"error":"failed"})", 500)};
    DpraMarket market = fake.client();
    auto error = api_error([&] { market.me(); });
    CHECK(error && error->status == 500);
    CHECK(fake.calls.size() == 3);
    CHECK((fake.sleeps == std::vector<long long>{1000, 2000}));
  });

  test("a GET is retried on 502/504 that is not JSON, and on a network error", [] {
    for (auto first : {reply("gateway", 502), reply("gateway", 504), no_answer()}) {
      Fake fake;
      fake.replies = {first, reply(R"({"leaders":[]})")};
      DpraMarket market = fake.client();
      CHECK(market.leaderboard().empty());
      CHECK(fake.calls.size() == 2);
    }
  });

  test("a POST that gets a 500 or a network error is tried exactly once", [] {
    for (auto first : {reply(R"({"error":"failed"})", 500), no_answer()}) {
      Fake fake;
      fake.replies = {first};
      DpraMarket market = fake.client(5);
      auto error = api_error([&] { market.sell("TLSC", 1); });
      CHECK(error.has_value());
      CHECK(fake.calls.size() == 1);
    }
    Fake fake;
    fake.replies = {no_answer()};
    DpraMarket market = fake.client(5);
    auto error = api_error([&] { market.buy("TLSC", 1); });
    CHECK(error && error->code == "network" && error->status == 0);
    CHECK(error && std::string(error->what()).find(KEY) == std::string::npos);
  });

  test("503 and other 4xx are not retried", [] {
    const std::vector<std::pair<int, std::string>> cases = {{503, "market_closed"}, {400, "bad_request"}, {401, "unauthorized"},     {403, "forbidden"},
                                                            {404, "unknown_company"}, {409, "not_enough_shares"}, {422, "too_large"}};
    for (const auto& [status, code] : cases) {
      Fake fake;
      fake.replies = {reply(R"({"error":")" + code + R"(","message":"m"})", status)};
      DpraMarket market = fake.client();
      auto error = api_error([&] { market.company("TLSC"); });
      CHECK(error && error->code == code && error->status == status);
      CHECK(fake.calls.size() == 1);
    }
  });

  // ----------------------------------------------------------------- extras
  test("all_trades pages back with before", [] {
    Fake fake;
    fake.replies = {reply(R"({"trades":[{"id":9},{"id":8}]})"), reply(R"({"trades":[{"id":7},{"id":6}]})"), reply(R"({"trades":[{"id":5}]})")};
    DpraMarket market = fake.client();
    auto all = market.all_trades(2);
    CHECK(all.size() == 5 && all.back().id == 5);
    CHECK(ends_with(fake.calls[1].url, "before=8"));
    CHECK(ends_with(fake.calls[2].url, "before=6"));
  });

  test("news_since returns newer items, oldest first", [] {
    Fake fake;
    fake.replies = {reply(R"({"news":[{"id":12},{"id":11},{"id":10},{"id":9}]})")};
    DpraMarket market = fake.client();
    auto items = market.news_since(10);
    CHECK(items.size() == 2 && items[0].id == 11 && items[1].id == 12);
    CHECK(fake.calls.size() == 1);
  });

  // ---------------------------------------------------------------- run_bot
  test("run_bot runs the first turn at once and the next ones every apart", [] {
    std::vector<long long> starts;
    const auto t0 = std::chrono::steady_clock::now();
    BotOptions options;
    options.every = 50ms;
    options.turns = 3;
    run_bot([&](int) { starts.push_back(std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count()); }, options);
    CHECK(starts.size() == 3);
    // A wait never ends early; a busy CI machine may make it end late.
    CHECK(starts[0] < 200);
    CHECK(starts[1] >= 50 && starts[1] < 450);
    CHECK(starts[2] >= 100 && starts[2] < 900);
    CHECK(starts[2] - starts[1] >= 40);
  });

  test("run_bot hands the client and counts turns from 1", [] {
    std::string client = "c";
    std::vector<int> turns;
    BotOptions options;
    options.every = 0ms;
    options.turns = 2;
    run_bot(client, [&](std::string& c, int turn) {
      CHECK(c == "c");
      turns.push_back(turn);
    }, options);
    CHECK((turns == std::vector<int>{1, 2}));
  });

  test("run_bot survives a failing turn and stops on unauthorized or Stop", [] {
    int turns = 0;
    BotOptions options;
    options.every = 0ms;
    options.turns = 3;
    options.on_error = [](const std::exception&, int) { return ErrorDecision::Continue; };
    run_bot([&](int turn) {
      ++turns;
      if (turn == 1) throw std::runtime_error("boom");
    }, options);
    CHECK(turns == 3);

    turns = 0;
    options.turns = 10;
    run_bot([&](int) {
      ++turns;
      throw ApiError("unauthorized", 401, "gone");
    }, options);
    CHECK(turns == 1);

    turns = 0;
    options.on_error = [](const std::exception&, int turn) { return turn == 3 ? ErrorDecision::Stop : ErrorDecision::Continue; };
    run_bot([&](int) {
      ++turns;
      throw std::runtime_error("x");
    }, options);
    CHECK(turns == 3);
  });

  test("run_bot ends at once when stopped mid-wait, and does not wait after the last turn", [] {
    StopSignal stop;
    int turns = 0;
    BotOptions options;
    options.every = 10s;
    options.stop = &stop;
    std::thread stopper([&] {
      std::this_thread::sleep_for(60ms);
      stop.request_stop();
    });
    const auto t0 = std::chrono::steady_clock::now();
    run_bot([&](int) { ++turns; }, options);
    stopper.join();
    CHECK(turns == 1);
    CHECK(std::chrono::steady_clock::now() - t0 < 1s);

    BotOptions once;
    once.every = 10s;
    once.turns = 1;
    const auto t1 = std::chrono::steady_clock::now();
    run_bot([](int) {}, once);
    CHECK(std::chrono::steady_clock::now() - t1 < 1s);
  });

  if (failures > 0) {
    std::cerr << failures << " of " << checks << " checks failed" << std::endl;
    return 1;
  }
  std::cout << "All " << checks << " checks passed" << std::endl;
  return 0;
}
