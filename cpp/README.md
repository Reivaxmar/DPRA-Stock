# dpra_market for C++

Write bots that trade on the DPRA stock market. A C++17 client for the
site's `/api/v1`, with quotes and a bot loop. It needs only libcurl.

```sh
cmake -S . -B build && cmake --build build
ctest --test-dir build      # unit tests
./build/market_report       # an example: needs DPRA_API_KEY and DPRA_URL
```

```cpp
#include "dpra_market/dpra_market.hpp"

int main() {
  auto market = dpra::DpraMarket::from_env();
  dpra::run_bot(market, [](dpra::DpraMarket& m, int) {
    auto tlsc = m.company("TLSC");
    auto coins = m.portfolio().coins;
    if (tlsc.day_ago && tlsc.price < *tlsc.day_ago * 0.95) {
      m.buy("TLSC", dpra::affordable_shares(tlsc, coins / 10.0));
    }
  });
}
```

Use it from your project with `add_subdirectory(path/to/cpp)` and
`target_link_libraries(my_bot PRIVATE dpra_market::dpra_market)`.

- [Tutorial](../docs/tutorial.md)
- [Reference: every class and function](../docs/cpp.md)
- [Errors and retries](../docs/errors.md)
- [Examples](examples/)
