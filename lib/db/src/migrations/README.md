# Migration infrastructure boundary

## Implemented database-free pieces

- `manifest.mjs` validates the tracked manifest and SQL file hashes.
- `plan.mjs` prints the deterministic plan without loading the application DB pool.
- `ledger-state.mjs` validates normalized manifest/ledger metadata supplied by a
  caller. It returns inconsistencies, ready migrations, blocked migrations,
  and completed IDs. It does not read the ledger from PostgreSQL.
- `schema-fingerprint.mjs` validates and canonicalizes supplied catalog
  metadata and hashes its canonical JSON. It does not collect catalog metadata.

These helpers do not prove migration execution safety, database identity,
advisory-lock behavior, or equivalence between a database and a Drizzle schema.

## Metadata contracts

Ledger-state validation accepts normalized migration objects:

```js
{
  id,
  sha256,
  kind: "baseline" | "migration",
  requires?: [migrationId],
  includes?: [historicalMigrationId],
}
```

Ledger rows use `migrationId`, `checksum`, and a disposition of `applied`,
`adopted`, or `included_in_baseline`. Only a baseline can be adopted.
Included migration rows must name the baseline that includes them. The
validator does not decide whether the evidence for adoption is trustworthy;
that requires a separately authorized schema inspection.

Fingerprint metadata uses format version 1:

```js
{
  formatVersion: 1,
  postgresMajorVersion,
  extensions: [{ name, version, schema }],
  schemas: [{
    name,
    tables: [{
      name,
      columns: [{
        name, ordinal, type, nullable, defaultExpression, generated, identity
      }],
      constraints: [{
        name, kind, definition, validated, deferrable, initiallyDeferred
      }],
      indexes: [{ name, definition, unique, valid, ready }],
    }],
  }],
  sequences: [{
    schema, name, dataType, startValue, increment, minimum, maximum, cache,
    cycle, ownedBy, defaultExpression
  }],
}
```

Catalog collectors must normalize expressions and represent large sequence
values as decimal strings. The canonicalizer sorts schemas, tables, columns,
constraints, indexes, sequences, and extensions deterministically. It excludes
row data, sequence current values, OIDs, credentials, and environment-specific
ownership. The migration ledger is tracked separately from the application
fingerprint.

## Fresh database installation

`00000000_sekayi_baseline_v1.sql` is the immutable D1E fresh-install baseline.
It is generated from the historical Marketplace snapshot, `riders`, and the
full `workers` schema, not the reduced Workers pilot schema. The current
Marketplace schema continues to include owner credentials, and the default
schema also includes Jobs; those later changes remain outside this baseline.
The database-free `migrations:verify-baseline` command regenerates SQL from the
historical schema entrypoint and requires a byte-for-byte match. The baseline
contains 33 tables, 45 foreign keys, and 32 explicit indexes.

The baseline includes the final schema effects of these historical migrations:

- `20261115_add_products_bulk_import_key` contributes the nullable bulk import
  key and partial unique index.
- `20261218_workers_disputes` contributes the three dispute tables and their
  constraints and indexes.

Those historical SQL files and their original checksums remain unchanged. The
manifest marks only those two migrations as included by the baseline. The
Marketplace owner-credential change is a separate additive migration, applied
after the baseline and recorded as `applied` in the ledger. Jobs remains a
separate additive migration after Marketplace ownership. The baseline contains
schema only; reference data remains separate.

Run `pnpm --filter @workspace/db run migrations:plan` and
`pnpm --filter @workspace/db run migrations:verify-baseline` without a database.
`migrations:apply` is currently guarded to loopback PostgreSQL test databases
named `*_test`, requires the existing disposable-development markers, verifies
the connected server is PostgreSQL 16, and refuses a non-empty database with
no recognized baseline ledger. It does not implement existing-database
adoption or production execution. The client-based executor is private to the
runner module; callers must use the guarded CLI. Its optional
`--migrations-dir` argument remains subject to the same target guard and is
intended for isolated migration fixtures.

The runner acquires a session advisory lock, validates manifest checksums and
ledger consistency, applies runner-owned transactional SQL, and writes its
ledger record in the same transaction. It refuses unknown ledger entries,
checksum drift, pending non-transactional migrations, and schema objects that
would be overwritten by a fresh baseline. A baseline plus its historical
inclusion rows commit atomically. Failed transactional SQL is rolled back.

## Existing database adoption

No existing Sekayi database may be adopted through this runner. Adoption needs
separately authorized read-only catalog inspection, exact fingerprint
reconciliation, and a reviewed baseline ledger record. A database that already
contains application objects without the recognized ledger is refused; do not
use Drizzle push, push-force, or replay either historical migration to bypass
that refusal.

Future non-transactional migrations require a separately reviewed recovery
design before they can be run. The existing `postgresTestTarget` guard remains
unchanged and is only a test-target guard, not a production authorization
mechanism.

### Replit Development-only adoption mode

The existing-database adoption CLI now has an opt-in `--development` mode.
It uses the Replit workspace `DATABASE_URL` directly (not a separately
selectable adoption URL) and fails closed unless all of these checks pass:

- `REPLIT_DEPLOYMENT` is unset or `0`; `NODE_ENV=production` is rejected.
- The selected endpoint matches the workspace `DATABASE_URL` endpoint.
- `SEKAYI_DEVELOPMENT_DATABASE_IDENTITY` matches that endpoint.
- `SEKAYI_PRODUCTION_DATABASE_IDENTITY` is configured and differs from it.
- The existing executor independently verifies database name, PostgreSQL 16,
  and primary status after connecting.

Configure the two identity pins as non-secret `host:port/database` values,
copied independently from Replit Database > Development and Replit Database >
Production settings. Do not copy usernames, passwords, or full connection
strings into these pins. The values are not inferred from `DATABASE_URL`:
they are independent allow/deny pins. If the two Replit settings do not expose
a stable endpoint identity, do not configure this mode or run adoption.

Examples after the pins have been independently verified:

```sh
pnpm --filter @workspace/db exec node ./src/migrations/adopt-existing.mjs --development
pnpm --filter @workspace/db exec node ./src/migrations/continue-adoption.mjs --development --plan
```

The baseline adoption command performs writes after its complete preflight.
The continuation command supports read-only `--plan`, state-token-protected
`--continue`, and Jobs recovery. This guard is not proof supplied by a
user-entered environment label alone: it combines Replit deployment status,
the workspace connection endpoint, and independently pinned Development and
Production endpoint identities. It does not authorize Production or Preview.

## Verification boundary

These modules are testable without PostgreSQL using supplied metadata only.
Only the disposable PostgreSQL 16 workflow can verify actual transaction
rollback, ledger DDL, advisory-lock behavior, and catalog object counts. Never
set or spoof environment markers to run integration tests in the
production-classified Replit runtime.
