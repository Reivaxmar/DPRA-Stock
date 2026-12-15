# Trading bot features

## Goal

Make it straightforward to create, test, and run a DPRA stock-market trading
bot from the `dpra-webpage`, using JavaScript, Python, or C++. The SDK and
webpage should share a documented, versioned contract so a bot behaves
consistently regardless of language.

This document describes features to implement; it does not claim that they
already exist.

## Features for this SDK repository

- **Three language SDKs:** Provide JavaScript, Python, and C++ packages with
  equivalent capabilities, installation instructions, supported runtime
  versions, and small working bot examples.
- **A common bot interface:** Define how a bot is initialized, receives market
  updates, submits orders, and handles order and account updates. Keep the
  concepts and behavior consistent across languages.
- **Market and account access:** Provide typed, documented access to available
  instruments, quotes and market history, cash and holdings, and current open
  orders.
- **Order lifecycle:** Support placing, inspecting, cancelling, and receiving
  status updates for orders. Document supported order types, validation,
  precision, and partial fills.
- **Connection and error behavior:** Document authentication configuration,
  connection handling, timeouts, retry rules, rate limits, and actionable
  errors. Do not retry order submissions in a way that could create duplicate
  orders.
- **Testing support:** Provide a mock or sandbox client that lets bot authors
  test strategies without placing live orders, plus deterministic examples
  suitable for automated tests.
- **Documentation and examples:** Include a quick start for each language,
  API reference, configuration reference, and end-to-end example that can be
  copied into the webpage's bot editor.
- **Compatibility:** Version the SDKs and the shared API/schema contract, and
  document how compatible versions are selected by the webpage.

## Features for `dpra-webpage`

- **Bot creation flow:** Let users create a bot, choose JavaScript, Python, or
  C++, start from a language-specific template, and edit code in the browser.
  Provide links to the matching SDK quick start and API reference.
- **Language-aware setup:** Explain and validate the selected runtime, SDK
  version, required files, dependencies, and configuration before a bot is
  run. Show clear build or startup errors, especially for C++ compilation.
- **Configuration and credentials:** Offer a place to set bot parameters and
  store credentials securely outside the source code. Clearly distinguish
  secrets from ordinary settings.
- **Safe development environment:** Execute and build user bots in an isolated
  environment with bounded resources, restricted permissions, and controlled
  network access.
- **Test before live use:** Provide a paper-trading or simulation mode,
  representative market data, and a way to inspect orders and results without
  affecting a live account.
- **Run controls and observability:** Let users start, stop, and restart bots;
  show status, logs, build output, errors, submitted orders, and relevant
  account or performance information.
- **Live-trading safeguards:** Require an explicit live-mode choice and provide
  configurable limits, a visible running state, and an immediate stop or
  disable control.
- **SDK contract integration:** Keep the webpage's available languages,
  examples, API behavior, and supported SDK versions aligned with this
  repository.

## Shared end-to-end workflow

1. A user creates a bot in the webpage and selects a language and template.
2. The webpage supplies the matching SDK version and guides the user through
   code and configuration setup.
3. The user validates the bot, runs it in simulation, and reviews its logs and
   simulated orders.
4. The user explicitly enables live trading, starts the bot, monitors its
   activity, and can stop it at any time.

## Completion criteria

- A new user can follow the webpage flow to create a working example bot in
  each of JavaScript, Python, and C++ without needing undocumented setup.
- The same documented bot capabilities and market/order contract are
  available in all three SDKs.
- A bot can be validated and tested without live trading, and users can see
  why a bot failed to build, start, or execute an operation.
- Live trading is opt-in, credentials are not embedded in bot source, and
  users can promptly stop a running bot.
