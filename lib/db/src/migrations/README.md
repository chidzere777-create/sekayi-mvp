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

`00000000_sekayi_baseline_v1.sql` is the canonical fresh-install baseline. It
is generated from the complete default schema export (`marketplace`, `riders`,
and the full `workers` schema), not the reduced Workers pilot schema. The
database-free `migrations:verify-baseline` command regenerates the SQL from
Drizzle and requires a byte-for-byte match. The baseline currently contains 33
tables, 45 foreign keys, and 36 explicit indexes.

The baseline includes the final schema effects of both historical migrations:

- `20261115_add_products_bulk_import_key` contributes the nullable bulk import
  key and partial unique index.
- `20261218_workers_disputes` contributes the three dispute tables and their
  constraints and indexes.
- `20261222_add_marketplace_owner_credentials` contributes nullable buyer and
  seller ownership/recovery hashes and their partial unique indexes.

Those historical SQL files and their original checksums remain unchanged. The
manifest marks them as included by the baseline; the runner records that
relationship in the ledger and never replays them after baseline installation.
The baseline contains schema only; reference data remains separate.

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

## Verification boundary

These modules are testable without PostgreSQL using supplied metadata only.
Only the disposable PostgreSQL 16 workflow can verify actual transaction
rollback, ledger DDL, advisory-lock behavior, and catalog object counts. Never
set or spoof environment markers to run integration tests in the
production-classified Replit runtime.
