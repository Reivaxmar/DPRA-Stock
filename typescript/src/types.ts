/**
 * The answers of the DPRA market API, /api/v1.
 *
 * The site may add fields to any answer at any time. These types list the
 * fields this version of the SDK knows; any others are passed through as they
 * came.
 */

/** The language of company names and headlines. Anything else counts as English. */
export type Language = "en" | "es" | "ca";

/** A company's sector. */
export type Sector = "tech" | "consumer" | "food" | "transport" | "defence" | "media" | "finance" | "energy";

/** A trade's direction. */
export type Side = "buy" | "sell";

/** `GET /me`: the key's citizen, and what the key may do. */
export type Me = {
  username: string;
  /** The citizen's coins now. */
  coins: number;
  key: {
    name: string;
    /** The key's first 11 characters, such as `dpra_3f9c1a`. */
    prefix: string;
    /** Whether the key may place orders. */
    can_trade: boolean;
  };
};

/** A listed company, from `GET /market` or `GET /market/{symbol}`. */
export type Company = {
  /** 3 to 5 capital letters or digits, such as `TLSC`. */
  symbol: string;
  /** The company's name, in the client's language. */
  name: string;
  sector: Sector;
  /** The price now, with up to 4 decimals. */
  price: number;
  /** How many shares move the price by a factor of e. */
  liquidity: number;
  /** The most shares one purchase may take: `floor(liquidity)`. */
  max_buy: number;
  /** The price 24 hours ago, or the first known price for a younger company. */
  day_ago: number | null;
  /** The price 7 days ago, or the first known price for a younger company. */
  week_ago: number | null;
};

/** `GET /market`: every company, and whether trading is open. */
export type Market = {
  /** False when admins have closed trading. Prices still move and reads still work. */
  open: boolean;
  /** The server's time, ISO 8601. */
  at: string;
  /** Every company, in the site's order. */
  companies: Company[];
};

/** One point of a company's price history. */
export type PricePoint = {
  /** ISO 8601, UTC. */
  at: string;
  price: number;
};

/** `GET /market/{symbol}/history`. */
export type History = {
  symbol: string;
  /** The span asked for, after clamping to 1–8784. */
  hours: number;
  /** At most about 480 points, oldest first. */
  prices: PricePoint[];
};

/** A piece of market news, from `GET /news`. */
export type NewsItem = {
  /** Grows with every item: remember the highest you have seen to find new ones. */
  id: number;
  /** The kind of event, such as `ceo_affair`. The same kinds happen again and again. */
  kind: string;
  /** The company it is about, or null for news about the whole market. */
  symbol: string | null;
  /** The headline in the client's language, or null if this kind has no text yet. */
  headline: string | null;
  /** The immediate move of the price, in percent: -4.2 is 4.2% down. */
  shock: number;
  /** ISO 8601, UTC. */
  at: string;
};

/** Shares of one company held by the citizen. */
export type Holding = {
  symbol: string;
  shares: number;
  /** Coins paid for the shares still held, levy included. Shrinks in proportion after a partial sale. */
  cost: number;
  /** The company's price now. */
  price: number;
  /** What selling all of them at once would bring in now, levy and price impact included. */
  value: number;
};

/** `GET /portfolio`. */
export type Portfolio = {
  coins: number;
  /** Sorted by symbol. */
  holdings: Holding[];
  /** `coins` plus every holding's `value`. */
  worth: number;
};

/** One of the citizen's trades, from `GET /trades`. */
export type Trade = {
  id: number;
  symbol: string;
  side: Side;
  /** Negative for a sale. */
  shares: number;
  /** Positive when paid, negative when received, levy included. */
  coins: number;
  /** The price after the trade. */
  price: number;
  /** ISO 8601, UTC. */
  at: string;
};

/** The answer to `POST /orders`. */
export type OrderResult = {
  symbol: string;
  side: Side;
  shares: number;
  /** Coins paid for a purchase or received for a sale. Always positive. */
  coins: number;
  /** The price after the trade. */
  price: number;
  /** The citizen's coins afterwards, or null if they could not be read. */
  balance: number | null;
};

/** A row of `GET /leaderboard`. */
export type Leader = {
  rank: number;
  username: string;
  /** Coins from sales, minus coins spent on purchases, plus `holdings`. */
  profit: number;
  /** What selling the shares still held would bring in now. */
  holdings: number;
  trades: number;
};
