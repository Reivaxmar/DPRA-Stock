# dpra-market

Write bots that trade on the DPRA stock market, in TypeScript or JavaScript.
A typed client for the site's `/api/v1`, with quotes and a bot loop. No
dependencies: Node 18+, Deno or Bun.

```sh
npm install dpra-market
```

```ts
import { DpraMarket, affordableShares, runBot } from "dpra-market";

const market = DpraMarket.fromEnv(); // DPRA_API_KEY and DPRA_URL

await runBot({
  client: market,
  async tick(m) {
    const { companies } = await m.market();
    const { coins } = await m.portfolio();
    const tlsc = companies.find((c) => c.symbol === "TLSC")!;
    if (tlsc.day_ago && tlsc.price < tlsc.day_ago * 0.95) {
      await m.buy("TLSC", affordableShares(tlsc, coins / 10));
    }
  },
});
```

Get a key on the site's **Games → Stock market → Write a bot** page
(`/games/market/bots`), and keep it in `DPRA_API_KEY`, never in your code.

- [Tutorial](https://github.com/Reivaxmar/DPRA-Stock/blob/main/docs/tutorial.md)
- [Reference: every method and type](https://github.com/Reivaxmar/DPRA-Stock/blob/main/docs/typescript.md)
- [Errors and retries](https://github.com/Reivaxmar/DPRA-Stock/blob/main/docs/errors.md)
- [HTTP API](https://github.com/Reivaxmar/DPRA-Stock/blob/main/docs/http-api.md)
- [Examples](https://github.com/Reivaxmar/DPRA-Stock/tree/main/typescript/examples)

The limits: 60 requests a minute per key, 5 keys per citizen, and at most
`max_buy` shares per purchase. Orders are never sent twice.

## Developing

```sh
npm install
npm test            # unit tests
npm run build       # dist/
npm run typecheck   # the SDK, its tests and the examples (after a build)
npm run test:live   # against a real site: needs DPRA_URL and a read-only DPRA_TEST_KEY
```

MIT licensed.
