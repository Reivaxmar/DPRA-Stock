from dpra_stock_sdk import DpraStockClient


client = DpraStockClient.from_environment()
for company in client.get_market_overview():
    print(f"{company['symbol']}: {company['price']}")
