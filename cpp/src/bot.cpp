#include "dpra_market/bot.hpp"

#include <algorithm>
#include <iostream>
#include <thread>

#include "dpra_market/errors.hpp"

namespace dpra {

bool StopSignal::wait_for(std::chrono::milliseconds duration) const {
  // Sleeps in short slices, so a stop from a signal handler (which cannot
  // notify a condition variable) is noticed within 50 ms.
  const auto until = std::chrono::steady_clock::now() + duration;
  while (!stop_requested()) {
    const auto left = until - std::chrono::steady_clock::now();
    if (left <= std::chrono::steady_clock::duration::zero()) return false;
    std::this_thread::sleep_for(std::min<std::chrono::steady_clock::duration>(left, std::chrono::milliseconds(50)));
  }
  return true;
}

void run_bot(const std::function<void(int turn)>& tick, const BotOptions& options) {
  if (!tick) throw std::invalid_argument("run_bot needs a tick function");
  if (options.every.count() < 0) throw std::invalid_argument("every must be 0 or more");
  const auto stopped = [&] { return options.stop != nullptr && options.stop->stop_requested(); };

  for (int turn = 1;; ++turn) {
    if (stopped()) return;
    if (options.turns && turn > *options.turns) return;

    const auto started = std::chrono::steady_clock::now();
    try {
      tick(turn);
    } catch (const std::exception& error) {
      ErrorDecision decision = ErrorDecision::Continue;
      if (options.on_error) decision = options.on_error(error, turn);
      else std::cerr << "[dpra-market] turn " << turn << " failed: " << error.what() << std::endl;
      const auto* api = dynamic_cast<const ApiError*>(&error);
      if (decision == ErrorDecision::Stop || (api != nullptr && api->code == "unauthorized")) return;
    } catch (...) {
      std::cerr << "[dpra-market] turn " << turn << " failed with an unknown error" << std::endl;
    }

    if (stopped()) return;
    if (options.turns && turn >= *options.turns) return;
    // Round the wait up, never down, so a turn never starts before `every` has passed.
    const auto next = started + options.every;
    const auto wait = std::chrono::ceil<std::chrono::milliseconds>(next - std::chrono::steady_clock::now());
    if (wait.count() > 0) {
      if (options.stop != nullptr) {
        if (options.stop->wait_for(wait)) return;
      } else {
        std::this_thread::sleep_until(next);
      }
    }
  }
}

}  // namespace dpra
