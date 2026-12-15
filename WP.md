# Work proposal: improve `dpra-webpage` for the SDKs

The SDKs in this repository are direct clients for the current Supabase API.
They cannot add server capabilities, run user code inside the webpage, or
simulate trades. The following work in `dpra-webpage` would make them safer,
more predictable, and easier to integrate. These are proposals, not features
that are already available.

## 1. Publish a stable API contract

- Document the tables, RPC names, arguments, result shapes, authentication
  requirements, and error responses consumed by the JavaScript, Python, and
  C++ clients.
- Generate and publish an OpenAPI/schema artifact for the REST endpoints and
  a versioned description of the Supabase RPCs.
- Version breaking contract changes and provide a compatibility policy so
  applications can select a matching SDK/API version.
- Add contract tests against the deployed schema or migration fixtures. Run
  the same request/response cases against all three SDKs.
- Document limits, numeric precision, symbol rules, and the authorization
  required for account reads, trading, and market advancement.

## 2. Add safe simulation and order capabilities

- Provide a server-side simulation or paper-trading mode with deterministic
  fixtures. It must not debit live balances or create live trades.
- Define an order model and lifecycle, including supported order types,
  validation, partial fills, cancellation, and terminal states. The present
  API only exposes immediate `buy` and `sell` RPCs.
- Add an idempotency key or equivalent server guarantee for order submission.
  The current SDKs intentionally do not retry trades because an ambiguous
  network failure could otherwise create duplicate trades.
- Return consistent, typed errors for rejected, unauthorized, rate-limited,
  and unavailable operations.

## 3. Add bot runtime support to the webpage

- Let users create a bot, select JavaScript, Python, or C++, and start from a
  maintained example that matches the installed SDK/API contract.
- Provide language-specific build/start validation, dependency and SDK-version
  selection, readable compiler/runtime errors, and links to the SDK docs.
- Execute bots in isolated environments with CPU, memory, time, filesystem,
  and network limits. Do not execute user code in the web request process.
- Store credentials in a server-managed secret store, inject them at runtime,
  and keep secrets out of bot source, logs, build output, and browser storage.
- Make live trading an explicit opt-in separate from simulation; show a clear
  running/live state, configurable limits, and an immediate stop control.
- Provide start, stop, restart, and status controls, plus searchable logs,
  build output, recent orders, and relevant account/performance information.

## 4. Support timely updates and operational limits

- Publish market and order updates through a documented polling, webhook, or
  streaming interface so bots do not need to poll aggressively.
- Define API rate limits, pagination, timeouts, maintenance behavior, and
  retry rules; expose rate-limit metadata where practical.
- Document how bots receive shutdown signals and what happens to in-flight
  work when a runtime stops or loses connectivity.

## Suggested delivery order

1. Publish the versioned schema and contract tests, then align SDK versions
   with that contract.
2. Add deterministic paper trading and idempotent order operations.
3. Implement the isolated bot runtime, credential handling, and run controls.
4. Add streaming updates, operational visibility, and rate-limit guidance.

The current SDKs cover the existing market/account/trade API only. Until the
webpage adds the capabilities above, they cannot provide paper trading, open
order management, bot hosting, or server-pushed market updates.
