import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadAndValidateManifest } from "../src/migrations/manifest.mjs";
import { assertDevelopmentDatabaseIdentity } from "../src/migrations/development-identity.mjs";
import { developmentClientConfig, assertVerifiedTls } from "../src/migrations/development-db-client.mjs";
import {
  adoptionTestInternals,
  executeAdoptionContinuation,
  inspectAdoptionContinuation,
} from "../src/migrations/adoption-executor.mjs";

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDirectory = resolve(packageDirectory, "migrations");
const referencePath = resolve(
  packageDirectory,
  "src/migrations/d1e-baseline-schema-fingerprint.json",
);
const adoptionCliPath = resolve(packageDirectory, "src/migrations/adopt-existing.mjs");
const continuationCliPath = resolve(packageDirectory, "src/migrations/continue-adoption.mjs");

describe("D1E baseline adoption source checks", () => {
  it("selects only the three baseline dispute tables and their exact dependent DDL", async () => {
    const baselineSql = await readFile(
      resolve(migrationsDirectory, "00000000_sekayi_baseline_v1.sql"),
      "utf8",
    );
    const statements = adoptionTestInternals.extractDisputeStatements(baselineSql);
    expect(statements).toHaveLength(14);
    expect(statements.filter((sql) => sql.startsWith("CREATE TABLE"))).toHaveLength(3);
    expect(statements.filter((sql) => sql.startsWith("ALTER TABLE"))).toHaveLength(6);
    expect(statements.filter((sql) => /^CREATE (?:UNIQUE )?INDEX/.test(sql))).toHaveLength(5);
    expect(statements.every((sql) => /workers_dispute/.test(sql))).toBe(true);
  });

  it("defines the only admissible pre-adoption difference from the D1E reference", async () => {
    const reference = JSON.parse(await readFile(referencePath, "utf8"));
    const expected = adoptionTestInternals.preAdoptionSchema(reference.metadata);
    const publicSchema = expected.schemas.find(({ name }) => name === "public");
    expect(publicSchema.tables).toHaveLength(30);
    expect(publicSchema.tables.some(({ name }) => name.startsWith("workers_dispute"))).toBe(false);
    expect(expected.sequences).toHaveLength(30);
    expect(
      expected.sequences.some((sequence) =>
        sequence.ownedBy?.table?.startsWith("workers_dispute"),
      ),
    ).toBe(false);
  });

  it("pins the full Workers disputes object inventory used for additive reconciliation", async () => {
    const reference = JSON.parse(await readFile(referencePath, "utf8"));
    const disputes = reference.metadata.schemas
      .find(({ name }) => name === "public")
      .tables.filter(({ name }) => name.startsWith("workers_dispute"));
    const constraints = disputes.flatMap(({ constraints }) => constraints);
    const sequences = reference.metadata.sequences.filter((sequence) =>
      disputes.some(({ name }) => name === sequence.ownedBy?.table),
    );

    expect(disputes.map(({ name }) => name).sort()).toEqual([
      "workers_dispute_entries",
      "workers_dispute_evidence",
      "workers_disputes",
    ]);
    expect(disputes.reduce((sum, table) => sum + table.columns.length, 0)).toBe(41);
    expect(constraints.filter(({ kind }) => kind === "primary_key")).toHaveLength(3);
    expect(constraints.filter(({ kind }) => kind === "unique")).toHaveLength(5);
    expect(constraints.filter(({ kind }) => kind === "check")).toHaveLength(12);
    expect(constraints.filter(({ kind }) => kind === "foreign_key")).toHaveLength(6);
    expect(disputes.reduce((sum, table) => sum + table.indexes.length, 0)).toBe(13);
    expect(sequences).toHaveLength(3);
    expect(sequences.every((sequence) => sequence.ownedBy?.table)).toBe(true);
  });

  it("retains the recorded PostgreSQL 16 stage fingerprints and accepted SQL checksums", async () => {
    const { migrations, issues } = await loadAndValidateManifest(migrationsDirectory);
    expect(issues).toEqual([]);
    const stageReferences = JSON.parse(
      await readFile(
        resolve(packageDirectory, "src/migrations/adoption-fingerprint-stages.json"),
        "utf8",
      ),
    );
    expect(stageReferences.postgresMajorVersion).toBe(16);
    expect(stageReferences.migrationSha256["20261222_add_marketplace_owner_credentials"])
      .toBe(migrations.find(({ id }) => id === "20261222_add_marketplace_owner_credentials").sha256);
    expect(stageReferences.migrationSha256["20261222_sekayijobs_foundation"])
      .toBe(migrations.find(({ id }) => id === "20261222_sekayijobs_foundation").sha256);
    expect(stageReferences.fingerprints.marketplace).toMatch(/^[a-f0-9]{64}$/);
    expect(stageReferences.fingerprints.jobs).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("adoption continuation ledger planning", () => {
  async function records() {
    const { migrations, issues } = await loadAndValidateManifest(migrationsDirectory);
    expect(issues).toEqual([]);
    return migrations;
  }

  function entry(migrations, id, disposition, baselineId = null) {
    const migration = migrations.find((item) => item.id === id);
    return {
      migration_id: migration.id,
      filename: migration.file,
      checksum: migration.sha256,
      disposition,
      baseline_id: baselineId,
    };
  }

  async function baselinePrefix() {
    const migrations = await records();
    return {
      migrations,
      rows: [
        entry(migrations, "00000000_sekayi_baseline_v1", "adopted"),
        entry(migrations, "20261115_add_products_bulk_import_key", "included_in_baseline", "00000000_sekayi_baseline_v1"),
        entry(migrations, "20261218_workers_disputes", "included_in_baseline", "00000000_sekayi_baseline_v1"),
      ],
    };
  }

  it("plans baseline, Marketplace, and complete manifest-ready prefixes in order", async () => {
    const { migrations, rows } = await baselinePrefix();
    expect(adoptionTestInternals.validateContinuationPrefix(migrations, rows))
      .toEqual({ stage: "baseline", nextMigration: "20261222_add_marketplace_owner_credentials" });
    const marketplaceRows = [
      ...rows,
      entry(migrations, "20261222_add_marketplace_owner_credentials", "applied"),
    ];
    expect(adoptionTestInternals.validateContinuationPrefix(migrations, marketplaceRows))
      .toEqual({ stage: "marketplace", nextMigration: "20261222_sekayijobs_foundation" });
    const completeRows = [
      ...marketplaceRows,
      entry(migrations, "20261222_sekayijobs_foundation", "applied"),
    ];
    expect(adoptionTestInternals.validateContinuationPrefix(migrations, completeRows))
      .toEqual({ stage: "jobs", nextMigration: null });
  });

  it("limits Jobs recovery to the verified Marketplace or complete Jobs stage", () => {
    expect(adoptionTestInternals.jobsRecoveryAction({
      stage: "marketplace",
      nextMigration: "20261222_sekayijobs_foundation",
    })).toBe("apply-jobs");
    expect(adoptionTestInternals.jobsRecoveryAction({
      stage: "jobs",
      nextMigration: null,
    })).toBe("already-complete");
    expect(() => adoptionTestInternals.jobsRecoveryAction({
      stage: "baseline",
      nextMigration: "20261222_add_marketplace_owner_credentials",
    })).toThrow(/verified Marketplace stage/);
    expect(() => adoptionTestInternals.jobsRecoveryAction({
      stage: "marketplace",
      nextMigration: "20261222_add_marketplace_owner_credentials",
    })).toThrow(/verified Marketplace stage/);
    expect(() => adoptionTestInternals.jobsRecoveryAction({
      stage: "jobs",
      nextMigration: "20261222_sekayijobs_foundation",
    })).toThrow(/verified Marketplace stage/);
  });

  it("refuses missing, duplicate, extra, incorrect, or out-of-order ledger records", async () => {
    const { migrations, rows } = await baselinePrefix();
    const marketplaceRows = [
      ...rows,
      entry(migrations, "20261222_add_marketplace_owner_credentials", "applied"),
    ];
    const jobsEntry = entry(migrations, "20261222_sekayijobs_foundation", "applied");
    const mutations = [
      [],
      rows.slice(0, 2),
      [...rows, rows[0]],
      [...rows, { ...rows[0], migration_id: "20260101_unexpected" }],
      rows.map((row, index) => index === 0 ? { ...row, checksum: "0".repeat(64) } : row),
      rows.map((row, index) => index === 1 ? { ...row, baseline_id: "00000000_other_baseline" } : row),
      [
        ...rows,
        entry(migrations, "20261222_sekayijobs_foundation", "applied"),
      ],
      [...marketplaceRows, jobsEntry, jobsEntry],
      [
        ...marketplaceRows,
        { ...jobsEntry, baseline_id: "00000000_sekayi_baseline_v1" },
      ],
    ];
    for (const invalidRows of mutations) {
      expect(() => adoptionTestInternals.validateContinuationPrefix(migrations, invalidRows))
        .toThrow();
    }
    expect(() => adoptionTestInternals.validateContinuationPrefix(migrations, null))
      .toThrow(/existing Sekayi migration ledger/);
  });

  it("requires a state token for continuation execution and exact target confirmation", async () => {
    const client = { query: async () => { throw new Error("database call should not happen"); } };
    const options = {
      targetUrl: "postgresql://sekayi_test@127.0.0.1:55432/sekayi_test",
      targetConfirmation: "incorrect:55432/sekayi_test",
      migrationsDirectory,
      referencePath,
      stageReferencePath: resolve(packageDirectory, "src/migrations/adoption-fingerprint-stages.json"),
    };
    await expect(inspectAdoptionContinuation(client, options))
      .rejects.toThrow(/confirmation does not match/);
    await expect(executeAdoptionContinuation(client, {
      ...options,
      targetConfirmation: "127.0.0.1:55432/sekayi_test",
      expectedStateToken: "not-a-token",
    })).rejects.toThrow(/exact state token/);
  });
});


describe("Replit Development database identity guard", () => {
  const target = "postgresql://sekayi:secret@dev-db.example.test:5432/neondb";
  const env = {
    DATABASE_URL: "postgresql://workspace:secret@dev-db.example.test:5432/neondb",
    SEKAYI_DEVELOPMENT_DATABASE_IDENTITY: "dev-db.example.test:5432/neondb",
    SEKAYI_PRODUCTION_DATABASE_IDENTITY: "prod-db.example.test:5432/neondb",
  };

  it("accepts only the pinned Development endpoint used by workspace DATABASE_URL", () => {
    expect(assertDevelopmentDatabaseIdentity(target, env))
      .toBe("dev-db.example.test:5432/neondb");
  });

  it("rejects published Replit deployments before database connection", () => {
    expect(() => assertDevelopmentDatabaseIdentity(target, {
      ...env, REPLIT_DEPLOYMENT: "1",
    })).toThrow(/Replit deployment/);
  });

  it("rejects Production endpoint even if supplied as the workspace URL", () => {
    const productionUrl = "postgresql://workspace:secret@prod-db.example.test:5432/neondb";
    expect(() => assertDevelopmentDatabaseIdentity(productionUrl, {
      ...env, DATABASE_URL: productionUrl,
    })).toThrow(/Development endpoint/);
  });

  it("rejects an explicit target that differs from workspace DATABASE_URL", () => {
    expect(() => assertDevelopmentDatabaseIdentity(
      "postgresql://user:secret@other-db.example.test:5432/neondb", env,
    )).toThrow(/workspace DATABASE_URL/);
  });

  it("requires two distinct independently pinned environment endpoints", () => {
    expect(() => assertDevelopmentDatabaseIdentity(target, {
      ...env, SEKAYI_PRODUCTION_DATABASE_IDENTITY: env.SEKAYI_DEVELOPMENT_DATABASE_IDENTITY,
    })).toThrow(/must be different/);
    expect(() => assertDevelopmentDatabaseIdentity(target, {
      ...env, SEKAYI_DEVELOPMENT_DATABASE_IDENTITY: undefined,
    })).toThrow(/must be configured/);
  });

  it("accepts Replit sslmode=disable for endpoint identity and rejects other URL query overrides", () => {
    expect(assertDevelopmentDatabaseIdentity(target, {
      ...env,
      DATABASE_URL: env.DATABASE_URL + "?sslmode=disable",
    })).toBe("dev-db.example.test:5432/neondb");
    expect(assertDevelopmentDatabaseIdentity(target, {
      ...env,
      DATABASE_URL: env.DATABASE_URL + "?sslmode=require",
    })).toBe("dev-db.example.test:5432/neondb");
    expect(() => assertDevelopmentDatabaseIdentity(
      target + "?options=--search_path%3Dpublic", env,
    )).toThrow(/recognized sslmode/);
    expect(() => assertDevelopmentDatabaseIdentity(target, {
      ...env, DATABASE_URL: env.DATABASE_URL + "?sslmode=allow",
    })).toThrow(/recognized sslmode/);
    expect(() => assertDevelopmentDatabaseIdentity(target, {
      ...env, NODE_ENV: "production",
    })).toThrow(/NODE_ENV=production/);
  });
});

describe("test-only adoption command policy", () => {
  const environment = {
    ...process.env,
    SEKAYI_ADOPTION_DATABASE_URL:
      "postgresql://sekayi_test@127.0.0.1:55432/sekayi_test",
    MARKETPLACE_TEST_DATABASE_URL:
      "postgresql://sekayi_test@127.0.0.1:55432/sekayi_test",
    MARKETPLACE_TEST_DATABASE_KIND: "disposable-development",
    MARKETPLACE_POSTGRES_TESTS: "1",
  };

  it.each([
    [
      adoptionCliPath,
      "--confirm-production-adoption",
      "127.0.0.1:55432/sekayi_test",
    ],
    [
      continuationCliPath,
      "--confirm-production-continuation",
      "127.0.0.1:55432/sekayi_test",
      "--recover-jobs",
    ],
  ])("rejects Production mode before connecting to PostgreSQL", (cliPath, ...args) => {
    const result = spawnSync(process.execPath, [cliPath, ...args], {
      encoding: "utf8",
      env: environment,
    });

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`)
      .toMatch(/Production execution is disabled/);
  });
});


describe("Development adoption TLS configuration", () => {
  it("overrides Replit sslmode=disable with certificate-verified TLS", () => {
    const config = developmentClientConfig(
      "postgresql://user:secret@dev-db.example.test:5432/neondb?sslmode=disable",
    );
    const url = new URL(config.connectionString);
    expect(url.search).toBe("");
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(config.connectionTimeoutMillis).toBe(5000);
  });

  it("rejects unsupported URL options rather than silently forwarding them", () => {
    expect(() => developmentClientConfig(
      "postgresql://user:secret@dev-db.example.test:5432/neondb?options=--search_path%3Dpublic",
    )).toThrow(/unsupported connection options/);
  });

  it("requires an encrypted, certificate-authorized socket before adoption", () => {
    expect(() => assertVerifiedTls({ connection: { stream: { encrypted: false, authorized: false } } }))
      .toThrow(/verified server certificate/);
    expect(() => assertVerifiedTls({ connection: { stream: { encrypted: true, authorized: false } } }))
      .toThrow(/verified server certificate/);
    expect(() => assertVerifiedTls({ connection: { stream: { encrypted: true, authorized: true } } }))
      .not.toThrow();
  });
});
