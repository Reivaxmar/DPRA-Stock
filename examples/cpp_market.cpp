#include "dpra_stock/client.hpp"

#include <cstdlib>
#include <iostream>

int main() {
  try {
    auto client = dpra_stock::DpraStockClient::fromEnvironment();
    const auto market = client.getMarketOverview();
    for (const auto& company : market) {
      std::cout << company.at("symbol").get<std::string>() << ": "
                << company.at("price") << '\n';
    }

  } catch (const std::exception& error) {
    std::cerr << "DPRA request failed: " << error.what() << '\n';
    return 1;
  }
}
