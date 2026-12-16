# Testing

Each SDK has **unit tests** that use a fake HTTP layer and need no server or
key, and **live contract tests** that call a real site with a read-only key.
All three check their quotes against the same table of values computed by the
site, in [`testdata/quotes.json`](../testdata/quotes.json).

## Unit tests

```sh
# TypeScript (vitest)
cd typescript && npm install && npm test

# Python (unittest, nothing to install)
cd python && python -m unittest discover -s tests

# C++ (a small built-in runner, through ctest)
cmake -S cpp -B build && cmake --build build && ctest --test-dir build --output-on-failure
```

They cover what the brief asks for (DESC.md section 5.1):

- **the key**: malformed keys and an empty base URL are refused, and the key
  never shows in an error message;
- **requests**: each method's HTTP method, path and query, the `Bearer`
  header, symbols URL-encoded, and missing parameters left out;
- **answers**: each method returns the JSON, or the list inside it, and
  extra fields pass through;
- **errors**: error bodies, bodies that are not JSON, `Retry-After`;
- **retries**: `429` waits, a `GET` that gets a 500 is tried `retries + 1`
  times, **a `POST` that gets a 500 or a network error is tried exactly
  once**, and `503` and other 4xx are not retried;
- **quotes**: every row of the site's table, plus the edge cases;
- **the bot loop**: timing, no overlaps, surviving failures, stopping on
  `unauthorized`, after `turns`, and when stopped.

## Live contract tests

They catch any drift between an SDK and the real API. They run **only when
`DPRA_URL` and `DPRA_TEST_KEY` are set**, and are skipped otherwise.

Use a **read-only** key for a citizen made for testing: the tests check that
`buy` is refused with `forbidden`, so they can never spend coins. A run makes
about 15 requests, well under the rate limit.

```sh
export DPRA_URL=https://dpra.example.com
export DPRA_TEST_KEY=dpra_...      # read-only!

cd typescript && npm run test:live
cd python && python -m unittest tests.test_live -v
```

They call every read method and check the shape of each answer, then check
`forbidden` for an order, `unknown_company` for a symbol that does not exist,
and `unauthorized` for a key that is not one.

You can point them at the [sandbox](sandbox.md) with a read-only sandbox key
(`dpra_ffff…`).

## Continuous integration

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs on every push
and pull request:

- **TypeScript** on Node 18, 20 and 22: type-check (the SDK, its tests and the
  examples), unit tests, build, and a check that `dist/` has `.js` and `.d.ts`
  files and imports in plain Node;
- **Python** on 3.9 and 3.13: unit tests, and byte-compiling the examples;
- **C++** on Ubuntu and macOS: build with warnings, ctest, and a build
  without libcurl;
- **The sandbox**: start it and run the examples of all three SDKs against
  it, once each.

## Testing your own bot

Pass a fake to the client: `fetch` in TypeScript, `transport` in Python and
C++. See step 11 of the [tutorial](tutorial.md#11-testing-your-bot-without-a-server).
For timing, TypeScript tests can use fake timers (as `tests/bot.test.ts`
does); Python and C++ clients take a `sleep` function for their retry waits.
