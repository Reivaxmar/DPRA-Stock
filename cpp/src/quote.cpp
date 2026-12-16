#include "dpra_market/quote.hpp"

#include <algorithm>
#include <cmath>

namespace dpra {
namespace {

bool whole(double shares) { return std::isfinite(shares) && shares >= 1 && shares == std::floor(shares); }

}  // namespace

long long max_buy(const Priced& company) { return static_cast<long long>(std::floor(company.liquidity)); }

std::optional<Quote> buy_quote(const Priced& company, double shares) {
  if (!whole(shares)) return std::nullopt;
  const double p = company.price;
  const double l = company.liquidity;
  if (shares > l) return std::nullopt;
  return Quote{static_cast<long long>(shares), static_cast<long long>(std::ceil(p * l * std::expm1(shares / l) * (1 + LEVY))),
               p * std::exp(shares / l)};
}

std::optional<Quote> sell_quote(const Priced& company, double shares) {
  if (!whole(shares)) return std::nullopt;
  const double p = company.price;
  const double l = company.liquidity;
  return Quote{static_cast<long long>(shares), static_cast<long long>(std::floor(p * l * -std::expm1(-shares / l) * (1 - LEVY))),
               std::max(0.01, p * std::exp(-shares / l))};
}

long long affordable_shares(const Priced& company, double coins) {
  if (!(coins > 0)) return 0;
  const double p = company.price;
  const double l = company.liquidity;
  long long n = std::min(max_buy(company), static_cast<long long>(std::floor(l * std::log1p(coins / (p * l * (1 + LEVY))))));
  while (n > 0) {
    auto quote = buy_quote(company, static_cast<double>(n));
    if (quote && static_cast<double>(quote->coins) <= coins) break;
    --n;
  }
  return std::max(0LL, n);
}

}  // namespace dpra
