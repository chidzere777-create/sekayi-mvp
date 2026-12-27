import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { postgresTestTarget } from "../../../tests/support/postgres-target.mjs";

// The shared guard runs before loading pg or constructing a client.
const target = new URL(postgresTestTarget(process.env));
assert.equal(target.hostname, "127.0.0.1");
assert.equal(target.port, "55432");
assert.match(target.pathname, /_test$/);
assert.equal(target.search, "");
assert.equal(target.hash, "");

const { default: pg } = await import("pg");
const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationDirectory = resolve(packageDirectory, "migrations");
const executorPath = resolve(packageDirectory, "src/migrations/adopt-existing.mjs");
const referencePath = resolve(
  packageDirectory,
  "src/migrations/d1e-baseline-schema-fingerprint.json",
);
const stageReferencePath = resolve(
  packageDirectory,
  "src/migrations/adoption-fingerprint-stages.json",
);
const baselinePath = resolve(migrationDirectory, "00000000_sekayi_baseline_v1.sql");
const expectedDisputes = [
  "workers_disputes",
  "workers_dispute_entries",
  "workers_dispute_evidence",
];
const client = new pg.Client({
  connectionString: target.href,
  connectionTimeoutMillis: 5_000,
  application_name: "sekayi-adoption-disposable-test",
});

function runRawExecutor(args, env) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(
      process.execPath,
      [executorPath, ...args],
      {
        cwd: packageDirectory,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ code, stdout, stderr }));
  });
}

function runExecutor(extraArgs = [], env = process.env) {
  return runRawExecutor([ "--disposable-test", ...extraArgs ], {
    ...env,
    SEKAYI_ADOPTION_DATABASE_URL: target.href,
  });
}

async function testCommandGuards() {
  const noFallbackEnv = { ...process.env };
  delete noFallbackEnv.SEKAYI_ADOPTION_DATABASE_URL;
  noFallbackEnv.DATABASE_URL = target.href;
  const noFallback = await runRawExecutor([], noFallbackEnv);
  assert.notEqual(noFallback.code, 0);
  assert.match(noFallback.stderr, /DATABASE_URL fallback is disabled/);

  const noMode = await runRawExecutor([], {
    ...process.env,
    SEKAYI_ADOPTION_DATABASE_URL: target.href,
  });
  assert.notEqual(noMode.code, 0);
  assert.match(
    noMode.stderr,
    /only guarded --disposable-test execution is enabled; Production execution is disabled/,
  );
}

async function resetPublicSchema() {
  await client.query("DROP SCHEMA IF EXISTS public CASCADE");
  await client.query("CREATE SCHEMA public AUTHORIZATION CURRENT_USER");
}

async function installBaselineFixture() {
  const sql = await readFile(baselinePath, "utf8");
  await client.query("BEGIN");
  try {
    await client.query(sql);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

async function removeDisputeTables() {
  await client.query(`
    DROP TABLE workers_dispute_entries, workers_dispute_evidence, workers_disputes CASCADE
  `);
}

async function installExpectedDrift() {
  await resetPublicSchema();
  await installBaselineFixture();
  await removeDisputeTables();
}

async function ledgerRows(queryClient = client) {
  const exists = await queryClient.query(
    "SELECT to_regclass('public.sekayi_schema_migrations') IS NOT NULL AS exists",
  );
  if (!exists.rows[0].exists) return [];
  const result = await queryClient.query(`
    SELECT migration_id, checksum, disposition, baseline_id, applied_at
    FROM public.sekayi_schema_migrations
    ORDER BY migration_id
  `);
  return result.rows;
}

async function abruptlyDestroyPostgresClient(clientToDestroy) {
  const connection = clientToDestroy.connection;
  const stream = connection?.stream;
  assert.ok(stream, "node-postgres client must expose its connected stream for fault injection");
  assert.equal(stream.destroyed, false, "fault-injection connection is already destroyed");

  const streamClosed = new Promise((resolveClose) => stream.once("close", resolveClose));
  const connectionEnded = new Promise((resolveEnd) => connection.once("end", resolveEnd));
  stream.destroy();
  await Promise.all([streamClosed, connectionEnded]);
}

async function waitForPostgresBackendExit(monitorClient, identity, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let polls = 0;
  while (Date.now() < deadline) {
    const result = await monitorClient.query(
      `SELECT 1
       FROM pg_stat_activity
       WHERE pid = $1
         AND extract(epoch FROM backend_start)::text = $2
         AND application_name = $3`,
      [identity.pid, identity.backend_start_epoch, identity.application_name],
    );
    polls += 1;
    if (result.rowCount === 0) return polls;
    await new Promise((resolvePoll) => setTimeout(resolvePoll, 25));
  }
  throw new Error(
    `PostgreSQL backend ${identity.pid} (${identity.application_name}) remained in pg_stat_activity after ${timeoutMs}ms and ${polls} polls.`,
  );
}

async function assertMissingAdoptionObjects() {
  const result = await client.query(`
    SELECT to_regclass('public.workers_disputes') AS disputes,
           to_regclass('public.workers_dispute_entries') AS entries,
           to_regclass('public.workers_dispute_evidence') AS evidence,
           to_regclass('public.sekayi_schema_migrations') AS ledger
  `);
  assert.deepEqual(result.rows[0], {
    disputes: null,
    entries: null,
    evidence: null,
    ledger: null,
  });
}

async function testExistingLedgerRefusal() {
  await resetPublicSchema();
  await installBaselineFixture();
  await client.query(`
    CREATE TABLE public.sekayi_schema_migrations (
      migration_id text PRIMARY KEY,
      filename text NOT NULL,
      checksum char(64) NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now(),
      disposition text NOT NULL,
      baseline_id text
    )
  `);
  const result = await runExecutor();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /migration ledger already exists/i);
  assert.equal((await ledgerRows()).length, 0);
  assert.ok((await client.query("SELECT to_regclass('public.workers_disputes') AS name")).rows[0].name);
}

async function testUnexpectedDriftRefusal() {
  await installExpectedDrift();
  await client.query("CREATE TABLE public.adoption_unexpected_probe (id integer)");
  const result = await runExecutor();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Pre-adoption: catalog fingerprint mismatch/);
  await assertMissingAdoptionObjects();
  assert.ok((await client.query(
    "SELECT to_regclass('public.adoption_unexpected_probe') AS name",
  )).rows[0].name);
}

async function testPartialObjectRefusal() {
  await installExpectedDrift();
  await client.query("CREATE TABLE public.workers_disputes (id integer)");
  const result = await runExecutor();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Pre-adoption: catalog fingerprint mismatch/);
  assert.equal((await ledgerRows()).length, 0);
  assert.equal((await client.query(
    "SELECT count(*)::integer AS count FROM information_schema.tables WHERE table_schema='public' AND table_name='workers_dispute_entries'",
  )).rows[0].count, 0);
}

async function testDisputeObjectShapeRefusal() {
  const cases = [
    {
      name: "same-name constraint with a changed definition",
      sql: `CREATE TABLE public.workers_disputes (
        id integer,
        CONSTRAINT workers_disputes_status_check CHECK (id > 0)
      )`,
      expectedTables: 1,
    },
    {
      name: "unexpected index on a partial dispute table",
      sql: `CREATE TABLE public.workers_disputes (id integer);
            CREATE INDEX workers_disputes_unexpected_idx
            ON public.workers_disputes (id)`,
      expectedTables: 1,
    },
    {
      name: "orphan sequence",
      sql: "CREATE SEQUENCE public.workers_disputes_orphan_seq",
      expectedTables: 0,
    },
    {
      name: "sequence with unexpected ownership",
      sql: `CREATE TABLE public.workers_disputes (id integer);
            CREATE SEQUENCE public.workers_disputes_wrong_owner_seq;
            ALTER SEQUENCE public.workers_disputes_wrong_owner_seq
              OWNED BY public.workers_disputes.id`,
      expectedTables: 1,
    },
    {
      name: "foreign key with different delete action",
      sql: `CREATE TABLE public.workers_disputes (id integer, booking_id integer);
            ALTER TABLE public.workers_disputes
              ADD CONSTRAINT workers_disputes_booking_wrong_fk
              FOREIGN KEY (booking_id) REFERENCES public.workers_bookings(id)
              ON DELETE CASCADE`,
      expectedTables: 1,
    },
    {
      name: "unexpected dispute column",
      sql: "CREATE TABLE public.workers_disputes (id integer, unexpected text)",
      expectedTables: 1,
    },
    {
      name: "missing checks on a partial dispute table",
      sql: "CREATE TABLE public.workers_disputes (id integer, status text)",
      expectedTables: 1,
    },
  ];
  for (const testCase of cases) {
    await installExpectedDrift();
    await client.query(testCase.sql);
    const result = await runExecutor();
    assert.notEqual(result.code, 0, `${testCase.name} must refuse adoption`);
    assert.match(result.stderr, /Pre-adoption: catalog fingerprint mismatch/);
    assert.equal((await ledgerRows()).length, 0);
    const disputeTables = await client.query(`
      SELECT count(*)::integer AS count
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name LIKE 'workers_disput%'
    `);
    assert.equal(disputeTables.rows[0].count, testCase.expectedTables);
  }
}

async function testBaselineRollbackAndAmbiguousCommit() {
  await installExpectedDrift();
  const { executeBaselineAdoption } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  const reference = JSON.parse(await readFile(referencePath, "utf8"));
  const targetConfirmation =
    `${target.hostname}:${target.port}/${decodeURIComponent(target.pathname.slice(1))}`;
  await assert.rejects(
    executeBaselineAdoption(client, {
      targetUrl: target.href,
      targetConfirmation,
      migrationsDirectory: migrationDirectory,
      referencePath,
      stageReferencePath,
      beforeCommit: (stage) => {
        if (stage === "baseline-adoption") throw new Error("injected before-commit failure");
      },
    }),
    /injected before-commit failure/,
  );
  await assertMissingAdoptionObjects();

  let throwAfterCommit = true;
  const ambiguousClient = {
    query: async (sql, values) => {
      const result = await client.query(sql, values);
      if (throwAfterCommit && String(sql).trim() === "COMMIT") {
        throwAfterCommit = false;
        throw new Error("injected lost commit acknowledgement");
      }
      return result;
    },
  };
  await assert.rejects(
    executeBaselineAdoption(ambiguousClient, {
      targetUrl: target.href,
      targetConfirmation,
      migrationsDirectory: migrationDirectory,
      referencePath,
      stageReferencePath,
    }),
    (error) =>
      error.name === "AmbiguousCommitOutcomeError" &&
      /read-only catalog and ledger reconciliation/.test(error.message),
  );
  const rows = await ledgerRows();
  assert.equal(rows.length, 3);
  assert.equal(rows.find((row) => row.migration_id === "00000000_sekayi_baseline_v1")?.disposition, "adopted");
  assert.equal(reference.sha256.length, 64);
  assert.ok((await client.query(
    "SELECT count(*)::integer AS count FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1::text[])",
    [expectedDisputes],
  )).rows[0].count === 3);
}

async function testForwardMigrationRollback() {
  await installExpectedDrift();
  const { executeBaselineAdoption } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  const targetConfirmation =
    `${target.hostname}:${target.port}/${decodeURIComponent(target.pathname.slice(1))}`;
  await assert.rejects(
    executeBaselineAdoption(client, {
      targetUrl: target.href,
      targetConfirmation,
      migrationsDirectory: migrationDirectory,
      referencePath,
      stageReferencePath,
      beforeCommit: (stage) => {
        if (stage === "20261222_add_marketplace_owner_credentials") {
          throw new Error("injected Marketplace rollback failure");
        }
      },
    }),
    /injected Marketplace rollback failure/,
  );
  const rows = await ledgerRows();
  assert.equal(rows.length, 3);
  assert.equal(rows.some((row) => row.migration_id === "20261222_add_marketplace_owner_credentials"), false);
  assert.equal((await client.query(`
    SELECT count(*)::integer AS count
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name IN ('buyers','sellers')
      AND column_name IN ('owner_credential_hash','recovery_code_hash')
  `)).rows[0].count, 0);
}

async function testJobsRollback() {
  await installExpectedDrift();
  const { executeBaselineAdoption } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  const targetConfirmation =
    `${target.hostname}:${target.port}/${decodeURIComponent(target.pathname.slice(1))}`;
  await assert.rejects(
    executeBaselineAdoption(client, {
      targetUrl: target.href,
      targetConfirmation,
      migrationsDirectory: migrationDirectory,
      referencePath,
      stageReferencePath,
      beforeCommit: (stage) => {
        if (stage === "20261222_sekayijobs_foundation") {
          throw new Error("injected Jobs rollback failure");
        }
      },
    }),
    /injected Jobs rollback failure/,
  );
  const rows = await ledgerRows();
  assert.equal(rows.some((row) => row.migration_id === "20261222_add_marketplace_owner_credentials"), true);
  assert.equal(rows.some((row) => row.migration_id === "20261222_sekayijobs_foundation"), false);
  assert.equal((await client.query(`
    SELECT count(*)::integer AS count
    FROM information_schema.tables
    WHERE table_schema='public' AND table_name LIKE 'jobs_%'
  `)).rows[0].count, 0);
  const { recoverJobsMigration } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  const resumed = await recoverJobsMigration(client, continuationOptions());
  assert.equal(resumed.applied, "20261222_sekayijobs_foundation");
  assert.equal(resumed.completed, true);
  assert.equal(resumed.recoveryStatus, "jobs-applied");
  assert.equal((await ledgerRows()).length, 5);
}

function continuationOptions() {
  return {
    targetUrl: target.href,
    targetConfirmation:
      `${target.hostname}:${target.port}/${decodeURIComponent(target.pathname.slice(1))}`,
    migrationsDirectory: migrationDirectory,
    referencePath,
    stageReferencePath,
  };
}

async function leaveMarketplaceStage() {
  await leaveBaselineAdoptedOnly();
  const {
    executeAdoptionContinuation,
    inspectAdoptionContinuation,
  } = await import("../src/migrations/adoption-executor.mjs");
  const baselinePlan = await inspectAdoptionContinuation(
    client,
    continuationOptions(),
  );
  assert.equal(baselinePlan.stage, "baseline");
  const marketplace = await executeAdoptionContinuation(client, {
    ...continuationOptions(),
    expectedStateToken: baselinePlan.stateToken,
  });
  assert.equal(marketplace.applied, "20261222_add_marketplace_owner_credentials");
  const plan = await inspectAdoptionContinuation(client, continuationOptions());
  assert.equal(plan.stage, "marketplace");
  assert.equal(plan.nextMigration, "20261222_sekayijobs_foundation");
  return { plan, prefixRows: await ledgerRows() };
}

async function leaveBaselineAdoptedOnly() {
  await installExpectedDrift();
  const { executeBaselineAdoption } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  await assert.rejects(
    executeBaselineAdoption(client, {
      ...continuationOptions(),
      beforeCommit: (stage) => {
        if (stage === "20261222_add_marketplace_owner_credentials") {
          throw new Error("injected interruption after baseline commit");
        }
      },
    }),
    /injected interruption after baseline commit/,
  );
  assert.equal((await ledgerRows()).length, 3);
}

async function testContinuationFromBaselineAndMarketplace() {
  await leaveBaselineAdoptedOnly();
  const {
    executeAdoptionContinuation,
    inspectAdoptionContinuation,
  } = await import("../src/migrations/adoption-executor.mjs");

  const plan = await inspectAdoptionContinuation(client, continuationOptions());
  assert.equal(plan.stage, "baseline");
  assert.equal(plan.nextMigration, "20261222_add_marketplace_owner_credentials");
  assert.match(plan.stateToken, /^[a-f0-9]{64}$/);
  const marketplace = await executeAdoptionContinuation(client, {
    ...continuationOptions(),
    expectedStateToken: plan.stateToken,
  });
  assert.equal(marketplace.applied, "20261222_add_marketplace_owner_credentials");
  assert.equal(marketplace.stage, "marketplace");
  assert.equal(marketplace.nextMigration, "20261222_sekayijobs_foundation");
  assert.equal((await ledgerRows()).length, 4);

  const nextPlan = await inspectAdoptionContinuation(client, continuationOptions());
  const jobs = await executeAdoptionContinuation(client, {
    ...continuationOptions(),
    expectedStateToken: nextPlan.stateToken,
  });
  assert.equal(jobs.applied, "20261222_sekayijobs_foundation");
  assert.equal(jobs.stage, "jobs");
  assert.equal(jobs.completed, true);
  assert.equal((await ledgerRows()).length, 5);
}

async function testContinuationRefusesStaleStateAndSerializesCallers() {
  await leaveBaselineAdoptedOnly();
  const {
    executeAdoptionContinuation,
    inspectAdoptionContinuation,
  } = await import("../src/migrations/adoption-executor.mjs");
  const plan = await inspectAdoptionContinuation(client, continuationOptions());
  const first = new pg.Client({
    connectionString: target.href,
    application_name: "sekayi-continuation-race-first",
  });
  const second = new pg.Client({
    connectionString: target.href,
    application_name: "sekayi-continuation-race-second",
  });
  await Promise.all([first.connect(), second.connect()]);
  try {
    const outcomes = await Promise.allSettled([
      executeAdoptionContinuation(first, {
        ...continuationOptions(),
        expectedStateToken: plan.stateToken,
      }),
      executeAdoptionContinuation(second, {
        ...continuationOptions(),
        expectedStateToken: plan.stateToken,
      }),
    ]);
    assert.equal(outcomes.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal(outcomes.filter(({ status }) => status === "rejected").length, 1);
    const rejected = outcomes.find(({ status }) => status === "rejected");
    assert.match(rejected.reason.message, /state changed after inspection/);
    assert.equal((await ledgerRows()).length, 4);
  } finally {
    await Promise.all([first.end(), second.end()]);
  }
}

async function testContinuationAmbiguousCommitRequiresFreshInspection() {
  await leaveBaselineAdoptedOnly();
  const {
    executeAdoptionContinuation,
    inspectAdoptionContinuation,
  } = await import("../src/migrations/adoption-executor.mjs");
  const plan = await inspectAdoptionContinuation(client, continuationOptions());

  const committedOutcomeClient = new pg.Client({
    connectionString: target.href,
    connectionTimeoutMillis: 5_000,
    application_name: "sekayi-continuation-ambiguous-committed",
  });
  await committedOutcomeClient.connect();
  let committedOutcomeCommitCount = 0;
  let writeCommitApplied = false;
  const committedOutcomeProxy = {
    query: async (sql, values) => {
      if (String(sql).trim() === "COMMIT") {
        committedOutcomeCommitCount += 1;
        const result = await committedOutcomeClient.query(sql, values);
        if (committedOutcomeCommitCount === 2) {
          writeCommitApplied = true;
          throw new Error("injected write-commit acknowledgement loss");
        }
        return result;
      }
      return committedOutcomeClient.query(sql, values);
    },
  };
  try {
    await assert.rejects(
      executeAdoptionContinuation(committedOutcomeProxy, {
        ...continuationOptions(),
        expectedStateToken: plan.stateToken,
      }),
      (error) =>
        error.name === "AmbiguousCommitOutcomeError" &&
        /read-only catalog and ledger reconciliation/.test(error.message),
    );
  } finally {
    await committedOutcomeClient.end();
  }
  assert.equal(committedOutcomeCommitCount, 2);
  assert.equal(writeCommitApplied, true);

  const committedReconciliationClient = new pg.Client({
    connectionString: target.href,
    connectionTimeoutMillis: 5_000,
    application_name: "sekayi-continuation-reconcile-committed",
  });
  await committedReconciliationClient.connect();
  try {
    const committedState = await inspectAdoptionContinuation(
      committedReconciliationClient,
      continuationOptions(),
    );
    assert.equal(committedState.stage, "marketplace");
    assert.equal(committedState.nextMigration, "20261222_sekayijobs_foundation");
    const committedRows = await ledgerRows(committedReconciliationClient);
    assert.equal(committedRows.length, 4);
    assert.equal(
      committedRows.filter(({ migration_id }) =>
        migration_id === "20261222_add_marketplace_owner_credentials").length,
      1,
    );
    assert.equal(
      committedRows.some(({ migration_id }) =>
        migration_id === "20261222_sekayijobs_foundation"),
      false,
    );
    await assert.rejects(
      executeAdoptionContinuation(committedReconciliationClient, {
        ...continuationOptions(),
        expectedStateToken: plan.stateToken,
      }),
      /state changed after inspection/,
    );
    const afterStaleToken = await inspectAdoptionContinuation(
      committedReconciliationClient,
      continuationOptions(),
    );
    assert.equal(afterStaleToken.stage, "marketplace");
    assert.equal((await ledgerRows(committedReconciliationClient)).length, 4);
  } finally {
    await committedReconciliationClient.end();
  }

  await leaveBaselineAdoptedOnly();
  const uncommittedPlan = await inspectAdoptionContinuation(client, continuationOptions());
  const uncommittedOutcomeClient = new pg.Client({
    connectionString: target.href,
    connectionTimeoutMillis: 5_000,
    application_name: "sekayi-continuation-ambiguous-uncommitted",
  });
  await uncommittedOutcomeClient.connect();
  const backendResult = await uncommittedOutcomeClient.query(`
    SELECT pid,
           extract(epoch FROM backend_start)::text AS backend_start_epoch,
           application_name
    FROM pg_stat_activity
    WHERE pid = pg_backend_pid()
  `);
  assert.equal(backendResult.rowCount, 1);
  const backendIdentity = backendResult.rows[0];
  const connectionErrors = [];
  uncommittedOutcomeClient.on("error", (error) => connectionErrors.push(error));
  let uncommittedOutcomeCommitCount = 0;
  let writeCommitIntercepted = false;
  const uncommittedOutcomeProxy = {
    query: async (sql, values) => {
      if (String(sql).trim() === "COMMIT") {
        uncommittedOutcomeCommitCount += 1;
        if (uncommittedOutcomeCommitCount === 2) {
          writeCommitIntercepted = true;
          await abruptlyDestroyPostgresClient(uncommittedOutcomeClient);
          const connectionError = connectionErrors.find((error) =>
            /Connection terminated unexpectedly/.test(error.message));
          assert.ok(
            connectionError,
            "node-postgres did not report the abrupt connection loss",
          );
          throw connectionError;
        }
      }
      return uncommittedOutcomeClient.query(sql, values);
    },
  };
  try {
    await assert.rejects(
      executeAdoptionContinuation(uncommittedOutcomeProxy, {
        ...continuationOptions(),
        expectedStateToken: uncommittedPlan.stateToken,
      }),
      (error) =>
        error.name === "AmbiguousCommitOutcomeError" &&
        /read-only catalog and ledger reconciliation/.test(error.message),
    );
  } finally {
    await uncommittedOutcomeClient.end();
  }
  assert.equal(uncommittedOutcomeCommitCount, 2);
  assert.equal(writeCommitIntercepted, true);

  const backendMonitorClient = new pg.Client({
    connectionString: target.href,
    connectionTimeoutMillis: 5_000,
    query_timeout: 1_000,
    application_name: "sekayi-continuation-monitor-uncommitted",
  });
  await backendMonitorClient.connect();
  try {
    const terminatedBackends = await waitForPostgresBackendExit(
      backendMonitorClient,
      backendIdentity,
    );
    assert.ok(terminatedBackends > 0);
  } finally {
    await backendMonitorClient.end();
  }

  const uncommittedReconciliationClient = new pg.Client({
    connectionString: target.href,
    connectionTimeoutMillis: 5_000,
    application_name: "sekayi-continuation-reconcile-uncommitted",
  });
  await uncommittedReconciliationClient.connect();
  try {
    const uncommittedState = await inspectAdoptionContinuation(
      uncommittedReconciliationClient,
      continuationOptions(),
    );
    assert.equal(uncommittedState.stage, "baseline");
    assert.equal(
      uncommittedState.nextMigration,
      "20261222_add_marketplace_owner_credentials",
    );
    const reconciledRows = await ledgerRows(uncommittedReconciliationClient);
    assert.equal(reconciledRows.length, 3);
    assert.equal(
      reconciledRows.some(({ migration_id }) =>
        migration_id === "20261222_add_marketplace_owner_credentials"),
      false,
    );
    assert.equal(
      uncommittedState.stateToken,
      uncommittedPlan.stateToken,
      "a rollback leaves the deterministic state token unchanged",
    );

    const resumed = await executeAdoptionContinuation(uncommittedReconciliationClient, {
      ...continuationOptions(),
      expectedStateToken: uncommittedState.stateToken,
    });
    assert.equal(resumed.applied, "20261222_add_marketplace_owner_credentials");
    assert.equal(resumed.stage, "marketplace");
    assert.equal(resumed.nextMigration, "20261222_sekayijobs_foundation");
    const resumedRows = await ledgerRows(uncommittedReconciliationClient);
    assert.equal(resumedRows.length, 4);
    assert.equal(
      resumedRows.filter(({ migration_id }) =>
        migration_id === "20261222_add_marketplace_owner_credentials").length,
      1,
    );
  } finally {
    await uncommittedReconciliationClient.end();
  }
}

async function testJobsOnlyRecoveryRefusesUnsafeStatesAndIsIdempotent() {
  const { recoverJobsMigration } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  await leaveBaselineAdoptedOnly();
  await assert.rejects(
    recoverJobsMigration(client, continuationOptions()),
    /verified Marketplace stage/,
  );
  assert.equal((await ledgerRows()).length, 3);

  const { prefixRows } = await leaveMarketplaceStage();
  await client.query(
    "CREATE TABLE public.jobs_employer_profiles (id integer)",
  );
  await assert.rejects(
    recoverJobsMigration(client, continuationOptions()),
    /Continuation Marketplace stage: full catalog fingerprint differs/,
  );
  await client.query("DROP TABLE public.jobs_employer_profiles");

  const recovered = await recoverJobsMigration(client, continuationOptions());
  assert.equal(recovered.recoveryStatus, "jobs-applied");
  assert.equal(recovered.applied, "20261222_sekayijobs_foundation");
  assert.equal(recovered.completed, true);
  const recoveredRows = await ledgerRows();
  assert.deepEqual(recoveredRows.slice(0, 4), prefixRows);
  assert.equal(
    recoveredRows.filter((row) =>
      row.migration_id === "20261222_sekayijobs_foundation").length,
    1,
  );

  const repeated = await recoverJobsMigration(client, continuationOptions());
  assert.equal(repeated.recoveryStatus, "already-complete");
  assert.equal(repeated.applied, null);
  assert.equal((await ledgerRows()).length, 5);

  await leaveMarketplaceStage();
  const { migrations } = await import("../src/migrations/manifest.mjs")
    .then(({ loadAndValidateManifest }) =>
      loadAndValidateManifest(migrationDirectory));
  const jobs = migrations.find(
    ({ id }) => id === "20261222_sekayijobs_foundation",
  );
  await client.query(`
    INSERT INTO public.sekayi_schema_migrations
      (migration_id, filename, checksum, disposition, baseline_id)
    VALUES ($1, $2, repeat('0', 64), 'applied', NULL)
  `, [jobs.id, jobs.file]);
  await assert.rejects(
    recoverJobsMigration(client, continuationOptions()),
    /checksum does not match manifest/,
  );
  assert.equal((await ledgerRows()).length, 5);
}

async function testJobsOnlyRecoveryReconcilesAmbiguousCommit() {
  const { executeAdoptionContinuation, recoverJobsMigration } = await import(
    "../src/migrations/adoption-executor.mjs"
  );

  for (const outcome of ["committed", "uncommitted"]) {
    const { plan, prefixRows } = await leaveMarketplaceStage();
    const uncertainClient = new pg.Client({
      connectionString: target.href,
      connectionTimeoutMillis: 5_000,
      application_name: `sekayi-jobs-recovery-${outcome}`,
    });
    await uncertainClient.connect();
    let backendIdentity = null;
    const connectionErrors = [];
    let commitCount = 0;
    let writeCommitReachedServer = false;
    const uncertainClientProxy = {
      query: async (sql, values) => {
        if (String(sql).trim() === "COMMIT") {
          commitCount += 1;
          if (commitCount === 2 && outcome === "uncommitted") {
            await abruptlyDestroyPostgresClient(uncertainClient);
            const connectionError = connectionErrors.find((error) =>
              /Connection terminated unexpectedly/.test(error.message));
            assert.ok(connectionError);
            throw connectionError;
          }
          const result = await uncertainClient.query(sql, values);
          if (commitCount === 2) {
            writeCommitReachedServer = true;
            if (outcome === "committed") {
              throw new Error("injected lost Jobs COMMIT acknowledgement");
            }
          }
          return result;
        }
        return uncertainClient.query(sql, values);
      },
    };

    try {
      if (outcome === "uncommitted") {
        const identity = await uncertainClient.query(`
          SELECT pid,
                 extract(epoch FROM backend_start)::text AS backend_start_epoch,
                 application_name
          FROM pg_stat_activity
          WHERE pid = pg_backend_pid()
        `);
        assert.equal(identity.rowCount, 1);
        backendIdentity = identity.rows[0];
        uncertainClient.on("error", (error) => connectionErrors.push(error));
      }
      await assert.rejects(
        executeAdoptionContinuation(uncertainClientProxy, {
          ...continuationOptions(),
          expectedStateToken: plan.stateToken,
        }),
        (error) =>
          error.name === "AmbiguousCommitOutcomeError" &&
          /read-only catalog and ledger reconciliation/.test(error.message),
      );
    } finally {
      await uncertainClient.end().catch(() => {});
    }
    assert.equal(commitCount, 2);
    assert.equal(writeCommitReachedServer, outcome === "committed");

    if (outcome === "uncommitted") {
      const monitor = new pg.Client({
        connectionString: target.href,
        connectionTimeoutMillis: 5_000,
        query_timeout: 1_000,
        application_name: "sekayi-jobs-recovery-backend-monitor",
      });
      await monitor.connect();
      try {
        assert.ok(await waitForPostgresBackendExit(monitor, backendIdentity));
      } finally {
        await monitor.end();
      }
    }

    const reconciliationClient = new pg.Client({
      connectionString: target.href,
      connectionTimeoutMillis: 5_000,
      application_name: `sekayi-jobs-recovery-reconcile-${outcome}`,
    });
    await reconciliationClient.connect();
    try {
      const recovered = await recoverJobsMigration(
        reconciliationClient,
        continuationOptions(),
      );
      if (outcome === "committed") {
        assert.equal(recovered.recoveryStatus, "already-complete");
        assert.equal(recovered.applied, null);
      } else {
        assert.equal(recovered.recoveryStatus, "jobs-applied");
        assert.equal(recovered.applied, "20261222_sekayijobs_foundation");
      }
      assert.equal(recovered.stage, "jobs");
      assert.equal(recovered.completed, true);
      const rows = await ledgerRows(reconciliationClient);
      assert.deepEqual(rows.slice(0, 4), prefixRows);
      assert.equal(
        rows.filter((row) =>
          row.migration_id === "20261222_sekayijobs_foundation").length,
        1,
      );
      const repeated = await recoverJobsMigration(
        reconciliationClient,
        continuationOptions(),
      );
      assert.equal(repeated.recoveryStatus, "already-complete");
      assert.equal((await ledgerRows(reconciliationClient)).length, 5);
    } finally {
      await reconciliationClient.end();
    }
  }
}

async function testContinuationNoOpForVerifiedCompleteLedger() {
  await installExpectedDrift();
  const { executeBaselineAdoption } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  await executeBaselineAdoption(client, continuationOptions());
  const {
    executeAdoptionContinuation,
    inspectAdoptionContinuation,
  } = await import("../src/migrations/adoption-executor.mjs");
  const plan = await inspectAdoptionContinuation(client, continuationOptions());
  assert.equal(plan.stage, "jobs");
  assert.equal(plan.nextMigration, null);
  const result = await executeAdoptionContinuation(client, {
    ...continuationOptions(),
    expectedStateToken: plan.stateToken,
  });
  assert.equal(result.applied, null);
  assert.equal(result.completed, true);
  assert.equal((await ledgerRows()).length, 5);
}

async function testContinuationRejectsLedgerAndSchemaDrift() {
  const { inspectAdoptionContinuation } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  const { migrations } = await import("../src/migrations/manifest.mjs")
    .then(({ loadAndValidateManifest }) => loadAndValidateManifest(migrationDirectory));
  const marketplace = migrations.find(
    ({ id }) => id === "20261222_add_marketplace_owner_credentials",
  );
  const jobs = migrations.find(
    ({ id }) => id === "20261222_sekayijobs_foundation",
  );
  const inspect = () => inspectAdoptionContinuation(client, continuationOptions());

  await leaveBaselineAdoptedOnly();
  await client.query("DROP TABLE public.sekayi_schema_migrations");
  await assert.rejects(inspect(), /existing Sekayi migration ledger/);

  await leaveBaselineAdoptedOnly();
  await client.query(`
    DELETE FROM public.sekayi_schema_migrations
    WHERE migration_id = '20261115_add_products_bulk_import_key'
  `);
  await assert.rejects(inspect(), /missing baseline-inclusion ledger record/);

  await leaveBaselineAdoptedOnly();
  await client.query(`
    UPDATE public.sekayi_schema_migrations
    SET checksum = repeat('0', 64)
    WHERE migration_id = '20261218_workers_disputes'
  `);
  await assert.rejects(inspect(), /checksum does not match manifest/);

  await leaveBaselineAdoptedOnly();
  await client.query(`
    UPDATE public.sekayi_schema_migrations
    SET baseline_id = '20261115_add_products_bulk_import_key'
    WHERE migration_id = '20261218_workers_disputes'
  `);
  await assert.rejects(inspect(), /baseline relationship does not match manifest/);

  await leaveBaselineAdoptedOnly();
  await client.query(`
    INSERT INTO public.sekayi_schema_migrations
      (migration_id, filename, checksum, disposition, baseline_id)
    VALUES ('20260101_unexpected', '20260101_unexpected.sql', repeat('a', 64), 'applied', NULL)
  `);
  await assert.rejects(inspect(), /unknown ledger migration ID|unexpected rows/);

  await leaveBaselineAdoptedOnly();
  await client.query(`
    INSERT INTO public.sekayi_schema_migrations
      (migration_id, filename, checksum, disposition, baseline_id)
    VALUES ($1, $2, $3, 'applied', NULL)
  `, [marketplace.id, marketplace.file, marketplace.sha256]);
  await assert.rejects(inspect(), /Marketplace owner-credential columns/);

  await leaveBaselineAdoptedOnly();
  await client.query(`
    INSERT INTO public.sekayi_schema_migrations
      (migration_id, filename, checksum, disposition, baseline_id)
    VALUES ($1, $2, $3, 'applied', NULL)
  `, [jobs.id, jobs.file, jobs.sha256]);
  await assert.rejects(inspect(), /prerequisite|before Marketplace ownership/);

  await leaveBaselineAdoptedOnly();
  await client.query("ALTER TABLE public.buyers ADD COLUMN owner_credential_hash text");
  await assert.rejects(inspect(), /Continuation baseline: catalog fingerprint mismatch/);

  await leaveBaselineAdoptedOnly();
  const baselinePlan = await inspect();
  const { executeAdoptionContinuation } = await import(
    "../src/migrations/adoption-executor.mjs"
  );
  await executeAdoptionContinuation(client, {
    ...continuationOptions(),
    expectedStateToken: baselinePlan.stateToken,
  });
  await client.query("CREATE TABLE public.jobs_employer_profiles (id integer)");
  await assert.rejects(inspect(), /Continuation Marketplace stage: full catalog fingerprint differs from the reviewed PostgreSQL 16 stage reference/);

  await leaveBaselineAdoptedOnly();
  const marketplacePlan = await inspect();
  await executeAdoptionContinuation(client, {
    ...continuationOptions(),
    expectedStateToken: marketplacePlan.stateToken,
  });
  await client.query(`
    INSERT INTO public.sekayi_schema_migrations
      (migration_id, filename, checksum, disposition, baseline_id)
    VALUES ($1, $2, $3, 'applied', NULL)
  `, [jobs.id, jobs.file, jobs.sha256]);
  await assert.rejects(inspect(), /Jobs tables do not match/);
}

async function testConcurrentSuccessAndRepeatRefusal() {
  await installExpectedDrift();
  const parallel = await Promise.all([runExecutor(), runExecutor()]);
  assert.equal(parallel.filter(({ code }) => code === 0).length, 1);
  assert.equal(parallel.filter(({ code }) => code !== 0).length, 1);
  assert.match(
    parallel.find(({ code }) => code === 0).stdout,
    /completed=20261222_add_marketplace_owner_credentials,20261222_sekayijobs_foundation/,
  );
  assert.match(
    parallel.find(({ code }) => code !== 0).stderr,
    /migration ledger already exists/i,
  );

  const rows = await ledgerRows();
  assert.equal(rows.length, 5);
  assert.equal(rows.find((row) => row.migration_id === "00000000_sekayi_baseline_v1")?.disposition, "adopted");
  for (const id of [
    "20261115_add_products_bulk_import_key",
    "20261218_workers_disputes",
  ]) {
    const row = rows.find((entry) => entry.migration_id === id);
    assert.equal(row?.disposition, "included_in_baseline");
    assert.equal(row?.baseline_id, "00000000_sekayi_baseline_v1");
  }
  const marketplace = rows.find((row) => row.migration_id === "20261222_add_marketplace_owner_credentials");
  const jobs = rows.find((row) => row.migration_id === "20261222_sekayijobs_foundation");
  assert.equal(marketplace?.disposition, "applied");
  assert.equal(jobs?.disposition, "applied");
  assert.ok(marketplace.applied_at <= jobs.applied_at);

  const repeated = await runExecutor();
  assert.notEqual(repeated.code, 0);
  assert.match(repeated.stderr, /migration ledger already exists/i);
  assert.equal((await ledgerRows()).length, 5);
}

await client.connect();
try {
  const identity = await client.query(`
    SELECT current_database() AS database_name,
           current_setting('server_version_num')::integer AS version_num,
           inet_server_port() AS server_port,
           pg_is_in_recovery() AS in_recovery
  `);
  assert.equal(identity.rows[0].database_name, decodeURIComponent(target.pathname.slice(1)));
  assert.equal(Math.floor(identity.rows[0].version_num / 10_000), 16);
  assert.equal(identity.rows[0].server_port, 5432);
  assert.equal(identity.rows[0].in_recovery, false);

  await testCommandGuards();
  await testExistingLedgerRefusal();
  await testUnexpectedDriftRefusal();
  await testPartialObjectRefusal();
  await testDisputeObjectShapeRefusal();
  await testBaselineRollbackAndAmbiguousCommit();
  await testForwardMigrationRollback();
  await testJobsRollback();
  await testContinuationFromBaselineAndMarketplace();
  await testContinuationRefusesStaleStateAndSerializesCallers();
  await testContinuationAmbiguousCommitRequiresFreshInspection();
  await testJobsOnlyRecoveryRefusesUnsafeStatesAndIsIdempotent();
  await testJobsOnlyRecoveryReconcilesAmbiguousCommit();
  await testContinuationNoOpForVerifiedCompleteLedger();
  await testContinuationRejectsLedgerAndSchemaDrift();
  await testConcurrentSuccessAndRepeatRefusal();
  console.log("PostgreSQL adoption integration passed: target guards, exact baseline drift, partial/unexpected-object refusal, atomic adoption and migration rollback, Jobs-only recovery, fresh ambiguous-commit reconciliation, state-token continuation, concurrent refusal, repeat refusal, and Marketplace-before-Jobs order.");
} finally {
  await resetPublicSchema();
  await client.end();
}
