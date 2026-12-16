// Prints a one-off report: who you are, the day's movers, your portfolio, the
// latest news and the leaderboard. Places no orders; a read-only key is enough.
//
//   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com ./build/market_report

#include <algorithm>
#include <cstdio>
#include <iostream>

#include "dpra_market/dpra_market.hpp"

static std::string pct(const std::optional<double>& from, double to) {
  if (!from || *from == 0) return "      -";
  char text[16];
  std::snprintf(text, sizeof text, "%+6.1f%%", (to / *from - 1) * 100);
  return text;
}

int main() try {
  auto market = dpra::DpraMarket::from_env();
  const auto me = market.me();
  auto snapshot = market.market();
  const auto portfolio = market.portfolio();
  const auto news = market.news({std::nullopt, 5, std::nullopt});
  const auto leaders = market.leaderboard(5);

  std::cout << me.username << " - " << me.coins << " coins - key \"" << me.key.name << "\" ("
            << (me.key.can_trade ? "can trade" : "read-only") << ")\n";
  std::cout << "Market " << (snapshot.open ? "open" : "CLOSED") << " at " << snapshot.at << "\n\n";

  auto& companies = snapshot.companies;
  std::sort(companies.begin(), companies.end(), [](const dpra::Company& a, const dpra::Company& b) {
    return (a.day_ago ? a.price / *a.day_ago : 1) > (b.day_ago ? b.price / *b.day_ago : 1);
  });
  std::printf("Symbol    Price     Day    Week  Name\n");
  for (const auto& c : companies) {
    std::printf("%-6s %8.2f %s %s  %s\n", c.symbol.c_str(), c.price, pct(c.day_ago, c.price).c_str(), pct(c.week_ago, c.price).c_str(), c.name.c_str());
  }

  std::printf("\nPortfolio: %lld coins + holdings = %lld\n", portfolio.coins, portfolio.worth);
  for (const auto& h : portfolio.holdings) {
    std::printf("  %-6s %5lld shares, cost %.0f, value %lld\n", h.symbol.c_str(), h.shares, h.cost, h.value);
  }

  std::printf("\nNews:\n");
  for (const auto& n : news) {
    std::printf("  %.16s %-5s %+5.1f%%  %s\n", n.at.c_str(), n.symbol.value_or("ALL").c_str(), n.shock, n.headline.value_or(n.kind).c_str());
  }

  std::printf("\nLeaderboard:\n");
  for (const auto& l : leaders) std::printf("  %d. %-16s %lld profit over %lld trades\n", l.rank, l.username.c_str(), l.profit, l.trades);
  return 0;
} catch (const dpra::ApiError& error) {
  std::cerr << "API error " << error.code << " (" << error.status << "): " << error.what() << "\n";
  return 1;
} catch (const std::exception& error) {
  std::cerr << error.what() << "\n";
  return 1;
}
