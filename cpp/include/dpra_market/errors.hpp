#pragma once

#include <optional>
#include <stdexcept>
#include <string>

namespace dpra {

/**
 * Every failed request throws this.
 *
 * Programs should look at `code`; `what()` is for people and never contains
 * the API key.
 */
class ApiError : public std::runtime_error {
 public:
  ApiError(std::string code, int status, const std::string& message, std::optional<double> retry_after = std::nullopt)
      : std::runtime_error(message), code(std::move(code)), status(status), retry_after(retry_after) {}

  /// The API's `error` (such as "insufficient_coins"), "failed" for an answer
  /// that was not JSON, or "network" if no answer came back at all.
  std::string code;
  /// The HTTP status, or 0 for "network".
  int status;
  /// Seconds to wait, from the Retry-After header. Set for "rate_limited".
  std::optional<double> retry_after;
};

/** Thrown by a transport when no answer came back (no connection, a timeout...). */
class TransportError : public std::runtime_error {
 public:
  using std::runtime_error::runtime_error;
};

}  // namespace dpra
