/**
 * What a trade costs, worked out without a request, with the same formulas as
 * the market (the site's src/lib/market/quote.ts).
 *
 * Each company has a fixed liquidity L. Buying n shares at price p costs
 * ceil(p × L × (e^(n/L) − 1) × 1.01) and leaves the price at p × e^(n/L).
 * Selling them brings in floor(p × L × (1 − e^(−n/L)) × 0.99) and leaves it at
 * max(0.01, p × e^(−n/L)).
 *
 * The server has the last word: the price may move between a quote and an
 * order, so treat a quote as an estimate.
 */

/** The Ministry of Plenty's share of every trade: 1%. */
export const LEVY = 0.01;

/** What a trade would cost or bring in. */
export type Quote = {
  shares: number;
  /** Coins paid for a purchase, or received for a sale, levy included. */
  coins: number;
  /** The price once the trade is done. */
  after: number;
};

/** Anything with a price and a liquidity, such as a `Company`. */
export type Priced = { price: number; liquidity: number };

/** The most shares one purchase may take: `floor(liquidity)`. Same as a company's `max_buy`. */
export function maxBuy(company: Priced): number {
  return Math.floor(company.liquidity);
}

/**
 * What buying `shares` shares would cost, or null if `shares` is not a whole
 * number of at least 1, or is more than the company's liquidity.
 */
export function buyQuote(company: Priced, shares: number): Quote | null {
  if (!Number.isInteger(shares) || shares < 1) return null;
  const { price, liquidity: l } = company;
  if (shares > l) return null;
  return {
    shares,
    coins: Math.ceil(price * l * Math.expm1(shares / l) * (1 + LEVY)),
    after: price * Math.exp(shares / l),
  };
}

/**
 * What selling `shares` shares would bring in, or null if `shares` is not a
 * whole number of at least 1. Sales have no size limit.
 */
export function sellQuote(company: Priced, shares: number): Quote | null {
  if (!Number.isInteger(shares) || shares < 1) return null;
  const { price, liquidity: l } = company;
  return {
    shares,
    coins: Math.floor(price * l * -Math.expm1(-shares / l) * (1 - LEVY)),
    after: Math.max(0.01, price * Math.exp(-shares / l)),
  };
}

/**
 * The most shares `coins` coins can buy in one purchase: the largest n with
 * `buyQuote(company, n).coins <= coins`, and at most `floor(liquidity)`.
 * 0 when `coins` is 0 or less.
 */
export function affordableShares(company: Priced, coins: number): number {
  if (!(coins > 0)) return 0;
  const { price, liquidity: l } = company;
  let shares = Math.min(maxBuy(company), Math.floor(l * Math.log1p(coins / (price * l * (1 + LEVY)))));
  while (shares > 0 && (buyQuote(company, shares)?.coins ?? Infinity) > coins) shares -= 1;
  return Math.max(0, shares);
}
