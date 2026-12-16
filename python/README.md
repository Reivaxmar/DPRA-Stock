# dpra-market for Python

Write bots that trade on the DPRA stock market. A client for the site's
`/api/v1`, with quotes and a bot loop. Python 3.9+, standard library only.

```sh
pip install "git+https://github.com/Reivaxmar/DPRA-Stock#subdirectory=python"
```

```python
from dpra_market import DpraMarket, affordable_shares, run_bot

def tick(market, turn):
    tlsc = market.company("TLSC")
    coins = market.portfolio()["coins"]
    if tlsc["day_ago"] and tlsc["price"] < tlsc["day_ago"] * 0.95:
        market.buy("TLSC", affordable_shares(tlsc, coins / 10))

run_bot(DpraMarket.from_env(), tick, every=60)  # DPRA_API_KEY and DPRA_URL
```

Get a key on the site's **Games → Stock market → Write a bot** page
(`/games/market/bots`), and keep it in `DPRA_API_KEY`, never in your code.

- [Tutorial](https://github.com/Reivaxmar/DPRA-Stock/blob/main/docs/tutorial.md)
- [Reference: every method and type](https://github.com/Reivaxmar/DPRA-Stock/blob/main/docs/python.md)
- [Errors and retries](https://github.com/Reivaxmar/DPRA-Stock/blob/main/docs/errors.md)
- [Examples](https://github.com/Reivaxmar/DPRA-Stock/tree/main/python/examples)

Tests: `python -m unittest discover -s tests` (live tests need `DPRA_URL` and
a read-only `DPRA_TEST_KEY`).

MIT licensed.
