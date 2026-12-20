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

## Future runner interface (design only)

The eventual runner should accept an explicit, guard-validated target and a
validated plan; it must not import `@workspace/db` or the application pool.
Its phases should be explicit:

1. Validate manifest checksums and target URL before connecting.
2. Connect with a dedicated `pg` client and run a read-only identity/version
   check before any DDL.
3. Acquire a session advisory lock and re-read/validate the ledger.
4. Verify that a baseline target is empty, or require a separately approved,
   exact fingerprint match before recording adoption.
5. Execute only runner-owned transactional migrations and write their ledger
   rows in the same transaction.
6. Verify the expected schema fingerprint and release the lock in `finally`.

The existing `20261115_add_products_bulk_import_key` migration owns its
`BEGIN`/`COMMIT`. The regular runner must not treat that file as runner-owned
or claim atomic ledger recording around it. Fresh databases should receive its
final schema effect through the baseline and record it as included. Existing
databases need exact reconciliation; any required correction must be a new
runner-owned forward migration. The historical SQL must remain unchanged.

Non-transactional migrations require durable attempt tracking and manual
reconciliation after interruption. They must never be retried automatically.
The test-only `postgresTestTarget` guard remains unchanged and is not a
production-target authorization mechanism.

## Verification boundary

These modules are testable without PostgreSQL using supplied metadata only.
Only a disposable PostgreSQL 16 integration environment can verify actual
transaction rollback, ledger DDL, target identity, concurrent advisory locks,
interrupted execution, or catalog fingerprint accuracy. The current
production-classified Replit runtime is blocked by the existing guard; do not
set or spoof environment markers to run integration tests there.
