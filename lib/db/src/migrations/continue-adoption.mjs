import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { postgresTestTarget } from "../../../../tests/support/postgres-target.mjs";
import {
  executeAdoptionContinuation,
  inspectAdoptionContinuation,
  recoverJobsMigration,
} from "./adoption-executor.mjs";
import { assertDevelopmentDatabaseIdentity } from "./development-identity.mjs";
import { developmentClientConfig, assertVerifiedTls } from "./development-db-client.mjs";

const PACKAGE_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATIONS_DIRECTORY = resolve(PACKAGE_DIRECTORY, "migrations");
const MIGRATION_MODULE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const REFERENCE_PATH = resolve(
  MIGRATION_MODULE_DIRECTORY,
  "d1e-baseline-schema-fingerprint.json",
);
const STAGE_REFERENCE_PATH = resolve(
  MIGRATION_MODULE_DIRECTORY,
  "adoption-fingerprint-stages.json",
);

function fail(message) {
  throw new Error(message);
}

function identity(target) {
  return `${target.hostname}:${target.port || "5432"}/${decodeURIComponent(target.pathname.slice(1))}`;
}

function parseArguments(args, target, env) {
  let exceptionFilename = null;
  const remaining = [...args];
  const exceptionIndex = remaining.indexOf("--ordinal-exceptions");
  if (exceptionIndex !== -1) {
    if (
      exceptionIndex !== remaining.length - 2 ||
      !/^[a-z0-9-]+\.json$/.test(remaining[exceptionIndex + 1] ?? "")
    ) {
      fail("Ordinal exceptions require one migration-reference JSON filename.");
    }
    exceptionFilename = remaining[exceptionIndex + 1];
    remaining.splice(exceptionIndex, 2);
  }

  let mode;
  let operation;
  let expectedStateToken = null;
  if (remaining[0] === "--development") {
    assertDevelopmentDatabaseIdentity(target.href, env);
    mode = "development";
    if (remaining.length === 2 && remaining[1] === "--plan") {
      operation = "plan";
    } else if (remaining.length === 2 && remaining[1] === "--recover-jobs") {
      operation = "recover-jobs";
    } else if (
      remaining.length === 4 && remaining[1] === "--continue"
      && remaining[2] === "--state-token" && /^[a-f0-9]{64}$/.test(remaining[3])
    ) {
      operation = "continue";
      expectedStateToken = remaining[3];
    }
  }
  if (remaining[0] === "--disposable-test") {
    const guarded = new URL(postgresTestTarget(process.env));
    if (
      target.href !== guarded.href ||
      !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
    ) {
      fail("Disposable continuation requires the guarded loopback PostgreSQL *_test target.");
    }
    mode = "disposable-test";
    if (remaining.length === 2 && remaining[1] === "--plan") {
      operation = "plan";
    } else if (remaining.length === 2 && remaining[1] === "--recover-jobs") {
      operation = "recover-jobs";
    } else if (
      remaining.length === 4 &&
      remaining[1] === "--continue" &&
      remaining[2] === "--state-token" &&
      /^[a-f0-9]{64}$/.test(remaining[3])
    ) {
      operation = "continue";
      expectedStateToken = remaining[3];
    }
  }
  if (!operation) {
    fail(
      "Refusing continuation: only guarded --disposable-test execution is enabled; Production execution is disabled.",
    );
  }
  return { mode, operation, expectedStateToken, exceptionFilename };
}

async function main() {
  const developmentMode = process.argv.includes("--development");
  const targetValue = developmentMode ? process.env.DATABASE_URL : process.env.SEKAYI_ADOPTION_DATABASE_URL;
  if (!targetValue) {
    fail(developmentMode
      ? "Replit Development DATABASE_URL is required."
      : "Set SEKAYI_ADOPTION_DATABASE_URL explicitly; DATABASE_URL fallback is disabled.");
  }
  let target;
  try {
    target = new URL(targetValue);
  } catch {
    fail("SEKAYI_ADOPTION_DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    !target.pathname.slice(1) ||
    target.hash ||
    (!developmentMode && target.search) ||
    (developmentMode && (
      [...target.searchParams.keys()].length > 1 ||
      (target.search && (
        [...target.searchParams.keys()][0] !== "sslmode" ||
        !["disable", "require", "verify-ca", "verify-full"].includes(target.searchParams.get("sslmode"))
      ))
    ))
  ) {
    fail("Continuation target must be a PostgreSQL URL with a database path and only an optional recognized sslmode setting in Development mode.");
  }
  const { mode, operation, expectedStateToken, exceptionFilename } =
    parseArguments(process.argv.slice(2), target, process.env);
  const ordinalExceptionDeclaration = exceptionFilename
    ? JSON.parse(await readFile(resolve(MIGRATION_MODULE_DIRECTORY, exceptionFilename), "utf8"))
    : null;
  if (ordinalExceptionDeclaration && ordinalExceptionDeclaration.reviewStatus !== "approved") {
    fail("Ordinal exception declaration is not approved; exact column-order differences remain blocked.");
  }

  const client = new pg.Client({
    ...(mode === "development"
      ? developmentClientConfig(target.href)
      : { connectionString: target.href, connectionTimeoutMillis: 5_000 }),
    application_name: "sekayi-explicit-adoption-continuation",
  });
  try {
    await client.connect();
    if (mode === "development") assertVerifiedTls(client);
    const options = {
      targetUrl: target.href,
      targetConfirmation: identity(target),
      migrationsDirectory: MIGRATIONS_DIRECTORY,
      referencePath: REFERENCE_PATH,
      stageReferencePath: STAGE_REFERENCE_PATH,
      ordinalExceptionDeclaration,
    };
    let result;
    if (operation === "plan") {
      result = await inspectAdoptionContinuation(client, options);
    } else if (operation === "recover-jobs") {
      result = await recoverJobsMigration(client, options);
    } else {
      result = await executeAdoptionContinuation(client, {
        ...options,
        expectedStateToken,
      });
    }
    console.log(
      JSON.stringify({
        mode,
        operation,
        databaseName: result.databaseName,
        stage: result.stage,
        nextMigration: result.nextMigration ?? null,
        applied: result.applied ?? null,
        completed: result.completed ?? false,
        recoveryStatus: result.recoveryStatus ?? null,
        fingerprints: result.fingerprints,
        stateToken: result.stateToken,
      }),
    );
  } finally {
    await client.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
