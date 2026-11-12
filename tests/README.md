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

## Opt-in real PostgreSQL checks

Run separately from the fast, database-free regression command:

```sh
pnpm run test:marketplace:postgres
```

This command **fails closed**, rather than skipping or falling back to a mock,
unless all of the following are supplied to its process:

- `MARKETPLACE_POSTGRES_TESTS=1`
- `MARKETPLACE_TEST_DATABASE_KIND=disposable-development`
- `MARKETPLACE_TEST_DATABASE_URL`: a PostgreSQL URL for a **separate disposable
  local development database**, named `sekayi_test` (or another `*_test` /
  `*_test_*` name).

Store credential-bearing URLs in Secrets or your local secure environment, not
in source control or chat. Do not point this variable at the application's
database. There is no fallback to `DATABASE_URL`. The guard rejects remote
hosts, production-labelled database/user names, URL query overrides, production
or deployment environments, and targets identical to `DATABASE_URL`,
`PRODUCTION_DATABASE_URL`, or `DATABASE_URL_PRODUCTION` (including differing
credentials or loopback aliases).

Only `localhost`, `127.0.0.1`, and `::1` are supported deliberately: naming a
remote database “test” does not prove it isn't production. Use an independently
created local PostgreSQL instance/database; do not forward a production database
through a local port. Do not remove deployment markers to run against the app's
database. The normal regression command includes database-free guard tests.

### Prepare an empty disposable database

Requires PostgreSQL, workspace dependencies (`pnpm install`), and the existing
schema. With a local PostgreSQL instance already running, create a **new, empty**
database named `sekayi_test`, then provision only that database with the current
Drizzle schema. For example, on a local machine with a `tester` PostgreSQL role
and local passwordless authentication:

```sh
createdb -h 127.0.0.1 -U tester sekayi_test
# Set this URL securely instead if your local role requires a password.
export MARKETPLACE_TEST_DATABASE_URL=postgresql://tester@127.0.0.1:5432/sekayi_test
export MARKETPLACE_TEST_DATABASE_KIND=disposable-development
export MARKETPLACE_POSTGRES_TESTS=1

# Validate the designation before the one-time schema setup. This setup is
# manual, for the NEW EMPTY disposable database ONLY, never the app database.
node --input-type=module -e \
  'import { postgresTestTarget } from "./tests/support/postgres-target.mjs"; postgresTestTarget(process.env)'
DATABASE_URL="$MARKETPLACE_TEST_DATABASE_URL" pnpm --filter @workspace/db run push
pnpm run test:marketplace:postgres
```

If the database already exists, use a freshly created differently named test
database rather than resetting it. Do not use `push-force`, truncate, seed over,
copy production inventory, or run schema commands against an existing app
database. The suite does not push or reset schema. Its rollback test temporarily
adds and removes one test-specific CHECK constraint on the disposable database.
Missing tables, connection failures and cleanup failures fail the run explicitly.

### What this suite verifies

- Real PostgreSQL execution of Drizzle `ILIKE`, category/seller filters, joined
  seller-name search, date ordering with ID tie-breaking, random popular
  selection, limit/offset, numeric prices, and full filtered `X-Total-Count`.
- Simultaneous same-buyer/same-attempt checkouts through separate PostgreSQL
  connections: one order and one set of items, with the other request replaying
  the saved order. A direct duplicate insert is rejected by the real unique index.
- Different attempt IDs create separate orders from separate carts; an injected
  PostgreSQL item-insert failure rolls back the order and leaves its cart open.
- Existing test orders with a null checkout-attempt key remain unchanged.
- Every page of 87 test products, including offsets 60/80, 67 filtered matches,
  mismatched filters, out-of-range pages, and seller isolation.
- Lightweight listing responses remove base64/gallery contents while detail
  reads retain all three photos.
- Real create/PATCH/GET requests round-trip JSONB galleries; text/price-only
  updates retain photos, first/middle removal updates the primary photo, and
  `images: []` clears it. Oversized galleries return 400 without modifying the
  test record.
- Binary primary-image responses return the exact base64-decoded bytes, MIME,
  length, cache and `nosniff` headers for each supported image type. Placeholder,
  empty/non-base64 URI, unsupported MIME and guaranteed-missing product IDs
  return JSON 404s. Byte transport is tested, not full image-format validation.
- Parsed source `lib/api-spec/openapi.yaml` and generated Zod validators agree on
  pagination/count headers, optional galleries, three-photo maximum, listing
  image URLs and binary/404 response declarations.

### Isolation and cleanup

The real Express router is dispatched in-process; no running API server,
browser, `PORT`, or `BASE_PATH` is needed. The catalogue suite binds the router
to a rollback-only transaction connection. The checkout suite binds it to the
real Drizzle pool so concurrent requests acquire separate PostgreSQL
connections. Drizzle, PostgreSQL, the schema and generated validators are
**not mocked**.

All records have unique test-created sellers. Assertions and writes use only
those sellers/products; missing-ID checks first delete a newly created test
product, never guess an ID that might belong to someone else. Catalogue writes
share a rollback-only PostgreSQL transaction. Checkout fixtures commit so
independent requests can contend on real row locks; cleanup deletes only
records keyed by IDs created by each test and verifies the test buyers, orders
and carts are gone. The pool is closed after cleanup. No delete-all/reset
cleanup is used.

These are transactional persistence checks, not committed-write, browser upload,
or production-data tests. PostgreSQL sequence counters can advance even after
rollback; this is another reason the target must be disposable and separate.

Files: `vitest.postgres.config.mjs`,
`artifacts/api-server/tests/marketplace.postgres.ts`,
`artifacts/api-server/tests/checkout.postgres.ts`,
`artifacts/api-server/tests/support/express-request.ts`, and
`tests/support/postgres-target.mjs`.
