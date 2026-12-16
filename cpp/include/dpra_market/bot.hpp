#pragma once

#include <atomic>
#include <chrono>
#include <exception>
#include <functional>
#include <optional>
#include <type_traits>

namespace dpra {

/**
 * Ends a bot loop from another thread or from a signal handler:
 * request_stop() only sets an atomic flag, so it is safe in std::signal.
 */
class StopSignal {
 public:
  void request_stop() noexcept { stopped_.store(true); }
  bool stop_requested() const noexcept { return stopped_.load(); }
  /** Sleeps for `duration`, or less if a stop is requested. Returns whether one was. */
  bool wait_for(std::chrono::milliseconds duration) const;

 private:
  std::atomic<bool> stopped_{false};
};

enum class ErrorDecision { Continue, Stop };

struct BotOptions {
  /// Time between the starts of two turns.
  std::chrono::milliseconds every{60'000};
  /// Stop after this many turns. Never, by default.
  std::optional<int> turns;
  /// Stop when requested, even mid-wait. A turn already running is allowed to finish.
  StopSignal* stop = nullptr;
  /// Called when a turn throws. Without it, errors are printed to std::cerr.
  /// The loop always ends on "unauthorized", because a deleted key never works again.
  std::function<ErrorDecision(const std::exception& error, int turn)> on_error;
};

/**
 * Calls `tick(turn)` every `options.every` until stopped, one turn at a time.
 * The first turn runs at once; each next one starts `every` after the previous
 * one started, or at once if that one took longer. `turn` counts from 1.
 * Returns when the loop ends.
 */
void run_bot(const std::function<void(int turn)>& tick, const BotOptions& options = {});

/** The same, handing `client` to every turn. */
template <class Client, class Tick, class = std::enable_if_t<std::is_invocable_v<Tick&, Client&, int>>>
void run_bot(Client& client, Tick&& tick, const BotOptions& options = {}) {
  run_bot(std::function<void(int)>([&](int turn) { tick(client, turn); }), options);
}

}  // namespace dpra
