#pragma once
// What a trade costs, worked out without a request, with the market's formulas.
//
// Each company has a fixed liquidity L. Buying n shares at price p costs
// ceil(p * L * (e^(n/L) - 1) * 1.01) and leaves the price at p * e^(n/L).
// Selling them brings in floor(p * L * (1 - e^(-n/L)) * 0.99) and leaves it at
// max(0.01, p * e^(-n/L)). The server has the last word: treat a quote as an
// estimate.

#include <optional>

namespace dpra {

/** The Ministry of Plenty's share of every trade: 1%. */
inline constexpr double LEVY = 0.01;

/** What a trade would cost or bring in. */
struct Quote {
  long long shares = 0;
  long long coins = 0;  ///< Paid for a purchase, or received for a sale, levy included.
  double after = 0;     ///< The price once the trade is done.
};

/** Anything with a price and a liquidity. */
struct Priced {
  double price = 0;
  double liquidity = 0;
};

/** The most shares one purchase may take: floor(liquidity). */
long long max_buy(const Priced& company);

/**
 * What buying `shares` shares would cost, or nothing if `shares` is not a
 * whole number of at least 1, or is more than the liquidity.
 */
std::optional<Quote> buy_quote(const Priced& company, double shares);

/** What selling `shares` shares would bring in, or nothing if `shares` is not a whole number of at least 1. */
std::optional<Quote> sell_quote(const Priced& company, double shares);

/** The largest n with buy_quote(company, n)->coins <= coins, at most floor(liquidity). 0 for coins <= 0. */
long long affordable_shares(const Priced& company, double coins);

// The same for any type with `price` and `liquidity` members, such as Company.
template <class T, class = decltype(T::price, T::liquidity)>
long long max_buy(const T& company) {
  return max_buy(Priced{company.price, company.liquidity});
}
template <class T, class = decltype(T::price, T::liquidity)>
std::optional<Quote> buy_quote(const T& company, double shares) {
  return buy_quote(Priced{company.price, company.liquidity}, shares);
}
template <class T, class = decltype(T::price, T::liquidity)>
std::optional<Quote> sell_quote(const T& company, double shares) {
  return sell_quote(Priced{company.price, company.liquidity}, shares);
}
template <class T, class = decltype(T::price, T::liquidity)>
long long affordable_shares(const T& company, double coins) {
  return affordable_shares(Priced{company.price, company.liquidity}, coins);
}

}  // namespace dpra
