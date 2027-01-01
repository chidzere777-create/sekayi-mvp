# SekayiWorkers 1.0 Implementation Plan

## Goal and current status

Define a controlled path to a Workers 1.0 release using the existing
SekayiWorkers code. This is a plan, not authorization to enable gated
transactions, change schemas, migrate any database, or publish.

The current implementation already includes public provider discovery,
provider profiles and applications, Sekayi account sessions, administrative
review, and service-local in-app notifications. Provider/customer
service-request, quote, booking, review and related dispute flows also exist
in source, but transaction behavior is guarded by
`SEKAYI_WORKERS_TRANSACTIONS_ENABLED` and must remain off unless the owner
separately approves those flows for release.

## 1.0 scope

### In scope

- Public directory: browse published providers; filter by category and
  location; search, paginate, sort, and open a provider profile.
- Provider profile display: show published identity, skills, experience,
  service areas, qualifications, availability, and business information
  according to the existing public DTO and explicit public-contact choice.
- Provider studio: create or edit an owned provider application, replace
  skills and service areas, submit for review, view review status, and handle
  changes requested by an administrator.
- Sekayi account access required for private provider/account data, including
  session creation, session lookup, logout, and recovery.
- Existing administrator provider review and visibility states.
- Existing in-app notifications only where necessary to support approved
  provider/account workflows.
- Safe guest access to public discovery and clear loading, empty, error and
  retry states.

### Not in scope without separate approval

- Enabling service requests, quoting, bookings, reviews, disputes, payments,
  wallet balances, escrow, commissions or other transaction behavior.
- OTP, identity-document collection, automated verification, or automatic
  linking of Market buyers/sellers to Sekayi accounts.
- External SMS, email, push notifications, new analytics involving personal
  data, or a shared cross-service notification platform.
- New schema, data migration, seed/reset operation, database adoption, or
  Drizzle push.
- Jobs launch. The Jobs UI is Coming Soon, but its API router is currently
  mounted; see the required decision gate below.
- Replacing the frontend framework, broad redesign, or a speculative rewrite
  of the existing Workers API.

## Existing functionality to preserve

1. `/workers` resolves directly to the Workers surface through
   `artifacts/sekayi-mvp/src/appRouting.js` and `src/main.jsx`.
2. Discovery requests use `workersApi.listCategories`,
   `listLocations`, `listProviders` and `getProvider`
   (`src/modules/workers/workersApi.js`); public results are provider
   directory entries, not sample data.
3. Published-only visibility and status behavior must remain intact:
   pending, changes-requested, rejected, paused and suspended profiles stay
   out of the public directory; publication requires the current administrator
   path.
4. Public phone/WhatsApp visibility remains opt-in. Private contact fields
   must not leak into public provider responses.
5. Provider ownership stays tied to the authenticated Sekayi account context;
   never trust a client-supplied account ID as proof of ownership.
6. Keep the service switcher and all existing Workers navigation controls.
   The Jobs choice remains a Coming Soon surface unless the Jobs boundary is
   separately changed and approved.
7. Preserve `SEKAYI_WORKERS_TRANSACTIONS_ENABLED` as off by default.

## Staged workstreams

### Stage A — Discovery and public directory

**Current source:** `WorkersHome.jsx` loads categories, locations and
published providers; `workersApi.js` builds the query for
`GET /api/workers/providers`. The API handlers are in
`artifacts/api-server/src/routes/workers.ts` around the categories,
locations and providers routes (approximately lines 604-793).

**Work:** stabilize the approved filter/search/pagination contract and
loading/error/empty/retry states. Keep guest discovery independent of account
creation.

**Acceptance:**

- Direct `/workers` load and refresh work.
- Category, location and text filters produce correct requests and results.
- Pagination does not duplicate or skip items; empty and failed responses have
  distinct accessible states and retry recovers.
- Public responses contain only fields intended for published directory use.
- No transaction endpoint is called by basic discovery.

### Stage B — Provider profile and public contact

**Current source:** `ProviderProfile.jsx` renders provider identity,
skills, service areas, experience and public contact; public provider data is
loaded by `workersApi.getProvider`.

**Work:** verify the displayed fields against the server DTO and schema
visibility rules; do not widen the public projection to make UI work.

**Acceptance:**

- A directory result opens the matching provider profile and returns to the
  same directory/filter state.
- Missing optional fields render safely.
- Public contact appears only when the provider explicitly enabled it.
- Private phone/email and owner/recovery credentials never appear in public
  payloads.

### Stage C — Provider studio and moderation

**Current source:** `ProviderDashboard.jsx` manages provider status, profile
details, skills, service areas and submission. `workersApi.js` exposes
`getMyProvider`, `createMyProvider`, `updateMyProvider`,
`replaceMySkills`, `replaceMyServiceAreas` and
`createVerificationCase`. API handlers are in
`routes/workers.ts` around `/workers/me/provider` and its child routes.
Administrator review routes are later in the same file.

**Work:** preserve the draft → pending review → published/changes requested/
rejected/paused/suspended state contract. Keep admin-only transitions
server-authorized and rate limits on sensitive writes.

**Acceptance:**

- Guests cannot read or mutate another provider's private studio data.
- Session-owned provider data is scoped to the current authenticated account.
- Only an administrator can approve, request changes, reject, pause or
  suspend.
- Only an approved/published profile is discoverable; pausing or suspending
  removes it from public results.
- Public-contact opt-in can be changed only through the owner-authenticated
  profile path.

### Stage D — Account and dashboard

**Current source:** `sekayiAccountAuth.ts` provides the Sekayi account session
cookie and `requireSekayiAccount`; `WorkersHome.jsx` loads the account/config
state; `WorkersDrawer.jsx`, `WorkersAccountBar.jsx`,
`CustomerDashboard.jsx` and `ProviderDashboard.jsx` provide existing
navigation and account surfaces.

**Work:** validate account creation, current-account lookup, logout, recovery,
role display and clear expired/unauthenticated states. Keep Market's separate
buyer/seller credentials separate.

**Acceptance:**

- Account sessions are HttpOnly, Secure on HTTPS and SameSite=Lax; stored
  tokens are hashes, not raw session values.
- Expired/revoked sessions cannot access private routes.
- Logout invalidates the account session.
- Recovery does not reveal whether an unrelated account exists and cannot
  assign ownership from user-submitted IDs.
- No automatic Market account linking occurs.

### Stage E — Notifications, only as needed

**Current source:** `workers_notifications` is defined in
`lib/db/src/schema/workers.ts`; Workers has account-scoped list/read routes
and the `workersApi` notification methods.

**Work:** include only notification event types necessary for the approved
1.0 provider/account journey. Do not add SMS/email/push or a shared outbox in
this stage.

**Acceptance:**

- An account can list and mark only its own notifications read.
- Events are created only by the relevant server-side state transition.
- Notification text excludes secrets and unnecessary private data.
- If no approved 1.0 journey depends on notifications, defer this workstream
  rather than expanding scope.

## API, database and migration dependencies

- The API base and client are `src/modules/workers/workersApi.js` and
  `artifacts/api-server/src/routes/workers.ts`; keep paths and response
  contracts stable. OpenAPI is in `lib/api-spec/openapi.yaml`, but Workers
  currently uses a handwritten client, so contract alignment is a planned
  verification item rather than an assumed generated-client guarantee.
- Data definitions are in `lib/db/src/schema/workers.ts`. The account/session
  tables are shared with Jobs; Marketplace buyers and sellers are separate
  records in `schema/marketplace.ts`.
- This plan does not require a schema change. If implementation later proves
  one necessary, use an ordered SQL migration and manifest checksum; verify
  it through disposable PostgreSQL 16 CI. Do not use Drizzle push to bypass
  migration policy.
- Seed/reference data must use existing approved mechanisms. Do not query,
  reset, seed, adopt or migrate Development, Preview or Production as part of
  this plan.

## Security and privacy requirements

- Keep public discovery read-only and expose only the published DTO.
- Require `requireSekayiAccount` for private provider/account operations and
  derive ownership from `req.sekayiAccount`.
- Keep same-origin checks on cookie-authenticated mutations and preserve
  existing rate limits.
- Keep admin authorization separate from provider/customer account roles.
- Do not expose raw session/recovery codes after their one-time handling.
- Do not collect OTP, identity documents, or extra personal information as an
  implied launch requirement.
- Keep contact fields private unless a provider explicitly opts them into
  public display.
- Keep all Workers transaction behavior disabled unless separately approved.

## Jobs boundary decision gate

The frontend currently displays Coming Soon at `/jobs` and from the Workers
Jobs tab (`src/main.jsx`, `WorkersHome.jsx`,
`SekayiJobsComingSoon.jsx`). The backend still mounts `routes/jobs.ts`, which
includes public vacancy reads and authenticated employer/candidate/application
routes. Before any release statement that Jobs is disabled, the owner must
choose one of these policies:

1. **API intentionally remains available:** document that Jobs is UI-hidden,
   but API routes remain active; or
2. **API must be unavailable:** authorize a server-side release gate, test
   every Jobs route while disabled, and ensure re-enabling it is explicit.

This plan does not choose or implement either policy. Frontend placeholder
behavior alone is not evidence that the Jobs API is off.

## Tests and acceptance gate

Use existing tests first, adding focused tests only for confirmed gaps:

- Frontend: `artifacts/sekayi-mvp/tests/workers-shell.test.jsx`,
  `workers-public-data-refresh.test.jsx`, `app-routing.test.jsx`, and
  `sekayi-jobs-coming-soon.test.jsx`.
- API: `artifacts/api-server/tests/workers.test.ts`,
  `workers-rate-limit-secret.test.ts`, and focused route tests.
- Database integration: only the existing disposable PostgreSQL 16 CI
  workflow; never against a Replit-managed database.
- Required local/CI checks for affected frontend/API work: focused tests,
  `pnpm run typecheck`, and the frontend production build. Validate route
  refresh and public/authenticated behavior in preview without using
  production data.
- For schema work: `pnpm --filter @workspace/db run migrations:plan` and
  `migrations:verify-baseline` are database-free checks; integration belongs
  only in the runner-local PostgreSQL 16 workflow.

**Release acceptance:** all approved 1.0 flows pass; transactions remain
disabled; no unauthorized cross-account access or private-field exposure is
found; the Jobs API boundary is explicitly decided; focused tests, typecheck
and production frontend build pass; deployment source/version is verified
through supported metadata; and no production database or schema operation is
part of the release check.

## Delivery order

1. Confirm the product owner’s exact 1.0 flow and the Jobs API decision.
2. Run discovery/profile tests and record any verified gaps.
3. Complete provider studio and account security checks without broad rewrites.
4. Add only necessary notification coverage.
5. Resolve any migration need through the guarded process and disposable CI.
6. Pass focused frontend/API tests, typecheck, production build, and release
   smoke checks.
7. Obtain separate approval for publishing; this plan itself does not authorize
   a deployment.
