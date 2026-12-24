import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const baselinePath = resolve(packageDirectory, "migrations/00000000_sekayi_baseline_v1.sql");
const baseline = await readFile(baselinePath, "utf8");
const environment = { ...process.env };
delete environment.DATABASE_URL;

const generated = spawnSync(
  "pnpm",
  [
    "exec",
    "drizzle-kit",
    "export",
    "--dialect",
    "postgresql",
    "--schema",
    "./src/schema/baseline.ts",
  ],
  { cwd: packageDirectory, env: environment, encoding: "utf8" },
);

if (generated.error) throw generated.error;
if (generated.status !== 0) {
  throw new Error(`Drizzle baseline export failed: ${generated.stderr.trim()}`);
}
if (generated.stdout !== baseline) {
  throw new Error("Tracked baseline SQL differs from the current default Drizzle schema export.");
}

const checks = [
  ["tables", /^CREATE TABLE /gm, 33],
  ["foreign keys", /^ALTER TABLE .* ADD CONSTRAINT .* FOREIGN KEY /gm, 45],
  ["indexes", /^CREATE (?:UNIQUE )?INDEX /gm, 32],
];
for (const [label, pattern, expected] of checks) {
  const actual = [...baseline.matchAll(pattern)].length;
  if (actual !== expected) {
    throw new Error(`Baseline ${label} count was ${actual}; expected ${expected}.`);
  }
}
for (const required of [
  '"bulk_import_key" uuid',
  '"products_bulk_import_key_unique"',
  'CREATE TABLE "workers_disputes"',
  'CREATE TABLE "workers_dispute_entries"',
  'CREATE TABLE "workers_dispute_evidence"',
]) {
  if (!baseline.includes(required)) {
    throw new Error(`Baseline is missing the historical final-schema effect: ${required}.`);
  }
}

for (const excluded of [
  '"owner_credential_hash"',
  '"recovery_code_hash"',
  '"buyers_owner_credential_hash_unique"',
  '"buyers_recovery_code_hash_unique"',
  '"sellers_owner_credential_hash_unique"',
  '"sellers_recovery_code_hash_unique"',
  'CREATE TABLE "jobs_employer_profiles"',
]) {
  if (baseline.includes(excluded)) {
    throw new Error(`Historical baseline unexpectedly contains a later migration effect: ${excluded}.`);
  }
}

console.log("Historical D1E baseline matches its pre-ownership, pre-Jobs Drizzle schema: 33 tables, 45 foreign keys, 32 explicit indexes.");
