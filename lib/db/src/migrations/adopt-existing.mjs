import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { postgresTestTarget } from "../../../../tests/support/postgres-target.mjs";
import { executeBaselineAdoption } from "./adoption-executor.mjs";
import { assertDevelopmentDatabaseIdentity } from "./development-identity.mjs";
import { developmentClientConfig, assertVerifiedTls } from "./development-db-client.mjs";

const PACKAGE_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATIONS_DIRECTORY = resolve(PACKAGE_DIRECTORY, "migrations");
const FINGERPRINT_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "d1e-baseline-schema-fingerprint.json",
);
const STAGE_FINGERPRINT_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "adoption-fingerprint-stages.json",
);

function fail(message) {
  throw new Error(message);
}

function targetIdentity(target) {
  const database = decodeURIComponent(target.pathname.slice(1));
  return `${target.hostname}:${target.port || "5432"}/${database}`;
}

function parseMode(args, target, env) {
  let exceptionFilename = null;
  const modeArgs = [...args];
  const exceptionIndex = modeArgs.indexOf("--ordinal-exceptions");
  if (exceptionIndex !== -1) {
    if (
      ![3, 4].includes(modeArgs.length) ||
      exceptionIndex !== modeArgs.length - 2 ||
      exceptionIndex < 1 ||
      !/^[a-z0-9-]+\.json$/.test(modeArgs[exceptionIndex + 1] ?? "")
    ) {
      fail("Ordinal exceptions require one migration-reference JSON filename.");
    }
    exceptionFilename = modeArgs[exceptionIndex + 1];
    modeArgs.splice(exceptionIndex, 2);
  }

  if (modeArgs.length === 1 && modeArgs[0] === "--development") {
    assertDevelopmentDatabaseIdentity(target.href, env);
    return { mode: "development", exceptionFilename };
  }

  if (modeArgs.length === 1 && modeArgs[0] === "--disposable-test") {
    const guardedTarget = new URL(postgresTestTarget(process.env));
    if (
      target.href !== guardedTarget.href ||
      !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
    ) {
      fail("Disposable adoption tests require the guarded loopback PostgreSQL *_test target.");
    }
    return { mode: "disposable-test", exceptionFilename };
  }

  fail(
    "Refusing adoption: only guarded --disposable-test execution is enabled; Production execution is disabled.",
  );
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
    fail("Adoption target must be a PostgreSQL URL with a database path and only an optional recognized sslmode setting in Development mode.");
  }
  const { mode, exceptionFilename } = parseMode(process.argv.slice(2), target, process.env);
  const ordinalExceptionDeclaration = exceptionFilename
    ? JSON.parse(await readFile(resolve(dirname(fileURLToPath(import.meta.url)), exceptionFilename), "utf8"))
    : null;
  if (ordinalExceptionDeclaration && ordinalExceptionDeclaration.reviewStatus !== "approved") {
    fail("Ordinal exception declaration is not approved; exact column-order differences remain blocked.");
  }
  const client = new pg.Client({
    ...(mode === "development"
      ? developmentClientConfig(target.href)
      : { connectionString: target.href, connectionTimeoutMillis: 5_000 }),
    application_name: "sekayi-explicit-baseline-adoption",
  });
  try {
    await client.connect();
    if (mode === "development") assertVerifiedTls(client);
    const result = await executeBaselineAdoption(client, {
      targetUrl: target.href,
      targetConfirmation: targetIdentity(target),
      migrationsDirectory: MIGRATIONS_DIRECTORY,
      referencePath: FINGERPRINT_PATH,
      stageReferencePath: STAGE_FINGERPRINT_PATH,
      ordinalExceptionDeclaration,
    });
    console.log(
      `Adoption verified for ${result.databaseName} (${mode}); baseline=${result.baselineDisposition}; completed=${result.completed.join(",")}.`,
    );
  } finally {
    await client.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
