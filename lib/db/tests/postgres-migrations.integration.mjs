import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { postgresTestTarget } from "../../../tests/support/postgres-target.mjs";
import { buildBaselineAdoptionPlan } from "../src/migrations/adoption-plan.mjs";
import { collectSchemaMetadata } from "../src/migrations/catalog-metadata.mjs";
import { compareSchemaFingerprintReference } from "../src/migrations/schema-fingerprint.mjs";

// This must run before creating a PostgreSQL client or loading the runner.
const target = new URL(postgresTestTarget(process.env));
assert.equal(target.hostname, "127.0.0.1");
assert.equal(target.port, "55432");
assert.equal(target.pathname, "/sekayi_test");
assert.equal(target.search, "");
assert.equal(target.hash, "");

const { default: pg } = await import("pg");
const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDirectory = resolve(packageDirectory, "migrations");
const runnerPath = resolve(packageDirectory, "src/migrations/runner.mjs");
const advisoryLockKey = "73514732026";
const baselineId = "00000000_sekayi_baseline_v1";
const historicalIds = [
  "20261115_add_products_bulk_import_key",
  "20261218_workers_disputes",
];
const manifest = JSON.parse(
  await readFile(resolve(migrationsDirectory, "manifest.json"), "utf8"),
);
const baselineFingerprint = JSON.parse(
  await readFile(
    resolve(packageDirectory, "src/migrations/d1e-baseline-schema-fingerprint.json"),
    "utf8",
  ),
);

function createClient() {
  return new pg.Client({
    connectionString: target.href,
    connectionTimeoutMillis: 5_000,
    application_name: "sekayi-d1e-migration-integration-test",
  });
}

function runRunner(migrationsDirectoryOverride) {
  const args = [runnerPath];
  if (migrationsDirectoryOverride) {
    args.push("--migrations-dir", migrationsDirectoryOverride);
  }
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, args, {
      cwd: packageDirectory,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ code, stdout, stderr }));
  });
}

function assertRunnerSucceeded(result) {
  assert.equal(result.code, 0, result.stderr || result.stdout);
}

async function verifyIdentity(client) {
  const result = await client.query(`
    SELECT
      current_database() AS database_name,
      current_setting('server_version_num')::integer AS version_num,
      inet_server_port() AS server_port,
      pg_is_in_recovery() AS in_recovery
  `);
  const identity = result.rows[0];
  assert.equal(identity.database_name, "sekayi_test");
  assert.equal(Math.floor(identity.version_num / 10_000), 16);
  assert.equal(identity.server_port, 5432);
  assert.equal(identity.in_recovery, false);
}

async function copyMigrationTree() {
  const directory = await mkdtemp(resolve(tmpdir(), "sekayi-d1e-migrations-"));
  const manifest = JSON.parse(
    await readFile(resolve(migrationsDirectory, "manifest.json"), "utf8"),
  );
  await copyFile(
    resolve(migrationsDirectory, "manifest.json"),
    resolve(directory, "manifest.json"),
  );
  for (const migration of manifest.migrations) {
    await copyFile(
      resolve(migrationsDirectory, migration.file),
      resolve(directory, migration.file),
    );
  }
  return { directory, manifest };
}

const clients = [createClient(), createClient()];
let fixtureDirectory;
let tamperedDirectory;
let baselineDirectory;

try {
  await Promise.all(clients.map((client) => client.connect()));
  await Promise.all(clients.map(verifyIdentity));

  // Install the D1E baseline and pre-Jobs history first so their catalog
  // counts remain independently verified before applying the Jobs migration.
  const baselineFixture = await copyMigrationTree();
  baselineDirectory = baselineFixture.directory;
  baselineFixture.manifest.migrations = baselineFixture.manifest.migrations
    .filter(({ id }) => ![
      "20261222_add_marketplace_owner_credentials",
      "20261222_sekayijobs_foundation",
    ].includes(id));
  await Promise.all([
    rm(resolve(baselineDirectory, "20261222_add_marketplace_owner_credentials.sql")),
    rm(resolve(baselineDirectory, "20261222_sekayijobs_foundation.sql")),
  ]);
  await writeFile(
    resolve(baselineDirectory, "manifest.json"),
    `${JSON.stringify(baselineFixture.manifest, null, 2)}\n`,
  );
  assertRunnerSucceeded(await runRunner(baselineDirectory));

  const baselineCatalog = await collectSchemaMetadata(clients[0]);
  assert.deepEqual(baselineCatalog.unexpectedRelations, []);
  const baselineComparison = compareSchemaFingerprintReference(
    baselineFingerprint,
    baselineCatalog.metadata,
    manifest.migrations.find(({ id }) => id === baselineId).sha256,
  );
  assert.equal(baselineComparison.matches, true);
  assert.equal(baselineComparison.actualSha256, baselineFingerprint.sha256);

  const adoptionPlan = buildBaselineAdoptionPlan({
    expectedSchema: baselineFingerprint.metadata,
    collectedSchema: baselineCatalog,
    migrations: manifest.migrations,
  });
  assert.equal(adoptionPlan.baselineId, baselineId);
  assert.deepEqual(
    adoptionPlan.rows.map(({ disposition }) => disposition),
    ["adopted", "included_in_baseline", "included_in_baseline"],
  );

  const preJobsCounts = await clients[0].query(`
    SELECT
      (SELECT count(*)::integer
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
         AND c.relname <> 'sekayi_schema_migrations') AS tables,
      (SELECT count(*)::integer FROM pg_constraint
       WHERE contype = 'f' AND connamespace = 'public'::regnamespace
         AND conrelid <> 'public.sekayi_schema_migrations'::regclass) AS foreign_keys,
      (SELECT count(*)::integer
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'S') AS sequences
  `);
  assert.deepEqual(preJobsCounts.rows[0], {
    tables: 33,
    foreign_keys: 45,
    sequences: 33,
  });
  const baselineOwnerColumns = await clients[0].query(`
    SELECT count(*)::integer AS count
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('buyers', 'sellers')
      AND column_name IN ('owner_credential_hash', 'recovery_code_hash')
  `);
  assert.equal(baselineOwnerColumns.rows[0].count, 0);

  // Two simultaneous full-manifest runners must serialize around the
  // advisory lock and apply both additive migrations once, in manifest order.
  const concurrentInstalls = await Promise.all([
    runRunner(),
    runRunner(),
  ]);
  concurrentInstalls.forEach(assertRunnerSucceeded);

  const tableCount = await clients[0].query(`
    SELECT count(*)::integer AS count
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
      AND c.relname <> 'sekayi_schema_migrations'
  `);
  assert.equal(tableCount.rows[0].count, 42);

  const jobsTables = await clients[0].query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name LIKE 'jobs_%'
    ORDER BY table_name
  `);
  assert.deepEqual(
    jobsTables.rows.map(({ table_name }) => table_name),
    [
      "jobs_application_status_history",
      "jobs_applications",
      "jobs_audit_events",
      "jobs_candidate_profiles",
      "jobs_categories",
      "jobs_employer_profiles",
      "jobs_notifications",
      "jobs_vacancies",
      "jobs_vacancy_moderation_events",
    ],
  );

  const foreignKeyCount = await clients[0].query(`
    SELECT count(*)::integer AS count
    FROM pg_constraint
    WHERE contype = 'f'
      AND connamespace = 'public'::regnamespace
      AND conrelid <> 'public.sekayi_schema_migrations'::regclass
  `);
  assert.equal(foreignKeyCount.rows[0].count, 56);

  const sequenceCount = await clients[0].query(`
    SELECT count(*)::integer AS count
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'S'
  `);
  assert.equal(sequenceCount.rows[0].count, 42);

  const ownerColumns = await clients[0].query(`
    SELECT table_name, column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('buyers', 'sellers')
      AND column_name IN ('owner_credential_hash', 'recovery_code_hash')
    ORDER BY table_name, column_name
  `);
  assert.deepEqual(
    ownerColumns.rows.map((row) => `${row.table_name}.${row.column_name}`),
    [
      "buyers.owner_credential_hash",
      "buyers.recovery_code_hash",
      "sellers.owner_credential_hash",
      "sellers.recovery_code_hash",
    ],
  );
  assert.ok(ownerColumns.rows.every(
    (row) => row.data_type === "text" && row.is_nullable === "YES",
  ));

  const ownerIndexes = await clients[0].query(`
    SELECT index_class.relname AS index_name,
      index_info.indisunique AS is_unique,
      index_info.indpred IS NOT NULL AS is_partial,
      pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate
    FROM pg_index AS index_info
    JOIN pg_class AS index_class ON index_class.oid = index_info.indexrelid
    JOIN pg_namespace AS namespace ON namespace.oid = index_class.relnamespace
    WHERE namespace.nspname = 'public'
      AND index_class.relname = ANY($1::text[])
    ORDER BY index_class.relname
  `, [[
    "buyers_owner_credential_hash_unique",
    "buyers_recovery_code_hash_unique",
    "sellers_owner_credential_hash_unique",
    "sellers_recovery_code_hash_unique",
  ]]);
  assert.deepEqual(
    ownerIndexes.rows.map((row) => row.index_name),
    [
      "buyers_owner_credential_hash_unique",
      "buyers_recovery_code_hash_unique",
      "sellers_owner_credential_hash_unique",
      "sellers_recovery_code_hash_unique",
    ],
  );
  assert.ok(ownerIndexes.rows.every(
    (row) => row.is_unique && row.is_partial && /IS NOT NULL/i.test(row.predicate),
  ));

  const ledger = await clients[0].query(`
    SELECT migration_id, checksum, disposition, baseline_id
    FROM public.sekayi_schema_migrations
    ORDER BY migration_id
  `);
  assert.equal(ledger.rows.length, historicalIds.length + 3);
  assert.equal(ledger.rows[0].migration_id, baselineId);
  assert.equal(ledger.rows[0].disposition, "applied");
  assert.deepEqual(
    ledger.rows.slice(1, historicalIds.length + 1).map((row) => row.migration_id),
    historicalIds,
  );
  assert.ok(
    ledger.rows.slice(1, historicalIds.length + 1).every(
      (row) =>
        row.disposition === "included_in_baseline" &&
        row.baseline_id === baselineId,
    ),
  );
  const ownerMigration = manifest.migrations.find(
    ({ id }) => id === "20261222_add_marketplace_owner_credentials",
  );
  const ownerManifestIndex = manifest.migrations.findIndex(
    ({ id }) => id === "20261222_add_marketplace_owner_credentials",
  );
  const jobsManifestIndex = manifest.migrations.findIndex(
    ({ id }) => id === "20261222_sekayijobs_foundation",
  );
  const ownerLedgerRow = ledger.rows.find(
    ({ migration_id }) => migration_id === "20261222_add_marketplace_owner_credentials",
  );
  assert.ok(ownerMigration);
  assert.ok(ownerManifestIndex > 0);
  assert.ok(ownerManifestIndex < jobsManifestIndex);
  assert.equal(ownerLedgerRow?.checksum, ownerMigration.sha256);
  assert.equal(ownerLedgerRow?.disposition, "applied");
  assert.equal(ownerLedgerRow?.baseline_id, null);
  const jobsMigration = manifest.migrations.find(
    ({ id }) => id === "20261222_sekayijobs_foundation",
  );
  const jobsLedgerRow = ledger.rows.find(
    ({ migration_id }) => migration_id === "20261222_sekayijobs_foundation",
  );
  assert.ok(jobsMigration);
  assert.equal(jobsLedgerRow?.checksum, jobsMigration.sha256);
  assert.equal(jobsLedgerRow?.disposition, "applied");
  assert.equal(jobsLedgerRow?.baseline_id, null);

  // Re-running must not add duplicate ledger rows or reapply the baseline.
  assertRunnerSucceeded(await runRunner());
  const repeated = await clients[0].query(
    "SELECT count(*)::integer AS count FROM public.sekayi_schema_migrations",
  );
  assert.equal(repeated.rows[0].count, historicalIds.length + 3);

  // A changed SQL file with the old manifest checksum must fail closed.
  const tampered = await copyMigrationTree();
  tamperedDirectory = tampered.directory;
  const tamperedBaselineSql = `${await readFile(resolve(tamperedDirectory, tampered.manifest.migrations[0].file), "utf8")}\n-- changed`;
  await writeFile(
    resolve(tamperedDirectory, tampered.manifest.migrations[0].file),
    tamperedBaselineSql,
  );
  const fileChecksumFailure = await runRunner(tamperedDirectory);
  assert.notEqual(fileChecksumFailure.code, 0);
  assert.match(fileChecksumFailure.stderr, /SHA-256 checksum mismatch/);

  // Even if the manifest checksum is updated to match the modified SQL, the
  // recorded ledger checksum must reject the drift.
  tampered.manifest.migrations[0].sha256 = createHash("sha256")
    .update(tamperedBaselineSql)
    .digest("hex");
  await writeFile(
    resolve(tamperedDirectory, "manifest.json"),
    `${JSON.stringify(tampered.manifest, null, 2)}\n`,
  );
  const ledgerChecksumFailure = await runRunner(tamperedDirectory);
  assert.notEqual(ledgerChecksumFailure.code, 0);
  assert.match(ledgerChecksumFailure.stderr, /ledger checksum does not match manifest/);

  // Holding the session advisory lock on client 0 must block client 1 until released.
  await clients[0].query("SELECT pg_advisory_lock($1::bigint)", [advisoryLockKey]);
  let secondCompleted = false;
  const waitingRun = runRunner().then((result) => {
    secondCompleted = true;
    assertRunnerSucceeded(result);
    return result;
  });
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  assert.equal(secondCompleted, false);
  await clients[0].query("SELECT pg_advisory_unlock($1::bigint)", [advisoryLockKey]);
  await waitingRun;
  assert.equal(secondCompleted, true);

  // A failed transactional migration must roll back its DDL and leave no
  // success ledger row.
  const failureFixture = await copyMigrationTree();
  fixtureDirectory = failureFixture.directory;
  const sql =
    "CREATE TABLE public.d1e_failure_probe (id integer PRIMARY KEY);\nSELECT 1 / 0;\n";
  const checksum = createHash("sha256").update(sql).digest("hex");
  await writeFile(resolve(fixtureDirectory, "20270101_failure_probe.sql"), sql);
  failureFixture.manifest.migrations.push({
    id: "20270101_failure_probe",
    file: "20270101_failure_probe.sql",
    sha256: checksum,
    transactional: true,
    transactionOwner: "runner",
    kind: "migration",
    requires: [baselineId],
  });
  await writeFile(
    resolve(fixtureDirectory, "manifest.json"),
    `${JSON.stringify(failureFixture.manifest, null, 2)}\n`,
  );
  const failedMigration = await runRunner(fixtureDirectory);
  assert.notEqual(failedMigration.code, 0);

  const rolledBack = await clients[0].query(`
    SELECT to_regclass('public.d1e_failure_probe') AS probe,
      EXISTS (
        SELECT 1 FROM public.sekayi_schema_migrations
        WHERE migration_id = '20270101_failure_probe'
      ) AS recorded
  `);
  assert.equal(rolledBack.rows[0].probe, null);
  assert.equal(rolledBack.rows[0].recorded, false);

  console.log(
    `PostgreSQL migration integration passed: 33-table original D1E baseline, separate Marketplace and Jobs migrations, ${historicalIds.length + 3} ledger records, repeat, checksum rejection, rollback and concurrent runners.`,
  );
} finally {
  await Promise.all(clients.map((client) => client.end()));
  await Promise.all(
    [fixtureDirectory, tamperedDirectory, baselineDirectory]
      .filter(Boolean)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
}
