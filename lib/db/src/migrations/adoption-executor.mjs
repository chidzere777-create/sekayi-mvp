import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadAndValidateManifest } from "./manifest.mjs";
import { validateLedgerState } from "./ledger-state.mjs";
import {
  collectSchemaMetadata,
} from "./catalog-metadata.mjs";
import { fingerprintSchemaMetadata } from "./schema-fingerprint.mjs";
import {
  buildSchemaVerificationMetadata,
  compareSchemaVerification,
  fingerprintStructuralMetadata,
  normalizeReviewedOrdinals,
} from "./schema-verification.mjs";
import { buildBaselineAdoptionPlan } from "./adoption-plan.mjs";

const LEDGER_TABLE = "public.sekayi_schema_migrations";
const ADVISORY_LOCK_KEY = "73514732026";
const BASELINE_ID = "00000000_sekayi_baseline_v1";
const INCLUDED_IDS = [
  "20261115_add_products_bulk_import_key",
  "20261218_workers_disputes",
];
const FORWARD_ORDER = [
  "20261222_add_marketplace_owner_credentials",
  "20261222_sekayijobs_foundation",
];
const EXPECTED_CHECKSUMS = new Map([
  ["00000000_sekayi_baseline_v1", "b13367bf810eabb764a65ceb027044507c055f09b316409e4e74ca1c22e7cf00"],
  ["20261115_add_products_bulk_import_key", "49b65b1c7df0773695f46c257ff5bc9ec1e1506e6d7a4beb378bac042447026c"],
  ["20261218_workers_disputes", "79e31a5f449f0950a68cce4c0ae6024c27e8e93feeac3fae639e0d37b3da614a"],
  ["20261222_add_marketplace_owner_credentials", "64a59c9c318730abde4f82bb70bc228027ce833325694b8ae1242dbb4a109dd1"],
  ["20261222_sekayijobs_foundation", "3eacf39e22d1a7ce24db3e3673c5c49710badeecde83f3247ccc5a12d81cbe07"],
]);
const DISPUTE_TABLES = [
  "workers_disputes",
  "workers_dispute_entries",
  "workers_dispute_evidence",
];
const DISPUTE_FOREIGN_KEYS = [
  "workers_dispute_entries_dispute_id_workers_disputes_id_fk",
  "workers_dispute_entries_actor_account_id_sekayi_accounts_id_fk",
  "workers_dispute_evidence_dispute_id_workers_disputes_id_fk",
  "workers_dispute_evidence_uploader_account_id_sekayi_accounts_id_fk",
  "workers_disputes_booking_id_workers_bookings_id_fk",
  "workers_disputes_opened_by_account_id_sekayi_accounts_id_fk",
];
const DISPUTE_INDEXES = [
  "workers_dispute_entries_dispute_created_idx",
  "workers_dispute_evidence_dispute_idx",
  "workers_disputes_opener_idempotency_unique",
  "workers_disputes_status_updated_idx",
  "workers_disputes_admin_assignee_idx",
];
const MARKETPLACE_INDEXES = [
  "buyers_owner_credential_hash_unique",
  "buyers_recovery_code_hash_unique",
  "sellers_owner_credential_hash_unique",
  "sellers_recovery_code_hash_unique",
];
const JOBS_TABLES = [
  "jobs_application_status_history",
  "jobs_applications",
  "jobs_audit_events",
  "jobs_candidate_profiles",
  "jobs_categories",
  "jobs_employer_profiles",
  "jobs_notifications",
  "jobs_vacancies",
  "jobs_vacancy_moderation_events",
];
const JOBS_INDEXES = [
  "jobs_vacancies_public_idx",
  "jobs_vacancies_employer_idx",
  "jobs_applications_vacancy_idx",
  "jobs_application_history_idx",
  "jobs_moderation_vacancy_idx",
  "jobs_notifications_account_idx",
  "jobs_audit_subject_idx",
];

function fail(message) {
  throw new Error(message);
}

function migrationShape(migrations) {
  return migrations.map(({ id, sha256, kind, requires, includes }) => ({
    id,
    sha256,
    kind,
    requires,
    includes,
  }));
}

function normalizedLedgerRows(rows) {
  return rows.map((row) => ({
    migrationId: row.migration_id,
    checksum: row.checksum,
    disposition: row.disposition,
    ...(row.baseline_id ? { baselineId: row.baseline_id } : {}),
  }));
}

function validateLedger(migrations, rows) {
  const result = validateLedgerState({
    migrations: migrationShape(migrations),
    ledgerEntries: normalizedLedgerRows(rows),
  });
  if (result.issues.length) {
    fail(`Adoption ledger is inconsistent: ${result.issues.join(" ")}`);
  }
  return result;
}

async function readLedger(client) {
  const exists = await client.query(
    "SELECT to_regclass($1) IS NOT NULL AS exists",
    [LEDGER_TABLE],
  );
  if (!exists.rows[0]?.exists) return null;
  const result = await client.query(`
    SELECT migration_id, filename, checksum, disposition, baseline_id
    FROM ${LEDGER_TABLE}
    ORDER BY migration_id
  `);
  return result.rows;
}

async function loadInputs(migrationsDirectory, referencePath, stageReferencePath) {
  const { migrations, issues } = await loadAndValidateManifest(migrationsDirectory);
  if (issues.length) fail(`Migration manifest validation failed: ${issues.join(" ")}`);
  const baseline = migrations.find(({ id }) => id === BASELINE_ID);
  if (!baseline || baseline.kind !== "baseline") {
    fail("The verified D1E baseline is missing from the migration manifest.");
  }
  for (const [id, expectedChecksum] of EXPECTED_CHECKSUMS) {
    const migration = migrations.find((entry) => entry.id === id);
    if (!migration || migration.sha256 !== expectedChecksum) {
      fail(`${id}: manifest checksum differs from the accepted migration checksum.`);
    }
  }
  if (
    baseline.includes.length !== INCLUDED_IDS.length ||
    INCLUDED_IDS.some((id, index) => baseline.includes[index] !== id)
  ) {
    fail("The D1E baseline inclusion history differs from the approved adoption plan.");
  }
  for (const id of FORWARD_ORDER) {
    const migration = migrations.find((entry) => entry.id === id);
    if (
      !migration ||
      migration.kind !== "migration" ||
      !migration.transactional ||
      migration.transactionOwner !== "runner" ||
      !migration.requires.includes(BASELINE_ID)
    ) {
      fail(`${id}: expected runner-owned transactional migration is missing or invalid.`);
    }
  }
  if (
    migrations.findIndex(({ id }) => id === FORWARD_ORDER[0]) >=
    migrations.findIndex(({ id }) => id === FORWARD_ORDER[1])
  ) {
    fail("Marketplace ownership must precede SekayiJobs in the manifest.");
  }
  const reference = JSON.parse(await readFile(referencePath, "utf8"));
  const referenceFingerprint = fingerprintSchemaMetadata(reference.metadata);
  if (
    reference.formatVersion !== 1 ||
    reference.migrationBaselineSha256 !== baseline.sha256 ||
    !referenceFingerprint.sha256 ||
    referenceFingerprint.sha256 !== reference.sha256
  ) {
    fail("D1E fingerprint reference is invalid or detached from the canonical baseline checksum.");
  }
  const stageReferences = JSON.parse(await readFile(stageReferencePath, "utf8"));
  if (
    stageReferences?.formatVersion !== 1 ||
    stageReferences?.postgresMajorVersion !== 16 ||
    stageReferences?.baselineSha256 !== baseline.sha256 ||
    stageReferences?.migrationSha256?.[FORWARD_ORDER[0]] !==
      migrations.find(({ id }) => id === FORWARD_ORDER[0])?.sha256 ||
    stageReferences?.migrationSha256?.[FORWARD_ORDER[1]] !==
      migrations.find(({ id }) => id === FORWARD_ORDER[1])?.sha256 ||
    !/^[a-f0-9]{64}$/.test(stageReferences?.fingerprints?.marketplace ?? "") ||
    !/^[a-f0-9]{64}$/.test(stageReferences?.fingerprints?.jobs ?? "")
  ) {
    fail("Post-migration fingerprint references are missing, malformed, or detached from accepted checksums.");
  }
  const structuralReference = buildSchemaVerificationMetadata(reference.metadata);
  if (structuralReference.issues.length) {
    fail(`D1E structural reference is invalid: ${structuralReference.issues.join(" ")}`);
  }
  const structuralSha256 = fingerprintStructuralMetadata(
    structuralReference.structuralMetadata,
  ).sha256;
  return {
    migrations,
    baseline,
    reference,
    stageReferences,
    structuralReference,
    structuralSha256,
  };
}

function preAdoptionSchema(referenceMetadata) {
  const expected = structuredClone(referenceMetadata);
  const publicSchema = expected.schemas.find(({ name }) => name === "public");
  if (!publicSchema) fail("D1E reference does not contain the public schema.");
  for (const name of DISPUTE_TABLES) {
    if (!publicSchema.tables.some((table) => table.name === name)) {
      fail(`D1E reference is missing the required dispute table ${name}.`);
    }
  }
  publicSchema.tables = publicSchema.tables.filter(
    ({ name }) => !DISPUTE_TABLES.includes(name),
  );
  expected.sequences = expected.sequences.filter(
    (sequence) => !DISPUTE_TABLES.includes(sequence.ownedBy?.table),
  );
  return expected;
}

function statementName(statement, expression) {
  return statement.match(expression)?.[1] ?? null;
}

function extractDisputeStatements(sql) {
  const statements = sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
  const selected = statements.filter((statement) =>
    /^(?:CREATE TABLE "workers_disputes"|CREATE TABLE "workers_dispute_entries"|CREATE TABLE "workers_dispute_evidence"|ALTER TABLE "workers_disputes?"|ALTER TABLE "workers_dispute_entries"|ALTER TABLE "workers_dispute_evidence"|CREATE (?:UNIQUE )?INDEX "workers_dispute)/.test(statement),
  );
  const tables = selected
    .map((statement) => statementName(statement, /^CREATE TABLE "([^"]+)"/))
    .filter(Boolean)
    .sort();
  const foreignKeys = selected
    .map((statement) => statementName(statement, /ADD CONSTRAINT "([^"]+)" FOREIGN KEY/))
    .filter(Boolean)
    .sort();
  const indexes = selected
    .map((statement) => statementName(statement, /^CREATE (?:UNIQUE )?INDEX "([^"]+)"/))
    .filter(Boolean)
    .sort();
  if (
    JSON.stringify(tables) !== JSON.stringify([...DISPUTE_TABLES].sort()) ||
    JSON.stringify(foreignKeys) !== JSON.stringify([...DISPUTE_FOREIGN_KEYS].sort()) ||
    JSON.stringify(indexes) !== JSON.stringify([...DISPUTE_INDEXES].sort())
  ) {
    fail("D1E baseline dispute DDL did not match the reviewed table, foreign-key, and index set.");
  }
  return selected;
}

async function verifyIdentity(client, targetUrl) {
  const target = new URL(targetUrl);
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    !target.pathname.slice(1) ||
    target.search ||
    target.hash
  ) {
    fail("Adoption requires an explicit PostgreSQL URL without query overrides.");
  }
  const expectedDatabase = decodeURIComponent(target.pathname.slice(1));
  const result = await client.query(`
    SELECT current_database() AS database_name,
           current_setting('server_version_num')::integer AS server_version_num,
           inet_server_addr()::text AS server_address,
           pg_is_in_recovery() AS in_recovery
  `);
  const identity = result.rows[0];
  if (
    identity?.database_name !== expectedDatabase ||
    Math.floor(identity.server_version_num / 10_000) !== 16 ||
    identity.in_recovery !== false
  ) {
    fail("Connected PostgreSQL identity does not match the explicitly selected primary PostgreSQL 16 database.");
  }
  if (["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)) {
    const address = identity.server_address?.split("/")[0];
    const ipv4Loopback = /^127\./.test(address ?? "");
    const ipv6Loopback = address === "::1";
    if (!ipv4Loopback && !ipv6Loopback) {
      fail("Loopback test connection did not reach a PostgreSQL loopback listener.");
    }
  }
  return { databaseName: identity.database_name, serverAddress: identity.server_address };
}

async function assertCatalog(client, expected, label, {
  ordinalExceptionDeclaration = null,
  baselineId = BASELINE_ID,
  baselineSha256,
  structuralSha256,
} = {}) {
  const collected = await collectSchemaMetadata(client);
  if (collected.unexpectedRelations.length) {
    fail(`${label}: catalog contains unsupported or unexpected relations.`);
  }
  const expectedVerification = buildSchemaVerificationMetadata(expected);
  if (expectedVerification.issues.length) {
    fail(`${label}: expected structural metadata is invalid.`);
  }
  const comparison = compareSchemaVerification({
    expectedStructural: expectedVerification.structuralMetadata,
    actualStructural: collected.structuralMetadata,
    expectedOrdinals: expectedVerification.ordinals,
    actualOrdinals: collected.ordinalMetadata,
    exceptionDeclaration: ordinalExceptionDeclaration,
    baselineId,
    baselineSha256,
    exceptionStructuralSha256: structuralSha256,
  });
  if (!comparison.matches) {
    const differences = [
      ...comparison.differences.map(({ key, expectedOrdinal, observedOrdinal }) =>
        `${key} ordinal ${expectedOrdinal} != ${observedOrdinal}`),
      ...comparison.issues,
    ].slice(0, 12).join(", ");
    fail(`${label}: catalog fingerprint mismatch${differences ? ` at ${differences}` : ""}.`);
  }
  return collected;
}

async function assertStageFingerprint(
  client,
  expectedSha256,
  label,
  ordinalExceptionDeclaration = null,
  baseline = null,
) {
  const collected = await collectSchemaMetadata(client);
  if (collected.unexpectedRelations.length) {
    fail(`${label}: catalog contains unsupported or unexpected relations.`);
  }
  let metadata = collected.metadata;
  if (ordinalExceptionDeclaration) {
    const normalized = normalizeReviewedOrdinals(metadata, ordinalExceptionDeclaration, {
      baselineId: baseline?.id,
      baselineSha256: baseline?.sha256,
      structuralSha256: baseline?.structuralSha256,
    });
    if (normalized.issues.length) {
      fail(`${label}: ordinal exception mismatch: ${normalized.issues.join(" ")}`);
    }
    metadata = normalized.metadata;
  }
  const fingerprint = fingerprintSchemaMetadata(metadata);
  if (!fingerprint.sha256 || fingerprint.sha256 !== expectedSha256) {
    fail(
      `${label}: full catalog fingerprint differs from the reviewed PostgreSQL 16 stage reference (actual ${fingerprint.sha256 ?? "invalid"}).`,
    );
  }
  return collected;
}

async function verifyMarketplace(client) {
  const columns = await client.query(`
    SELECT table_name, column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('buyers', 'sellers')
      AND column_name IN ('owner_credential_hash', 'recovery_code_hash')
    ORDER BY table_name, column_name
  `);
  const expectedColumns = [
    "buyers.owner_credential_hash",
    "buyers.recovery_code_hash",
    "sellers.owner_credential_hash",
    "sellers.recovery_code_hash",
  ];
  if (
    columns.rows.map((row) => `${row.table_name}.${row.column_name}`).join("|") !==
    expectedColumns.join("|") ||
    columns.rows.some((row) => row.data_type !== "text" || row.is_nullable !== "YES")
  ) {
    fail("Marketplace owner-credential columns do not match the accepted migration.");
  }
  const indexes = await client.query(`
    SELECT index_class.relname AS name,
           table_class.relname AS table_name,
           index_info.indisunique AS is_unique,
           index_info.indpred IS NOT NULL AS is_partial,
           pg_catalog.pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate,
           pg_catalog.pg_get_indexdef(index_info.indexrelid) AS definition
    FROM pg_catalog.pg_index AS index_info
    JOIN pg_catalog.pg_class AS index_class ON index_class.oid = index_info.indexrelid
    JOIN pg_catalog.pg_class AS table_class ON table_class.oid = index_info.indrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = index_class.relnamespace
    WHERE namespace.nspname = 'public'
      AND index_class.relname = ANY($1::text[])
    ORDER BY index_class.relname
  `, [MARKETPLACE_INDEXES]);
  if (
    indexes.rows.map(({ name }) => name).join("|") !== [...MARKETPLACE_INDEXES].sort().join("|") ||
    indexes.rows.some(({ name, table_name, is_unique, is_partial, predicate, definition }) => {
      const isBuyer = name.startsWith("buyers_");
      const expectedTable = isBuyer ? "buyers" : "sellers";
      const expectedColumn = name.includes("owner_credential")
        ? "owner_credential_hash"
        : "recovery_code_hash";
      return (
        table_name !== expectedTable ||
        !is_unique ||
        !is_partial ||
        !/IS NOT NULL/i.test(predicate ?? "") ||
        !new RegExp(`\\(${expectedColumn}\\)`, "i").test(definition ?? "")
      );
    })
  ) {
    fail("Marketplace owner-credential indexes do not match the accepted migration.");
  }
}

async function verifyJobs(client) {
  const tables = await client.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name LIKE 'jobs_%'
    ORDER BY table_name
  `);
  if (tables.rows.map(({ table_name }) => table_name).join("|") !== JOBS_TABLES.join("|")) {
    fail("SekayiJobs tables do not match the accepted foundation migration.");
  }
  const indexes = await client.query(`
    SELECT index_class.relname AS name,
           table_class.relname AS table_name
    FROM pg_catalog.pg_index AS index_info
    JOIN pg_catalog.pg_class AS table_class ON table_class.oid = index_info.indrelid
    JOIN pg_catalog.pg_class AS index_class ON index_class.oid = index_info.indexrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = table_class.relnamespace
    WHERE namespace.nspname = 'public'
      AND index_class.relname = ANY($1::text[])
    ORDER BY index_class.relname
  `, [JOBS_INDEXES]);
  const expectedIndexTables = new Map([
    ["jobs_vacancies_public_idx", "jobs_vacancies"],
    ["jobs_vacancies_employer_idx", "jobs_vacancies"],
    ["jobs_applications_vacancy_idx", "jobs_applications"],
    ["jobs_application_history_idx", "jobs_application_status_history"],
    ["jobs_moderation_vacancy_idx", "jobs_vacancy_moderation_events"],
    ["jobs_notifications_account_idx", "jobs_notifications"],
    ["jobs_audit_subject_idx", "jobs_audit_events"],
  ]);
  if (
    indexes.rows.length !== JOBS_INDEXES.length ||
    indexes.rows.some(({ name, table_name }) => expectedIndexTables.get(name) !== table_name)
  ) {
    fail("SekayiJobs indexes do not match the accepted foundation migration.");
  }
  const foreignKeys = await client.query(`
    SELECT count(*)::integer AS count
    FROM pg_catalog.pg_constraint AS constraint_row
    JOIN pg_catalog.pg_class AS relation ON relation.oid = constraint_row.conrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relname LIKE 'jobs_%'
      AND constraint_row.contype = 'f'
  `);
  if (foreignKeys.rows[0]?.count !== 11) {
    fail("SekayiJobs foreign-key count does not match the accepted foundation migration.");
  }
}

async function verifyTableInventory(client, reference, includeJobs = false) {
  const collected = await collectSchemaMetadata(client);
  if (collected.unexpectedRelations.length) {
    fail("Catalog contains unsupported or unexpected relations.");
  }
  const actual = collected.metadata.schemas
    .flatMap((schema) => schema.tables.map((table) => `${schema.name}.${table.name}`))
    .sort();
  const expected = reference.metadata.schemas
    .flatMap((schema) => schema.tables.map((table) => `${schema.name}.${table.name}`));
  if (includeJobs) expected.push(...JOBS_TABLES.map((name) => `public.${name}`));
  expected.sort();
  if (actual.join("|") !== expected.join("|")) {
    fail("Application table inventory differs from the expected migration stage.");
  }
  return collected;
}

async function createLedger(client) {
  await client.query(`
    CREATE TABLE ${LEDGER_TABLE} (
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

async function insertLedger(client, migration, disposition, baselineId = null) {
  await client.query(
    `INSERT INTO ${LEDGER_TABLE}
      (migration_id, filename, checksum, disposition, baseline_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [migration.id, migration.file, migration.sha256, disposition, baselineId],
  );
}

async function commitTransaction(client, beforeCommit, stage) {
  await beforeCommit?.(stage);
  try {
    await client.query("COMMIT");
  } catch {
    const error = new Error(
      `${stage}: COMMIT outcome is ambiguous. Do not retry until a read-only catalog and ledger reconciliation is complete.`,
    );
    error.name = "AmbiguousCommitOutcomeError";
    throw error;
  }
}

async function adoptBaseline(
  client,
  inputs,
  migrationsDirectory,
  beforeCommit,
  ordinalExceptionDeclaration,
) {
  const ledger = await readLedger(client);
  if (ledger !== null) {
    validateLedger(inputs.migrations, ledger);
    fail("A migration ledger already exists. Reconcile it read-only; adoption will not resume or overwrite ledger state.");
  }

  const { baseline, reference } = inputs;
  const expectedBefore = preAdoptionSchema(reference.metadata);
  const verificationOptions = {
    ordinalExceptionDeclaration,
    baselineId: baseline.id,
    baselineSha256: baseline.sha256,
    structuralSha256: inputs.structuralSha256,
  };
  await assertCatalog(client, expectedBefore, "Pre-adoption", verificationOptions);
  const baselineSql = await readFile(resolve(migrationsDirectory, baseline.file), "utf8");
  const repairStatements = extractDisputeStatements(baselineSql);

  await client.query("BEGIN");
  let commitStarted = false;
  try {
    if (await readLedger(client) !== null) {
      fail("Migration ledger appeared after adoption preflight.");
    }
    const lockedCatalog = await collectSchemaMetadata(client);
    const expectedVerification = buildSchemaVerificationMetadata(expectedBefore);
    const lockedComparison = compareSchemaVerification({
      expectedStructural: expectedVerification.structuralMetadata,
      actualStructural: lockedCatalog.structuralMetadata,
      expectedOrdinals: expectedVerification.ordinals,
      actualOrdinals: lockedCatalog.ordinalMetadata,
      exceptionDeclaration: ordinalExceptionDeclaration,
      baselineId: baseline.id,
      baselineSha256: baseline.sha256,
      exceptionStructuralSha256: inputs.structuralSha256,
    });
    if (!lockedComparison.matches) {
      fail("Pre-adoption catalog changed after the lock; no schema changes were committed.");
    }
    for (const statement of repairStatements) await client.query(statement);
    await assertCatalog(client, reference.metadata, "Reconciled baseline", verificationOptions);
    const adoptionPlan = buildBaselineAdoptionPlan({
      expectedSchema: reference.metadata,
      collectedSchema: await collectSchemaMetadata(client),
      migrations: inputs.migrations,
      ordinalExceptionDeclaration,
      structuralReferenceSha256: inputs.structuralSha256,
    });
    await createLedger(client);
    const migrationById = new Map(inputs.migrations.map((migration) => [migration.id, migration]));
    for (const row of adoptionPlan.rows) {
      const migration = migrationById.get(row.migration_id);
      if (!migration) fail(`Adoption plan references unknown migration ${row.migration_id}.`);
      await insertLedger(
        client,
        migration,
        row.disposition,
        row.baseline_id,
      );
    }
    await beforeCommit?.("baseline-adoption");
    commitStarted = true;
    await commitTransaction(client, null, "Baseline adoption");
  } catch (error) {
    if (!commitStarted) {
      await client.query("ROLLBACK").catch(() => {});
    }
    throw error;
  }
  return { alreadyAdopted: false };
}

async function applyForwardMigration(
  client,
  migration,
  migrationsDirectory,
  expectedFingerprint,
  beforeCommit,
  ordinalExceptionDeclaration,
  baseline,
) {
  const sql = await readFile(resolve(migrationsDirectory, migration.file), "utf8");
  await client.query("BEGIN");
  let commitStarted = false;
  try {
    await client.query(sql);
    if (migration.id === FORWARD_ORDER[0]) {
      await verifyMarketplace(client);
    }
    if (migration.id === FORWARD_ORDER[1]) {
      await verifyMarketplace(client);
      await verifyJobs(client);
    }
    await assertStageFingerprint(
      client,
      expectedFingerprint,
      `${migration.id} postcondition`,
      ordinalExceptionDeclaration,
      baseline,
    );
    await insertLedger(client, migration, "applied");
    await beforeCommit?.(migration.id);
    commitStarted = true;
    await commitTransaction(client, null, migration.id);
  } catch (error) {
    if (!commitStarted) {
      await client.query("ROLLBACK").catch(() => {});
    }
    throw error;
  }
}

function ensureForwardOrder(migrations, rows) {
  const byId = new Map(rows.map((row) => [row.migration_id, row]));
  const allowedIds = new Set([BASELINE_ID, ...INCLUDED_IDS, ...FORWARD_ORDER]);
  if (rows.some((row) => !allowedIds.has(row.migration_id))) {
    fail("Migration ledger contains entries outside the approved D1E, Marketplace, and Jobs scope.");
  }
  const marketplace = byId.get(FORWARD_ORDER[0]);
  const jobs = byId.get(FORWARD_ORDER[1]);
  if (jobs && !marketplace) {
    fail("Jobs ledger entry exists without the required Marketplace ownership migration.");
  }
  const state = validateLedger(migrations, rows);
  if (byId.get(BASELINE_ID)?.disposition !== "adopted") {
    fail("Forward migrations require a truthfully adopted D1E baseline.");
  }
  return state;
}

function validateContinuationPrefix(migrations, rows) {
  if (!Array.isArray(rows)) fail("Continuation requires an existing Sekayi migration ledger.");
  validateLedger(migrations, rows);
  const migrationById = new Map(migrations.map((migration) => [migration.id, migration]));
  const byId = new Map(rows.map((row) => [row.migration_id, row]));
  const allowed = [BASELINE_ID, ...INCLUDED_IDS, ...FORWARD_ORDER];
  if (rows.length < 3 || rows.some((row) => !allowed.includes(row.migration_id))) {
    fail("Continuation ledger is missing required baseline history or contains unexpected rows.");
  }
  for (const row of rows) {
    const migration = migrationById.get(row.migration_id);
    if (!migration || row.filename !== migration.file || row.checksum !== migration.sha256) {
      fail(`${row.migration_id}: continuation ledger filename or checksum differs from the manifest.`);
    }
  }
  if (byId.get(BASELINE_ID)?.disposition !== "adopted") {
    fail("Continuation requires the exact adopted baseline record.");
  }
  for (const id of INCLUDED_IDS) {
    const row = byId.get(id);
    if (
      row?.disposition !== "included_in_baseline" ||
      row.baseline_id !== BASELINE_ID
    ) {
      fail(`${id}: continuation requires its exact included_in_baseline record.`);
    }
  }
  const marketplace = byId.get(FORWARD_ORDER[0]);
  const jobs = byId.get(FORWARD_ORDER[1]);
  if (jobs && !marketplace) {
    fail("Jobs cannot be continued before Marketplace ownership is applied.");
  }
  if (marketplace && marketplace.disposition !== "applied") {
    fail("Marketplace continuation ledger disposition must be applied.");
  }
  if (jobs && jobs.disposition !== "applied") {
    fail("Jobs continuation ledger disposition must be applied.");
  }
  if (rows.length !== 3 + Number(Boolean(marketplace)) + Number(Boolean(jobs))) {
    fail("Continuation ledger is not a complete manifest-ready prefix.");
  }
  return {
    stage: jobs ? "jobs" : marketplace ? "marketplace" : "baseline",
    nextMigration: jobs ? null : marketplace ? FORWARD_ORDER[1] : FORWARD_ORDER[0],
  };
}

function jobsRecoveryAction(state) {
  if (state?.stage === "jobs" && state.nextMigration === null) {
    return "already-complete";
  }
  if (
    state?.stage === "marketplace" &&
    state.nextMigration === FORWARD_ORDER[1]
  ) {
    return "apply-jobs";
  }
  fail(
    "Jobs-only recovery requires a verified Marketplace stage or a verified complete Jobs stage.",
  );
}

async function inspectContinuationState(client, inputs, {
  targetUrl,
  ordinalExceptionDeclaration,
}) {
  const rows = await readLedger(client);
  const state = validateContinuationPrefix(inputs.migrations, rows);
  if (state.stage === "baseline") {
    await assertCatalog(client, inputs.reference.metadata, "Continuation baseline", {
      ordinalExceptionDeclaration,
      baselineId: inputs.baseline.id,
      baselineSha256: inputs.baseline.sha256,
      structuralSha256: inputs.structuralSha256,
    });
  } else if (state.stage === "marketplace") {
    await verifyMarketplace(client);
    await assertStageFingerprint(
      client,
      inputs.stageReferences.fingerprints.marketplace,
      "Continuation Marketplace stage",
      ordinalExceptionDeclaration,
      {
        id: inputs.baseline.id,
        sha256: inputs.baseline.sha256,
        structuralSha256: inputs.structuralSha256,
      },
    );
  } else {
    await verifyMarketplace(client);
    await verifyJobs(client);
    await assertStageFingerprint(
      client,
      inputs.stageReferences.fingerprints.jobs,
      "Continuation Jobs stage",
      ordinalExceptionDeclaration,
      {
        id: inputs.baseline.id,
        sha256: inputs.baseline.sha256,
        structuralSha256: inputs.structuralSha256,
      },
    );
  }

  const collected = await collectSchemaMetadata(client);
  const target = new URL(targetUrl);
  const tokenData = {
    formatVersion: 1,
    target: {
      hostname: target.hostname,
      port: target.port || "5432",
      database: decodeURIComponent(target.pathname.slice(1)),
    },
    stage: state.stage,
    nextMigration: state.nextMigration,
    ledger: rows.map((row) => ({
      migrationId: row.migration_id,
      filename: row.filename,
      checksum: row.checksum,
      disposition: row.disposition,
      baselineId: row.baseline_id,
    })),
    schemaFingerprint: fingerprintSchemaMetadata(collected.metadata).sha256,
    structuralFingerprint: collected.structuralFingerprint.sha256,
    ordinalFingerprint: collected.ordinalFingerprint.sha256,
  };
  const stateToken = createHash("sha256")
    .update(JSON.stringify(tokenData))
    .digest("hex");
  return {
    ...state,
    stateToken,
    rows,
    fingerprints: {
      schema: tokenData.schemaFingerprint,
      structural: tokenData.structuralFingerprint,
      ordinal: tokenData.ordinalFingerprint,
    },
  };
}

async function withReadOnlyContinuationState(client, inputs, options) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const state = await inspectContinuationState(client, inputs, options);
    await client.query("COMMIT");
    return state;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

function validateTargetConfirmation(targetUrl, targetConfirmation) {
  const target = new URL(targetUrl);
  const expected =
    `${target.hostname}:${target.port || "5432"}/${decodeURIComponent(target.pathname.slice(1))}`;
  if (targetConfirmation !== expected) {
    fail("The explicit target confirmation does not match the selected database endpoint.");
  }
}

/**
 * Read-only continuation inspection. The returned state token binds the exact
 * ledger prefix and current schema so later execution cannot blindly resume
 * after an ambiguous commit or a concurrent change.
 */
export async function inspectAdoptionContinuation(client, {
  targetUrl,
  targetConfirmation,
  migrationsDirectory,
  referencePath,
  stageReferencePath,
  ordinalExceptionDeclaration = null,
}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("A connected PostgreSQL client is required.");
  }
  validateTargetConfirmation(targetUrl, targetConfirmation);
  const identity = await verifyIdentity(client, targetUrl);
  const inputs = await loadInputs(migrationsDirectory, referencePath, stageReferencePath);
  await client.query("SELECT pg_advisory_lock($1::bigint)", [ADVISORY_LOCK_KEY]);
  try {
    const state = await withReadOnlyContinuationState(client, inputs, {
      targetUrl,
      ordinalExceptionDeclaration,
    });
    return {
      databaseName: identity.databaseName,
      serverAddress: identity.serverAddress,
      stage: state.stage,
      nextMigration: state.nextMigration,
      stateToken: state.stateToken,
      fingerprints: state.fingerprints,
    };
  } finally {
    await client.query("SELECT pg_advisory_unlock($1::bigint)", [ADVISORY_LOCK_KEY])
      .catch(() => {});
  }
}

/**
 * Apply exactly the next migration from a previously inspected, exact state.
 * A stale state token refuses, including after a successful commit with a lost
 * acknowledgement. The caller must inspect again before continuing.
 */
export async function executeAdoptionContinuation(client, {
  targetUrl,
  targetConfirmation,
  expectedStateToken,
  migrationsDirectory,
  referencePath,
  stageReferencePath,
  ordinalExceptionDeclaration = null,
  beforeCommit,
}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("A connected PostgreSQL client is required.");
  }
  if (!/^[a-f0-9]{64}$/.test(expectedStateToken ?? "")) {
    fail("Continuation requires an exact state token from a read-only inspection.");
  }
  validateTargetConfirmation(targetUrl, targetConfirmation);
  const identity = await verifyIdentity(client, targetUrl);
  const inputs = await loadInputs(migrationsDirectory, referencePath, stageReferencePath);
  await client.query("SELECT pg_advisory_lock($1::bigint)", [ADVISORY_LOCK_KEY]);
  try {
    const before = await withReadOnlyContinuationState(client, inputs, {
      targetUrl,
      ordinalExceptionDeclaration,
    });
    if (before.stateToken !== expectedStateToken) {
      fail("Continuation state changed after inspection; inspect again before any continuation.");
    }
    if (!before.nextMigration) {
      return {
        databaseName: identity.databaseName,
        serverAddress: identity.serverAddress,
        stage: before.stage,
        completed: true,
        applied: null,
        stateToken: before.stateToken,
        fingerprints: before.fingerprints,
      };
    }
    const migration = inputs.migrations.find(({ id }) => id === before.nextMigration);
    if (!migration) fail("The next manifest-ready migration is missing.");
    const index = FORWARD_ORDER.indexOf(migration.id);
    if (index < 0 || (index === 1 && before.stage !== "marketplace")) {
      fail("Continuation cannot skip or reorder manifest migrations.");
    }
    await applyForwardMigration(
      client,
      migration,
      migrationsDirectory,
      inputs.stageReferences.fingerprints[index === 0 ? "marketplace" : "jobs"],
      beforeCommit,
      ordinalExceptionDeclaration,
      {
        id: inputs.baseline.id,
        sha256: inputs.baseline.sha256,
        structuralSha256: inputs.structuralSha256,
      },
    );
    const after = await withReadOnlyContinuationState(client, inputs, {
      targetUrl,
      ordinalExceptionDeclaration,
    });
    return {
      databaseName: identity.databaseName,
      serverAddress: identity.serverAddress,
      stage: after.stage,
      completed: !after.nextMigration,
      applied: migration.id,
      nextMigration: after.nextMigration,
      stateToken: after.stateToken,
      fingerprints: after.fingerprints,
    };
  } finally {
    await client.query("SELECT pg_advisory_unlock($1::bigint)", [ADVISORY_LOCK_KEY])
      .catch(() => {});
  }
}

/**
 * Reconcile an interrupted or ambiguous Jobs step from a fresh, read-only
 * inspection. This can apply only the registered Jobs migration after the
 * verified Marketplace stage, or return a no-op for a verified complete stage.
 */
export async function recoverJobsMigration(client, options) {
  const inspection = await inspectAdoptionContinuation(client, options);
  const action = jobsRecoveryAction(inspection);
  if (action === "already-complete") {
    return {
      ...inspection,
      applied: null,
      completed: true,
      recoveryStatus: action,
    };
  }

  const result = await executeAdoptionContinuation(client, {
    ...options,
    expectedStateToken: inspection.stateToken,
  });
  return { ...result, recoveryStatus: "jobs-applied" };
}

/**
 * Adopt the exact D1E baseline drift and apply the accepted additive migrations
 * in a fixed Marketplace-then-Jobs order. The caller owns the already-connected
 * client; this module never reads environment variables or opens connections.
 */
export async function executeBaselineAdoption(
  client,
  {
    targetUrl,
    targetConfirmation,
    migrationsDirectory,
    referencePath,
    stageReferencePath,
    beforeCommit,
    ordinalExceptionDeclaration = null,
  },
) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("A connected PostgreSQL client is required.");
  }
  if (typeof targetUrl !== "string" || !targetUrl) {
    throw new TypeError("An explicit target URL is required; application DATABASE_URL is never used.");
  }
  const confirmedTarget = new URL(targetUrl);
  const expectedConfirmation =
    `${confirmedTarget.hostname}:${confirmedTarget.port || "5432"}/${decodeURIComponent(confirmedTarget.pathname.slice(1))}`;
  if (targetConfirmation !== expectedConfirmation) {
    fail("The explicit target confirmation does not match the selected database endpoint.");
  }
  const identity = await verifyIdentity(client, targetUrl);
  const inputs = await loadInputs(migrationsDirectory, referencePath, stageReferencePath);
  const migrationById = new Map(inputs.migrations.map((migration) => [migration.id, migration]));
  await client.query("SELECT pg_advisory_lock($1::bigint)", [ADVISORY_LOCK_KEY]);
  try {
    const adoption = await adoptBaseline(
      client,
      inputs,
      migrationsDirectory,
      beforeCommit,
      ordinalExceptionDeclaration,
    );
    let rows = await readLedger(client);
    if (!rows) fail("Adoption transaction did not create the migration ledger.");
    ensureForwardOrder(inputs.migrations, rows);
    await assertCatalog(client, inputs.reference.metadata, "Adopted D1E baseline", {
      ordinalExceptionDeclaration,
      baselineId: inputs.baseline.id,
      baselineSha256: inputs.baseline.sha256,
      structuralSha256: inputs.structuralSha256,
    });
    const completed = [];
    for (const id of FORWARD_ORDER) {
      const migration = migrationById.get(id);
      const existing = rows.find((row) => row.migration_id === id);
      if (existing) {
        fail(`${id}: unexpected pre-existing forward migration row; reconcile read-only before continuing.`);
      }
      rows = await readLedger(client);
      ensureForwardOrder(inputs.migrations, rows);
      if (id === FORWARD_ORDER[1] && !rows.some(
        (row) => row.migration_id === FORWARD_ORDER[0] && row.disposition === "applied",
      )) {
        fail("SekayiJobs is blocked until Marketplace ownership is applied.");
      }
      if (id === FORWARD_ORDER[1]) {
        await verifyMarketplace(client);
        await assertStageFingerprint(
          client,
          inputs.stageReferences.fingerprints.marketplace,
          "Marketplace precondition",
          ordinalExceptionDeclaration,
          {
            id: inputs.baseline.id,
            sha256: inputs.baseline.sha256,
            structuralSha256: inputs.structuralSha256,
          },
        );
      }
      await applyForwardMigration(
        client,
        migration,
        migrationsDirectory,
        inputs.stageReferences.fingerprints[id === FORWARD_ORDER[0] ? "marketplace" : "jobs"],
        beforeCommit,
        ordinalExceptionDeclaration,
        {
          id: inputs.baseline.id,
          sha256: inputs.baseline.sha256,
          structuralSha256: inputs.structuralSha256,
        },
      );
      rows = await readLedger(client);
      validateLedger(inputs.migrations, rows);
      if (id === FORWARD_ORDER[0]) {
        await verifyTableInventory(client, inputs.reference);
        await verifyMarketplace(client);
      } else {
        await verifyTableInventory(client, inputs.reference, true);
        await verifyJobs(client);
      }
      completed.push(id);
    }
    return {
      databaseName: identity.databaseName,
      serverAddress: identity.serverAddress,
      baselineDisposition: adoption.alreadyAdopted ? "already-adopted" : "adopted",
      completed,
    };
  } finally {
    await client
      .query("SELECT pg_advisory_unlock($1::bigint)", [ADVISORY_LOCK_KEY])
      .catch(() => {});
  }
}

export const adoptionTestInternals = Object.freeze({
  extractDisputeStatements,
  preAdoptionSchema,
  verifyMarketplace,
  verifyJobs,
  validateContinuationPrefix,
  jobsRecoveryAction,
});
