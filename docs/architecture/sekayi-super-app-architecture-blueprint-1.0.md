# Sekayi Super-App Architecture Blueprint 1.0

## Purpose and evidence labels

This document records the repository's current architecture and the boundaries
future service work should follow. It is a blueprint, not authorization to
change APIs, identity, schema, migrations, or deployment behavior.

- **Implemented** means present in the inspected source.
- **Partial** means a foundation exists but the full shared capability or
  operational guarantee does not.
- **Proposed** means an architectural rule for future work, not shipped code.
- **Future-only** means a named service or capability has no implemented
  product module in this repository.

## Current service map

| Service | Status | Current surface and boundary |
| --- | --- | --- |
| SekayiMarket | **Implemented** | Market UI is loaded from `artifacts/sekayi-mvp/src/App.jsx` for `/market`. `/` is a separate welcome surface loaded from `SekayiWelcomeHome.jsx`. Marketplace API routes live in `artifacts/api-server/src/routes/marketplace.ts`; its domain schema is in `lib/db/src/schema/marketplace.ts`. |
| SekayiWorkers | **Implemented, with gated capabilities** | `/workers` loads `modules/workers/WorkersApp.jsx` and `WorkersHome.jsx`. Public categories, locations and provider discovery, provider profiles, account-owned provider work, moderation and in-app notifications have code in `artifacts/api-server/src/routes/workers.ts` and `workersDisputes.ts`. Transaction-oriented routes/UI are gated by `SEKAYI_WORKERS_TRANSACTIONS_ENABLED` and must remain off unless separately approved. |
| SekayiJobs | **Coming Soon UI; API boundary unresolved** | `/jobs` loads `SekayiJobsComingSoon.jsx`; the Workers Jobs tab embeds the same placeholder. However, `routes/index.ts` mounts `jobs.ts`, which currently exposes public vacancy reads and account-owned employer/candidate, application, moderation and notification routes. The placeholder does not disable the API. Treat server-side Jobs availability as an explicit release decision/gate. |

The full Jobs UI source (`modules/workers/SekayiJobs.jsx`) is not the public
`/jobs` surface in `main.jsx`. Do not describe Jobs as API-disabled or
unavailable until a server-side policy is implemented and verified.

## Frontend shell and routing

**Implemented:** `artifacts/sekayi-mvp/src/appRouting.js` resolves the root
welcome page and the `/market`, `/workers`, and `/jobs` paths (including
subpaths). `src/main.jsx` lazily loads the corresponding surface and provides
one shared TanStack Query `QueryClientProvider`. The shared
`src/components/ServiceSwitcher.jsx` defines the three service destinations.
The artifact config in `artifacts/sekayi-mvp/.replit-artifact/artifact.toml`
uses an SPA rewrite for direct navigation and refresh.

**Partial:** each service has a separate entry component, but some service
surfaces remain concentrated in large files, particularly Market's `App.jsx`
and Workers' `WorkersHome.jsx`. Keep direct links and refresh behavior intact
when splitting components; do not add another router or duplicate service
implementations without a concrete need.

## Backend route boundaries

**Implemented:** `artifacts/api-server/src/app.ts` owns request logging,
Clerk middleware, CORS, parsing and mounting. `src/routes/index.ts` mounts
separate health, Marketplace, Riders, Workers, Workers Disputes and Jobs
routers under `/api`. These router files are current domain seams.

**Proposed:** keep transport-level concerns and common security middleware in
the app shell; keep service rules in their service router or a focused service
module. Cross-service calls should use an explicit API/service interface rather
than importing another service's route internals or issuing ad-hoc SQL against
its tables.

**Release decision required:** while Jobs remains Coming Soon in navigation,
the owner must decide whether its already-mounted API remains intentionally
available. If it is not meant to be available, add and test a server-side gate
as separate authorized work; never infer the gate from frontend visibility.

## Identity, accounts and authorization

**Implemented:** there are distinct identity/authorization systems:

1. Clerk middleware is initialized globally in `api-server/src/app.ts`. It
   supplies identity context; route-level code still decides whether a route
   is public, account-protected or administrator-only.
2. Sekayi accounts, roles, hashed session tokens, and recovery-code hashes are
   defined in `lib/db/src/schema/workers.ts`. `api-server/src/lib/sekayiAccountAuth.ts`
   sets an HttpOnly, SameSite=Lax account cookie and validates active,
   unexpired sessions and roles.
3. Market buyers and sellers retain their own owner/recovery credential hash
   fields in `lib/db/src/schema/marketplace.ts`; Marketplace ownership
   middleware is separate from Sekayi account sessions.
4. Jobs employer and candidate profiles refer to `sekayi_accounts` in
   `lib/db/src/schema/jobs.ts`.

**Explicitly inactive:** `sekayi_identity_links` is a schema table in
`workers.ts`, but the inspected API has no implemented claim/link workflow.
Its presence is not proof of account linking. Do not automatically associate
Market buyers/sellers with Sekayi accounts or transfer ownership. Any
verification, migration, or account-claim flow needs its own threat review,
proof rules, user consent, recovery policy and approval.

**Proposed:** every private handler must derive ownership from its authenticated
server-side context, not a client-supplied owner/account ID. Maintain a concise
route-to-role/owner matrix as new service routes are added.

## Database ownership and migration safeguards

**Implemented:** domain schema definitions are separated into
`lib/db/src/schema/marketplace.ts`, `riders.ts`, `workers.ts`, and `jobs.ts`,
then exported by `schema/index.ts`. These are logical ownership boundaries
within the shared PostgreSQL `public` schema, not separate databases or
PostgreSQL schemas. Jobs has foreign keys into Sekayi accounts; Market retains
its independent buyer/seller ownership records.

The authoritative migration manifest and SQL live in `lib/db/migrations/`;
`lib/db/src/migrations/README.md` documents the immutable baseline, additive
migrations, ledger rules, and adoption restrictions. `migrations:apply` is
guarded to disposable loopback PostgreSQL 16 `*_test` databases. It checks
target identity, manifest/checksum and ledger state, takes an advisory lock,
and applies transactional changes through the guarded runner.

**Safety rule:** do not use Drizzle push/push-force as a shortcut around the
manifest, ledger, or adoption checks. Existing database adoption is not a
general-purpose production migration path; follow the migration README and
obtain environment-specific approval. The root `replit.md` currently conflicts
with these safeguards by describing push as Development-only and also lists
port 5000, while the API artifact config uses port 8080. Treat the migration
README and artifact configuration as the current operational sources until
those instructions are reconciled.

## API contracts and clients

**Partial:** `lib/api-spec/openapi.yaml` is the API contract source and
`lib/api-spec/orval.config.ts` generates React Query and Zod artifacts. Jobs
uses generated React Query hooks. Market's `src/api.js` and Workers'
`modules/workers/workersApi.js` still use handwritten fetch wrappers and
duplicate response/error handling.

**Proposed:** keep OpenAPI descriptions and generated outputs aligned for
public service contracts. For touched endpoints, choose either the generated
client or a deliberately maintained typed wrapper; do not let two competing
contracts drift. Add a database-free code-generation/drift check to CI before
making codegen authoritative for all modules. Preserve stable response shapes
and represent errors consistently, including status and user-safe messages.

## Security and data isolation

**Implemented:** public discovery is distinct from account-owned reads and
writes. Sekayi account routes use `requireSekayiAccount`; mutation routes use
same-origin checks. Marketplace uses separate owner authentication and
same-origin protection. Administrator routes have dedicated authorization
checks. Workers contains rate-limiters for sensitive provider writes.

**Proposed:** review authorization at the route boundary for every new
endpoint; validate account ownership in database predicates; minimize selected
columns and public DTOs; make public contact opt-in explicit; avoid logging
secrets, credentials or unnecessary personal data. Global CORS is configured
in `api-server/src/app.ts`, so new mutation routes must continue to use the
appropriate route-level authorization and same-origin controls.

## Notifications and cross-service communication

**Implemented, service-local:** Workers and Jobs each have an in-app
notification table and account-scoped list/read handlers. Workers uses
`workers_notifications` in `schema/workers.ts`; Jobs uses
`jobs_notifications` in `schema/jobs.ts`.

**Partial/missing:** the inspected source does not establish a common
cross-service event/outbox or delivery adapter for email, SMS or push. Do not
promise those channels.

**Proposed:** keep notifications service-local until a real cross-service
requirement exists. If a shared delivery layer is later justified, define event
ownership, consent, retry/idempotency, privacy, retention and failure behavior
before adding a shared table or transport.

## CI and release principles

**Implemented:** `.github/workflows/sekayi-postgres-d1.yml` provisions a fresh
runner-local PostgreSQL 16 instance bound to loopback, validates its target,
runs migration and database checks, runs DB-free tests and typecheck, then
stops and removes the disposable instance.

**Partial:** its pull-request path filters emphasize database and Jobs work;
the workflow does not provide a dedicated frontend production-build gate for
Workers-only or UI-only changes. Deployment metadata can show a successful
build, but the current deployment metadata does not establish source-commit
parity with a workspace HEAD.

**Proposed release bar:** require focused service tests, route/deep-link smoke
checks, frontend production build and workspace typecheck for affected code.
Only run database integration suites against disposable PostgreSQL 16 CI.
Review migration plan/checksums and release behavior before any environment
change. Verify deployment identity/version using supported metadata before
claiming workspace/deployment parity.

## Future module integration principles

Wallet, Ride, Delivery, Learn, Health, Chat, Business and More are
**future-only** in this blueprint; no active product module or API capability
is implied here.

When one is approved for implementation:

1. Give it an explicit navigation destination and independently owned UI
   entry/module; keep existing service URLs stable.
2. Define its server router, API contract, data owner, authorization model and
   failure behavior before it consumes another module's data.
3. Keep schema changes additive and registered in the ordered manifest with
   prerequisites, checksum and appropriate tests; never bypass migration
   safeguards.
4. Reuse shared identity only through the established Sekayi account contract;
   do not implicitly link Market ownership records.
5. Integrate with notifications or other shared capabilities through an
   explicit interface, not by writing another module's tables directly.
6. Make feature availability a server-enforced release decision when hiding a
   module in the UI is not sufficient.
7. Add route, authorization, contract, migration and release coverage before
   publishing the module.

## Source map

- Frontend shell/routing: `artifacts/sekayi-mvp/src/main.jsx`,
  `src/appRouting.js`, `src/components/ServiceSwitcher.jsx`
- Market surface/API: `artifacts/sekayi-mvp/src/App.jsx`,
  `artifacts/api-server/src/routes/marketplace.ts`
- Workers surface/API: `artifacts/sekayi-mvp/src/modules/workers/`,
  `artifacts/api-server/src/routes/workers.ts`,
  `artifacts/api-server/src/routes/workersDisputes.ts`
- Jobs placeholder/API: `artifacts/sekayi-mvp/src/SekayiJobsComingSoon.jsx`,
  `artifacts/api-server/src/routes/jobs.ts`
- Auth and schema: `artifacts/api-server/src/lib/sekayiAccountAuth.ts`,
  `lib/db/src/schema/`
- API contract: `lib/api-spec/openapi.yaml`,
  `lib/api-spec/orval.config.ts`
- Migration policy: `lib/db/migrations/manifest.json`,
  `lib/db/src/migrations/README.md`, `runner.mjs`
- CI: `.github/workflows/sekayi-postgres-d1.yml`
