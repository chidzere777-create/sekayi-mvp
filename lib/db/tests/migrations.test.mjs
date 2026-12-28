import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { loadAndValidateManifest } from "../src/migrations/manifest.mjs";

const dbRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const actualMigrationsDirectory = resolve(dbRoot, "migrations");
const plannerPath = resolve(dbRoot, "src/migrations/plan.mjs");
const baselineVerifierPath = resolve(dbRoot, "src/migrations/verify-baseline.mjs");
const networkBlockerPath = resolve(dbRoot, "tests/support/block-network.mjs");
const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

async function fixtureDirectory(migrations) {
  const directory = await mkdtemp(resolve(tmpdir(), "sekayi-migrations-"));
  temporaryDirectories.push(directory);
  const entries = [];
  for (const migration of migrations) {
    const bytes = Buffer.from(migration.sql);
    await writeFile(resolve(directory, migration.file), bytes);
    entries.push({
      id: migration.id,
      file: migration.file,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      transactional: migration.transactional ?? true,
      ...(migration.nonTransactional
        ? { nonTransactional: migration.nonTransactional }
        : {}),
    });
  }
  await writeFile(
    resolve(directory, "manifest.json"),
    JSON.stringify({ formatVersion: 1, migrations: entries }, null, 2),
  );
  return directory;
}

describe("database-free migration manifest", () => {
  it("accepts the tracked manifest and unchanged historical migration files", async () => {
    const { migrations, issues } = await loadAndValidateManifest(actualMigrationsDirectory);
    expect(issues).toEqual([]);
    expect(migrations.map(({ id }) => id)).toEqual([
      "00000000_sekayi_baseline_v1",
      "20261115_add_products_bulk_import_key",
      "20261218_workers_disputes",
      "20261222_add_marketplace_owner_credentials",
      "20261222_sekayijobs_foundation",
    ]);
    expect(migrations[0]).toMatchObject({
      kind: "baseline",
      includes: [
        "20261115_add_products_bulk_import_key",
        "20261218_workers_disputes",
      ],
    });
    const baseline = migrations.find(({ kind }) => kind === "baseline");
    const marketplace = migrations.find(
      ({ id }) => id === "20261222_add_marketplace_owner_credentials",
    );
    const jobs = migrations.find(
      ({ id }) => id === "20261222_sekayijobs_foundation",
    );
    expect(marketplace).toMatchObject({
      kind: "migration",
      transactionOwner: "runner",
      requires: ["00000000_sekayi_baseline_v1"],
    });
    expect(migrations.indexOf(marketplace)).toBeGreaterThan(migrations.indexOf(baseline));
    expect(migrations.indexOf(marketplace)).toBeLessThan(migrations.indexOf(jobs));
  });

  it("reproduces the original D1E baseline from its historical schema", () => {
    const environment = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key !== "DATABASE_URL"),
    );
    const result = spawnSync(
      process.execPath,
      [baselineVerifierPath],
      { cwd: dbRoot, env: environment, encoding: "utf8" },
    );

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("33 tables, 45 foreign keys, 32 explicit indexes.");
    expect(result.stderr).toBe("");
  });

  it("verifies the Jobs foundation as a checksummed migration after the historical baseline", async () => {
    const baseline = await readFile(
      resolve(actualMigrationsDirectory, "00000000_sekayi_baseline_v1.sql"),
      "utf8",
    );
    const jobsSql = await readFile(
      resolve(actualMigrationsDirectory, "20261222_sekayijobs_foundation.sql"),
      "utf8",
    );
    const { migrations, issues } = await loadAndValidateManifest(actualMigrationsDirectory);
    const baselineEntry = migrations.find(({ id }) => id === "00000000_sekayi_baseline_v1");
    const jobsEntry = migrations.find(({ id }) => id === "20261222_sekayijobs_foundation");
    const baselineHash = createHash("sha256").update(baseline).digest("hex");
    const jobsHash = createHash("sha256").update(jobsSql).digest("hex");

    expect(issues).toEqual([]);
    expect(baselineHash).toBe("b13367bf810eabb764a65ceb027044507c055f09b316409e4e74ca1c22e7cf00");
    expect(baselineEntry?.sha256).toBe(baselineHash);
    expect(jobsEntry?.sha256).toBe(jobsHash);
    expect(jobsEntry?.kind).toBe("migration");
    expect(jobsEntry?.requires).toEqual([
      "00000000_sekayi_baseline_v1",
      "20261222_add_marketplace_owner_credentials",
    ]);
    expect(migrations.indexOf(jobsEntry)).toBeGreaterThan(migrations.indexOf(baselineEntry));
    expect(jobsSql).toContain("CREATE TABLE jobs_employer_profiles");
    expect(jobsSql).toContain("CREATE TABLE jobs_applications");
    expect(baseline).not.toContain("CREATE TABLE jobs_employer_profiles");
    expect(baseline).not.toContain("owner_credential_hash");
    expect(baseline).not.toContain("recovery_code_hash");
  });

  it("keeps Marketplace owner credentials in their separate additive migration", async () => {
    const baseline = await readFile(
      resolve(actualMigrationsDirectory, "00000000_sekayi_baseline_v1.sql"),
      "utf8",
    );
    const ownerSql = await readFile(
      resolve(actualMigrationsDirectory, "20261222_add_marketplace_owner_credentials.sql"),
      "utf8",
    );
    const { migrations, issues } = await loadAndValidateManifest(actualMigrationsDirectory);
    const baselineEntry = migrations.find(({ kind }) => kind === "baseline");
    const ownerEntry = migrations.find(
      ({ id }) => id === "20261222_add_marketplace_owner_credentials",
    );
    const jobsEntry = migrations.find(
      ({ id }) => id === "20261222_sekayijobs_foundation",
    );

    expect(issues).toEqual([]);
    expect(createHash("sha256").update(ownerSql).digest("hex")).toBe(
      ownerEntry?.sha256,
    );
    expect(ownerEntry?.kind).toBe("migration");
    expect(ownerEntry?.transactionOwner).toBe("runner");
    expect(ownerEntry?.requires).toEqual(["00000000_sekayi_baseline_v1"]);
    expect(baselineEntry?.includes).not.toContain(
      "20261222_add_marketplace_owner_credentials",
    );
    expect(ownerSql).toContain("ADD COLUMN IF NOT EXISTS owner_credential_hash");
    expect(ownerSql).toContain("ADD COLUMN IF NOT EXISTS recovery_code_hash");
    expect(ownerSql).toContain("WHERE owner_credential_hash IS NOT NULL");
    expect(ownerSql).not.toMatch(/^\s*(BEGIN|COMMIT)\s*;/m);
    expect(baseline).not.toContain("owner_credential_hash");
    expect(migrations.indexOf(ownerEntry)).toBeGreaterThan(migrations.indexOf(baselineEntry));
    expect(migrations.indexOf(ownerEntry)).toBeLessThan(migrations.indexOf(jobsEntry));
  });

  it("orders migrations deterministically by ID, regardless of manifest order", async () => {
    const directory = await fixtureDirectory([
      { id: "20270102_second", file: "20270102_second.sql", sql: "SELECT 2;" },
      { id: "20270101_first", file: "20270101_first.sql", sql: "SELECT 1;" },
    ]);
    const first = await loadAndValidateManifest(directory);
    const second = await loadAndValidateManifest(directory);

    expect(first.issues).toEqual([]);
    expect(first.migrations.map(({ id }) => id)).toEqual([
      "20270101_first",
      "20270102_second",
    ]);
    expect(second.migrations.map(({ id }) => id)).toEqual(
      first.migrations.map(({ id }) => id),
    );
  });

  it("rejects duplicate migration IDs and duplicate filenames", async () => {
    const directory = await fixtureDirectory([
      { id: "20270101_first", file: "20270101_first.sql", sql: "SELECT 1;" },
      { id: "20270101_second", file: "20270101_first.sql", sql: "SELECT 2;" },
    ]);
    const result = await loadAndValidateManifest(directory);

    expect(result.issues).toContain(
      "20270101_second: file basename must match the migration ID.",
    );
    expect(result.issues).toContain(
      "20270101_second: duplicate migration filename 20270101_first.sql.",
    );
  });

  it("rejects duplicate IDs even when filenames differ", async () => {
    const directory = await fixtureDirectory([
      { id: "20270101_same", file: "20270101_same.sql", sql: "SELECT 1;" },
      { id: "20270101_other", file: "20270101_other.sql", sql: "SELECT 2;" },
    ]);
    const manifest = JSON.parse(
      await readFile(resolve(directory, "manifest.json"), "utf8"),
    );
    manifest.migrations[1].id = manifest.migrations[0].id;
    await writeFile(resolve(directory, "manifest.json"), JSON.stringify(manifest));

    const result = await loadAndValidateManifest(directory);
    expect(result.issues).toContain("20270101_same: duplicate migration ID.");
  });

  it("rejects a missing migration file", async () => {
    const directory = await fixtureDirectory([
      { id: "20270101_missing", file: "20270101_missing.sql", sql: "SELECT 1;" },
    ]);
    await rm(resolve(directory, "20270101_missing.sql"));

    const result = await loadAndValidateManifest(directory);
    expect(result.issues.some((issue) => issue.includes("migration file is missing"))).toBe(true);
  });

  it("reports unexpected SQL files recursively", async () => {
    const directory = await fixtureDirectory([]);
    await mkdir(resolve(directory, "forward"));
    await writeFile(resolve(directory, "forward/unlisted.sql"), "SELECT 1;");

    const result = await loadAndValidateManifest(directory);
    expect(result.issues).toContain(
      "Unexpected SQL file is not listed in the manifest: forward/unlisted.sql",
    );
  });

  it("rejects checksum mismatches", async () => {
    const directory = await fixtureDirectory([
      { id: "20270101_changed", file: "20270101_changed.sql", sql: "SELECT 1;" },
    ]);
    await writeFile(resolve(directory, "20270101_changed.sql"), "SELECT 2;");

    const result = await loadAndValidateManifest(directory);
    expect(result.issues).toContain("20270101_changed: SHA-256 checksum mismatch.");
  });

  it.each([
    "../outside.sql",
    "/tmp/outside.sql",
    "forward\\outside.sql",
    "forward/../outside.sql",
  ])("rejects unsafe migration path %s", async (file) => {
    const directory = await fixtureDirectory([]);
    const manifest = {
      formatVersion: 1,
      migrations: [{
        id: "20270101_unsafe",
        file,
        sha256: "0".repeat(64),
        transactional: true,
      }],
    };
    await writeFile(resolve(directory, "manifest.json"), JSON.stringify(manifest));

    const result = await loadAndValidateManifest(directory);
    expect(result.issues).toContain(
      "20270101_unsafe: file must be a safe relative .sql path.",
    );
  });

  it("rejects malformed manifest formats and entries", async () => {
    const directory = await fixtureDirectory([]);
    await writeFile(
      resolve(directory, "manifest.json"),
      JSON.stringify({
        formatVersion: 2,
        migrations: [{
          id: "bad id",
          file: "bad.sql",
          sha256: "invalid",
          transactional: "yes",
          extra: true,
        }],
      }),
    );

    const result = await loadAndValidateManifest(directory);
    expect(result.issues).toContain("Manifest formatVersion must be 1.");
    expect(result.issues).toContain(
      "Migration entry 1 must be an object with only supported migration fields.",
    );
  });

  it("requires justification and recovery metadata for non-transactional migrations", async () => {
    const directory = await fixtureDirectory([
      {
        id: "20270101_manual",
        file: "20270101_manual.sql",
        sql: "SELECT 1;",
        transactional: false,
      },
    ]);

    const result = await loadAndValidateManifest(directory);
    expect(result.issues).toContain(
      "20270101_manual: non-transactional migrations require justification and recovery metadata.",
    );
  });

  it("runs the plan without DATABASE_URL and with network access blocked", () => {
    const environment = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key !== "DATABASE_URL"),
    );
    const result = spawnSync(
      process.execPath,
      ["--import", networkBlockerPath, plannerPath],
      { cwd: dbRoot, env: environment, encoding: "utf8" },
    );

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Manifest and checksums are valid.");
    expect(result.stdout).toContain("No database was accessed.");
    expect(result.stderr).toBe("");
  });
});
