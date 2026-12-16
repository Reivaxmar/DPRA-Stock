// A random trader: every minute it flips a coin, picks a random company, and
// buys or sells a random, small number of shares. A way to see the SDK work,
// not a way to get rich: every trade pays the 1% levy.
//
// Safety rails:
//   - orders are only printed unless DPRA_LIVE=1;
//   - it never spends more than DPRA_MAX_SPEND coins per trade (100 by default);
//   - it stops after DPRA_TURNS turns (30 by default), or on Ctrl+C.
//
//   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com ./build/random_trader

#include <csignal>
#include <cstdlib>
#include <iostream>
#include <random>

#include "dpra_market/dpra_market.hpp"

static dpra::StopSignal stop;

static double env_number(const char* name, double fallback) {
  const char* value = std::getenv(name);
  return value != nullptr && *value != '\0' ? std::atof(value) : fallback;
}

int main() try {
  std::signal(SIGINT, [](int) { stop.request_stop(); });
  const bool live = std::getenv("DPRA_LIVE") != nullptr && std::string(std::getenv("DPRA_LIVE")) == "1";
  const double max_spend = env_number("DPRA_MAX_SPEND", 100);
  const int turns = static_cast<int>(env_number("DPRA_TURNS", 30));

  auto market = dpra::DpraMarket::from_env();
  std::mt19937 random(std::random_device{}());
  auto between = [&](long long low, long long high) { return std::uniform_int_distribution<long long>(low, high)(random); };

  std::cout << "Random trader: " << turns << " turns, at most " << max_spend << " coins a trade"
            << (live ? "" : " (dry run: set DPRA_LIVE=1 to trade)") << std::endl;

  dpra::BotOptions options;
  options.every = std::chrono::milliseconds(static_cast<long long>(env_number("DPRA_EVERY_MS", 60'000)));
  options.turns = turns;
  options.stop = &stop;

  dpra::run_bot(market, [&](dpra::DpraMarket& m, int turn) {
    const auto snapshot = m.market();
    const auto portfolio = m.portfolio();
    if (!snapshot.open) {
      std::cout << "Turn " << turn << ": the market is closed." << std::endl;
      return;
    }

    if (!portfolio.holdings.empty() && between(0, 1) == 0) {
      const auto& holding = portfolio.holdings[between(0, static_cast<long long>(portfolio.holdings.size()) - 1)];
      const long long shares = between(1, holding.shares);
      for (const auto& c : snapshot.companies) {
        if (c.symbol == holding.symbol) {
          std::cout << "Turn " << turn << ": sell " << shares << " " << c.symbol << ", expecting " << dpra::sell_quote(c, shares)->coins << " coins" << std::endl;
        }
      }
      if (live) std::cout << "  -> got " << m.sell(holding.symbol, shares).coins << " coins" << std::endl;
      return;
    }

    const auto& company = snapshot.companies[between(0, static_cast<long long>(snapshot.companies.size()) - 1)];
    const long long most = dpra::affordable_shares(company, std::min<double>(max_spend, static_cast<double>(portfolio.coins)));
    if (most < 1) {
      std::cout << "Turn " << turn << ": cannot afford " << company.symbol << " at " << company.price << std::endl;
      return;
    }
    const long long shares = between(1, most);
    std::cout << "Turn " << turn << ": buy " << shares << " " << company.symbol << ", expecting to pay " << dpra::buy_quote(company, shares)->coins
              << " coins" << std::endl;
    if (live) std::cout << "  -> paid " << m.buy(company.symbol, shares).coins << " coins" << std::endl;
  }, options);

  const auto final_state = market.portfolio();
  std::cout << "Done. " << final_state.coins << " coins, worth " << final_state.worth << "." << std::endl;
  return 0;
} catch (const std::exception& error) {
  std::cerr << error.what() << "\n";
  return 1;
}
