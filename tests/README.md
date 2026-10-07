# Sekayi catalogue and photo regression checks

From the repository root, run:

```sh
pnpm run test:marketplace
```

Run this before shipping catalogue or product-editor changes. It exits nonzero
on failures. Install workspace dependencies with `pnpm install` in a fresh
checkout. No server, database, credentials, `PORT`, or `BASE_PATH` is needed.

## What is protected

- The homepage requests and renders a 20-product popular selection.
- All-products, search, and category browsing reach every page, including
  offsets 60 and 80, with no missing or duplicate IDs. The fixture has 87
  products, including 67 matching both “Camera” search and Electronics.
- Counts describe the full filtered inventory, not just the current page.
  Previous/Next, last-page disabling, and filter resets are checked in the DOM.
- Listing JSON contains no base64 or gallery; the route's database projection
  does not select the gallery. Cards use the API-relative primary-image URL.
- Detail displays all three photos. Seller editing waits for a successful
  detail fetch; a pending or failed gallery request cannot expose a save form.
- Text/price changes retain all three photos, including after reloading and
  reopening the editor. A PATCH with no `images` leaves the gallery unchanged.
- Explicitly removing the first, middle, or every photo persists exactly that
  result. `images: []` clears the gallery and primary image to the placeholder.
- Create/update routes derive `image` from `images[0]`; editor PATCH payloads
  send each base64 only once in `images`, not again in `image`.
- Generated OpenAPI validators allow omitted galleries and explicit empty
  galleries, enforce the three-photo maximum, and accept numeric pagination.

## Isolation and limits

The frontend suite renders the real App, ProductCard and API client in jsdom.
Every fetch is intercepted by an in-memory fixture handler; unexpected requests
throw instead of falling through to a live API.

The route suite dispatches the real Express router with real generated Zod
validators. `@workspace/db` and its schema are mocked before imports. The small
Drizzle double evaluates route predicates, sorting, projections, offsets,
limits and writes against new in-memory fixtures before each test. It never
loads the database client or starts the API server.

**Never seed/reset production, or use existing seller/product records for
these checks.** The suite does not seed or alter any development records either.

These are regression/unit-integration checks, not PostgreSQL or real-browser
tests: they do not verify SQL execution, image-byte decoding, uploads via the
browser FileReader, or production data. If a route gains a new SQL expression,
extend the strict test double rather than making it silently return fixtures.

## Relevant files

- `artifacts/sekayi-mvp/tests/catalogue.test.jsx` — DOM flows and request payloads.
- `artifacts/api-server/tests/marketplace.test.ts` — route and schema contracts.
- `artifacts/api-server/tests/support/memory-db.ts` — isolated Drizzle double.
- `tests/fixtures/catalogue.mjs` — synthetic inventory and three photo strings.
- `vitest.config.mjs` — independent of the dev-server configuration.

After changing `lib/api-spec/openapi.yaml`, regenerate validators with
`pnpm --filter @workspace/api-spec run codegen` and rerun this suite.
