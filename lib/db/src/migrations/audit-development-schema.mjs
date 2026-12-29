import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { collectSchemaMetadata } from "./catalog-metadata.mjs";
import { buildSchemaVerificationMetadata, fingerprintStructuralMetadata } from "./schema-verification.mjs";
import { assertDevelopmentDatabaseIdentity } from "./development-identity.mjs";
import { developmentClientConfig } from "./development-db-client.mjs";

const directory = dirname(fileURLToPath(import.meta.url));
const reference = JSON.parse(await readFile(resolve(directory, "d1e-baseline-schema-fingerprint.json"), "utf8"));
const url = process.env.DATABASE_URL;
if (!url) throw new Error("Replit Development DATABASE_URL is required.");
const identity = assertDevelopmentDatabaseIdentity(url, process.env);
const client = new pg.Client({
  ...developmentClientConfig(url),
  application_name: "sekayi-read-only-baseline-structural-audit",
});
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  try {
    const actual = await collectSchemaMetadata(client);
    const expected = buildSchemaVerificationMetadata(reference.metadata);
    if (expected.issues.length) throw new Error("Baseline reference invalid: " + expected.issues.join(" "));
    const expectedStructural = fingerprintStructuralMetadata(expected.structuralMetadata);
    const actualStructural = actual.structuralFingerprint;
    const expectedOrdinals = new Map(expected.ordinals.map((item) => [
      item.schema + "." + item.table + "." + item.column, item.ordinal,
    ]));
    const actualOrdinals = new Map(actual.ordinalMetadata.map((item) => [
      item.schema + "." + item.table + "." + item.column, item.ordinal,
    ]));
    const keys = [...new Set([...expectedOrdinals.keys(), ...actualOrdinals.keys()])].sort();
    const ordinalDifferences = keys.flatMap((key) => {
      const expectedOrdinal = expectedOrdinals.get(key) ?? null;
      const observedOrdinal = actualOrdinals.get(key) ?? null;
      return expectedOrdinal === observedOrdinal ? [] : [{ column: key, expected: expectedOrdinal, observed: observedOrdinal }];
    });
    const report = {
      mode: "read-only",
      endpointIdentity: identity,
      transportSecurity: "Replit-managed endpoint; TLS not asserted by this audit",
      postgresMajorVersion: actual.metadata.postgresMajorVersion,
      structuralMatch: Boolean(expectedStructural.sha256 && actualStructural.sha256 && expectedStructural.sha256 === actualStructural.sha256),
      expectedStructuralSha256: expectedStructural.sha256,
      actualStructuralSha256: actualStructural.sha256,
      expectedSchemaSha256: reference.sha256,
      actualSchemaSha256: actual.structuralFingerprint.sha256,
      ordinalDifferenceCount: ordinalDifferences.length,
      ordinalDifferences,
      unexpectedRelations: actual.unexpectedRelations,
      structuralIssues: actual.structuralFingerprint.issues,
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await client.query("ROLLBACK");
  }
} finally {
  await client.end();
}
