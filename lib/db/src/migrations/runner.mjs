import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { postgresTestTarget } from "../../../../tests/support/postgres-target.mjs";
import { loadAndValidateManifest } from "./manifest.mjs";
import { validateLedgerState } from "./ledger-state.mjs";

const LEDGER_TABLE = "public.sekayi_schema_migrations";
const ADVISORY_LOCK_KEY = "73514732026";
const DB_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_MIGRATIONS_DIRECTORY = resolve(DB_DIRECTORY, "migrations");

function fail(message) {
  throw new Error(message);
}

function normalizeLedgerRows(rows) {
  return rows.map((row) => ({
    migrationId: row.migration_id,
    checksum: row.checksum,
    disposition: row.disposition,
    ...(row.baseline_id ? { baselineId: row.baseline_id } : {}),
  }));
}

async function publicObjectCount(client) {
  const result = await client.query(`
    SELECT count(*)::integer AS count
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
      AND relation.relname <> 'sekayi_schema_migrations'
  `);
  const customSchemas = await client.query(`
    SELECT count(*)::integer AS count
    FROM pg_namespace
    WHERE nspname NOT IN ('public', 'information_schema')
      AND nspname !~ '^pg_'
  `);
  return Number(result.rows[0].count) + Number(customSchemas.rows[0].count);
}

async function ensureLedger(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${LEDGER_TABLE} (
      migration_id text PRIMARY KEY,
      filename text NOT NULL,
      checksum char(64) NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now(),
      disposition text NOT NULL CHECK (
        disposition IN ('applied', 'adopted', 'included_in_baseline')
      ),
      baseline_id text REFERENCES ${LEDGER_TABLE}(migration_id),
      CONSTRAINT sekayi_schema_migrations_baseline_disposition_check CHECK (
        (disposition = 'included_in_baseline' AND baseline_id IS NOT NULL)
        OR (disposition <> 'included_in_baseline' AND baseline_id IS NULL)
      )
    )
  `);
}

async function readLedger(client) {
  const result = await client.query(`
    SELECT migration_id, filename, checksum, disposition, baseline_id
    FROM ${LEDGER_TABLE}
    ORDER BY migration_id
  `);
  return result.rows;
}

function validateState(migrations, rows) {
  const result = validateLedgerState({
    migrations: migrations.map(({ id, sha256, kind, requires, includes }) => ({
      id,
      sha256,
      kind,
      requires,
      includes,
    })),
    ledgerEntries: normalizeLedgerRows(rows),
  });
  if (result.issues.length) {
    fail(`Migration ledger is inconsistent: ${result.issues.join(" ")}`);
  }
  return result;
}

async function insertLedgerRow(client, migration, disposition, baselineId = null) {
  await client.query(
    `INSERT INTO ${LEDGER_TABLE}
      (migration_id, filename, checksum, disposition, baseline_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [migration.id, migration.file, migration.sha256, disposition, baselineId],
  );
}

async function executeTransactionalMigration(client, migration, migrationsDirectory, disposition = "applied", baselineId = null) {
  if (!migration.transactional || migration.transactionOwner !== "runner") {
    fail(`${migration.id}: only runner-owned transactional migrations can be applied automatically.`);
  }
  const sql = await readFile(resolve(migrationsDirectory, migration.file), "utf8");
  await client.query("BEGIN");
  try {
    await client.query(sql);
    await insertLedgerRow(client, migration, disposition, baselineId);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/**
 * Apply the verified plan using a caller-provided connection that has already
 * passed the explicit disposable-target identity check.
 */
async function applyMigrationPlan(
  client,
  migrationsDirectory = DEFAULT_MIGRATIONS_DIRECTORY,
) {
  const { migrations, issues } = await loadAndValidateManifest(migrationsDirectory);
  if (issues.length) fail(`Migration manifest validation failed: ${issues.join(" ")}`);

  await client.query("SELECT pg_advisory_lock($1::bigint)", [ADVISORY_LOCK_KEY]);
  try {
    const ledgerExists = await client.query(
      "SELECT to_regclass($1) IS NOT NULL AS exists",
      ["public.sekayi_schema_migrations"],
    );
    if (!ledgerExists.rows[0].exists) {
      if (await publicObjectCount(client) !== 0) {
        fail("Refusing to create a migration ledger in a non-empty database; existing-database adoption is not implemented.");
      }
      await ensureLedger(client);
    }

    let rows = await readLedger(client);
    if (rows.length === 0 && await publicObjectCount(client) !== 0) {
      fail("Refusing a database with application objects but no baseline ledger; reconcile and approve adoption separately.");
    }

    let state = validateState(migrations, rows);
    const baseline = migrations.find((migration) => migration.kind === "baseline");
    if (!baseline) fail("Migration plan has no baseline.");
    if (!rows.some((row) => row.migration_id === baseline.id)) {
      if (rows.length !== 0 || await publicObjectCount(client) !== 0) {
        fail("Refusing to apply a baseline over an existing schema.");
      }
      const baselineSql = await readFile(resolve(migrationsDirectory, baseline.file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(baselineSql);
        await insertLedgerRow(client, baseline, "applied");
        for (const includedId of baseline.includes) {
          const includedMigration = migrations.find(({ id }) => id === includedId);
          if (!includedMigration) fail(`${baseline.id}: included migration ${includedId} is missing.`);
          await insertLedgerRow(
            client,
            includedMigration,
            "included_in_baseline",
            baseline.id,
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
      rows = await readLedger(client);
      state = validateState(migrations, rows);
    }

    while (state.ready.length > 0) {
      const migrationId = state.ready[0];
      const migration = migrations.find(({ id }) => id === migrationId);
      if (!migration || migration.kind !== "migration") {
        fail(`${migrationId}: unexpected non-forward migration in ready queue.`);
      }
      await executeTransactionalMigration(client, migration, migrationsDirectory);
      rows = await readLedger(client);
      state = validateState(migrations, rows);
    }

    if (state.blocked.length) {
      fail(`Migrations are blocked by unmet prerequisites: ${JSON.stringify(state.blocked)}`);
    }
    return { completed: state.completed, ready: state.ready };
  } finally {
    await client.query("SELECT pg_advisory_unlock($1::bigint)", [ADVISORY_LOCK_KEY]);
  }
}

async function verifyDisposablePostgres16(client, target) {
  const identity = await client.query(`
    SELECT
      current_database() AS database_name,
      current_setting('server_version_num')::integer AS server_version_num,
      inet_server_port() AS server_port,
      pg_is_in_recovery() AS in_recovery
  `);
  const row = identity.rows[0];
  const expectedDatabase = decodeURIComponent(target.pathname.slice(1));
  if (
    row?.database_name !== expectedDatabase ||
    Math.floor(row.server_version_num / 10_000) !== 16 ||
    row.server_port !== 5432 ||
    row.in_recovery !== false
  ) {
    fail("Connected PostgreSQL identity did not match the expected disposable PostgreSQL 16 target.");
  }
}

async function runGuardedMigration(migrationsDirectory = DEFAULT_MIGRATIONS_DIRECTORY) {
  const target = new URL(postgresTestTarget(process.env));
  const expectedDatabase = decodeURIComponent(target.pathname.slice(1));
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    !/^[a-z0-9_]+_test(?:_[a-z0-9_]+)?$/.test(expectedDatabase)
  ) {
    fail("Migration execution requires a loopback-only *_test database.");
  }

  const client = new pg.Client({
    connectionString: target.href,
    connectionTimeoutMillis: 5_000,
    application_name: "sekayi-migration-runner-disposable-test",
  });
  try {
    await client.connect();
    await verifyDisposablePostgres16(client, target);
    const result = await applyMigrationPlan(client, migrationsDirectory);
    console.log(`Migration plan verified. Completed: ${result.completed.join(", ")}`);
  } finally {
    await client.end();
  }
}

function getMigrationsDirectory(args) {
  if (args.length === 0) return DEFAULT_MIGRATIONS_DIRECTORY;
  if (args.length === 2 && args[0] === "--migrations-dir") {
    return resolve(args[1]);
  }
  fail("Usage: node runner.mjs [--migrations-dir <path>]");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runGuardedMigration(getMigrationsDirectory(process.argv.slice(2)));
}
