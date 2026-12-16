// A mean-reversion bot (DESC.md 4.7). Every 5 minutes:
//   - sell any holding whose value is 5% above its cost or 10% below it;
//   - buy the company furthest below its price a day ago, with a tenth of the coins.
// Orders are only printed unless DPRA_LIVE=1.
//
//   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com ./build/mean_reversion

#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <iostream>

#include "dpra_market/dpra_market.hpp"

static dpra::StopSignal stop;

int main() try {
  std::signal(SIGINT, [](int) { stop.request_stop(); });
  const char* live_env = std::getenv("DPRA_LIVE");
  const bool live = live_env != nullptr && std::string(live_env) == "1";
  const char* every_env = std::getenv("DPRA_EVERY_MS");

  auto market = dpra::DpraMarket::from_env();
  std::cout << "Mean reversion on " << market.base_url() << (live ? "" : " (dry run: set DPRA_LIVE=1 to trade)") << std::endl;

  dpra::BotOptions options;
  options.every = std::chrono::milliseconds(every_env != nullptr ? std::atoll(every_env) : 5 * 60'000);
  options.stop = &stop;
  options.on_error = [](const std::exception& error, int turn) {
    const auto* api = dynamic_cast<const dpra::ApiError*>(&error);
    if (api != nullptr) std::cout << "Turn " << turn << ": " << api->code << ": " << api->what() << std::endl;
    else std::cout << "Turn " << turn << " failed: " << error.what() << std::endl;
    return dpra::ErrorDecision::Continue;
  };

  dpra::run_bot(market, [&](dpra::DpraMarket& m, int turn) {
    const auto snapshot = m.market();
    const auto portfolio = m.portfolio();
    std::printf("\nTurn %d: %lld coins, worth %lld\n", turn, portfolio.coins, portfolio.worth);
    if (!snapshot.open) {
      std::cout << "The market is closed; waiting." << std::endl;
      return;
    }

    for (const auto& h : portfolio.holdings) {
      const double change = h.value / h.cost - 1;
      if (change >= 0.05 || change <= -0.10) {
        std::printf("Sell %lld %s (%+.1f%% against cost)\n", h.shares, h.symbol.c_str(), change * 100);
        if (live) m.sell(h.symbol, h.shares);
      }
    }

    const dpra::Company* fallen = nullptr;
    double worst = 0;
    for (const auto& c : snapshot.companies) {
      if (!c.day_ago || *c.day_ago == 0) continue;
      const double change = c.price / *c.day_ago - 1;
      if (change < worst) {
        worst = change;
        fallen = &c;
      }
    }
    if (fallen == nullptr) {
      std::cout << "Nothing is below yesterday's price." << std::endl;
      return;
    }
    const long long shares = dpra::affordable_shares(*fallen, static_cast<double>(portfolio.coins) / 10);
    if (shares < 1) {
      std::cout << "A tenth of the coins cannot buy one " << fallen->symbol << "." << std::endl;
      return;
    }
    std::printf("Buy %lld %s at %.4f (%+.1f%% in a day)\n", shares, fallen->symbol.c_str(), fallen->price, worst * 100);
    if (live) {
      const auto result = m.buy(fallen->symbol, shares);
      std::printf("Paid %lld; %lld coins left.\n", result.coins, result.balance.value_or(-1));
    }
  }, options);
  return 0;
} catch (const std::exception& error) {
  std::cerr << error.what() << "\n";
  return 1;
}
