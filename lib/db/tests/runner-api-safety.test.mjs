import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runnerPath = resolve(packageDirectory, "src/migrations/runner.mjs");

describe("migration runner API boundary", () => {
  it("does not export the internal client-based migration executor", async () => {
    const runner = await import("../src/migrations/runner.mjs");
    expect(runner).not.toHaveProperty("applyMigrationPlan");
  });

  it("rejects execution before connecting when the disposable-target opt-in is absent", () => {
    const environment = { ...process.env };
    delete environment.MARKETPLACE_POSTGRES_TESTS;
    delete environment.MARKETPLACE_TEST_DATABASE_KIND;
    delete environment.MARKETPLACE_TEST_DATABASE_URL;

    const result = spawnSync(process.execPath, [runnerPath], {
      cwd: packageDirectory,
      env: environment,
      encoding: "utf8",
    });

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      "PostgreSQL checks require MARKETPLACE_POSTGRES_TESTS=1.",
    );
    expect(result.stderr).not.toContain("connect");
  });

  it("rejects a non-loopback target before creating a PostgreSQL client", () => {
    const environment = {
      ...process.env,
      MARKETPLACE_POSTGRES_TESTS: "1",
      MARKETPLACE_TEST_DATABASE_KIND: "disposable-development",
      MARKETPLACE_TEST_DATABASE_URL:
        "postgresql://test@db.invalid:5432/sekayi_test",
    };

    const result = spawnSync(process.execPath, [runnerPath], {
      cwd: packageDirectory,
      env: environment,
      encoding: "utf8",
    });

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /refuse production\/deployment environments|Only loopback PostgreSQL databases/,
    );
    expect(result.stderr).not.toContain("connect ECONN");
  });
});
