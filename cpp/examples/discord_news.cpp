// Posts market news to a Discord channel as it breaks, through a webhook.
// In Discord: channel settings -> Integrations -> Webhooks -> New Webhook,
// and copy its URL. A read-only DPRA key is enough.
//
//   DPRA_API_KEY=dpra_... DPRA_URL=https://dpra.example.com \
//   DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/... ./build/discord_news
//
// It sends the webhook requests with the SDK's own transport (libcurl), so it
// needs nothing else.

#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <map>
#include <thread>

#include "dpra_market/dpra_market.hpp"

static dpra::StopSignal stop;

static void post(const std::string& webhook, const dpra::Json& payload) {
  dpra::HttpRequest request;
  request.method = "POST";
  request.url = webhook;
  request.headers["content-type"] = "application/json";
  request.body = payload.dump();
  for (int attempt = 0; attempt < 3; ++attempt) {
    const auto response = dpra::curl_transport(request);
    if (response.status >= 200 && response.status < 300) return;
    if (response.status != 429) throw std::runtime_error("Discord answered " + std::to_string(response.status) + ": " + response.body);
    double wait = 2;
    try {
      wait = dpra::Json::parse(response.body)["retry_after"].as_number();
    } catch (const std::exception&) {
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(static_cast<long long>(wait * 1000)));
  }
}

static dpra::Json embed(const dpra::NewsItem& item, const std::map<std::string, dpra::Company>& companies) {
  const dpra::Company* company = nullptr;
  if (item.symbol) {
    const auto found = companies.find(*item.symbol);
    if (found != companies.end()) company = &found->second;
  }
  char shock[16];
  std::snprintf(shock, sizeof shock, "%+.1f%%", item.shock);
  const std::string arrow = item.shock > 0 ? "\xF0\x9F\x93\x88" : item.shock < 0 ? "\xF0\x9F\x93\x89" : "\xF0\x9F\x93\xB0";
  const std::string who = company ? company->name + " (" + company->symbol + ")" : "The whole market";

  dpra::Json out;
  out.set("title", arrow + " " + who + " " + shock);
  out.set("description", item.headline.value_or(item.kind));
  out.set("color", item.shock > 0 ? 0x2E8B57 : item.shock < 0 ? 0xC0392B : 0x7F8C8D);
  dpra::Json::Array fields;
  if (company) {
    dpra::Json field;
    field.set("name", "Price now");
    char price[32];
    std::snprintf(price, sizeof price, "%.2f", company->price);
    field.set("value", std::string(price));
    field.set("inline", true);
    fields.push_back(field);
  }
  out.set("fields", fields);
  out.set("timestamp", item.at);
  dpra::Json footer;
  footer.set("text", "DPRA market - " + item.kind);
  out.set("footer", footer);
  return out;
}

int main() try {
  std::signal(SIGINT, [](int) { stop.request_stop(); });
  const char* webhook_env = std::getenv("DISCORD_WEBHOOK_URL");
  if (webhook_env == nullptr || *webhook_env == '\0') {
    std::cerr << "Set DISCORD_WEBHOOK_URL to a Discord webhook's URL.\n";
    return 2;
  }
  const std::string webhook = webhook_env;
  const char* every_env = std::getenv("DPRA_EVERY_MS");

  auto market = dpra::DpraMarket::from_env();
  // Start from the newest item, so a restart does not repost old news.
  const auto latest = market.news({std::nullopt, 1, std::nullopt});
  long long last_id = latest.empty() ? 0 : latest[0].id;
  std::cout << "Watching news after #" << last_id << ". Ctrl+C to stop." << std::endl;

  dpra::BotOptions options;
  options.every = std::chrono::milliseconds(every_env != nullptr ? std::atoll(every_env) : 60'000);
  options.stop = &stop;
  dpra::run_bot(market, [&](dpra::DpraMarket& m, int) {
    const auto fresh = m.news_since(last_id);
    if (fresh.empty()) return;
    std::map<std::string, dpra::Company> companies;
    for (auto& c : m.companies()) companies.emplace(c.symbol, c);
    // Discord takes up to 10 embeds per message.
    for (std::size_t start = 0; start < fresh.size(); start += 10) {
      dpra::Json::Array embeds;
      for (std::size_t i = start; i < std::min(fresh.size(), start + 10); ++i) embeds.push_back(embed(fresh[i], companies));
      dpra::Json payload;
      payload.set("username", "DPRA Market");
      payload.set("embeds", embeds);
      post(webhook, payload);
      last_id = fresh[std::min(fresh.size(), start + 10) - 1].id;
    }
    std::cout << "Posted " << fresh.size() << " item(s); last #" << last_id << "." << std::endl;
  }, options);
  return 0;
} catch (const std::exception& error) {
  std::cerr << error.what() << "\n";
  return 1;
}
