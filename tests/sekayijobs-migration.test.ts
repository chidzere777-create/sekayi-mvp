import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadAndValidateManifest } from "../lib/db/src/migrations/manifest.mjs";

describe("SekayiJobs additive migration metadata", () => {
  it("registers the transactional Jobs migration after the D1E baseline and Marketplace ownership migration", async () => {
    const directory = resolve(process.cwd(), "lib/db/migrations");
    const { migrations, issues } = await loadAndValidateManifest(directory);
    expect(issues).toEqual([]);
    const migration = migrations.find((item) => item.id === "20261222_sekayijobs_foundation");
    expect(migration).toMatchObject({
      file: "20261222_sekayijobs_foundation.sql",
      transactional: true,
      transactionOwner: "runner",
      kind: "migration",
      requires: [
        "00000000_sekayi_baseline_v1",
        "20261222_add_marketplace_owner_credentials",
      ],
    });
    expect(migration?.sha256).toBe("3eacf39e22d1a7ce24db3e3673c5c49710badeecde83f3247ccc5a12d81cbe07");
  });

  it("creates Jobs objects additively without destructive DDL", async () => {
    const sql = await readFile(resolve(process.cwd(), "lib/db/migrations/20261222_sekayijobs_foundation.sql"), "utf8");
    expect(sql).not.toMatch(/^\s*(BEGIN|COMMIT)\s*;/m);
    expect(sql).toContain("CREATE TABLE jobs_employer_profiles");
    expect(sql).toContain("CREATE TABLE jobs_candidate_profiles");
    expect(sql).toContain("CREATE TABLE jobs_applications");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\s+(TABLE|SCHEMA)\b/i);
  });
});
