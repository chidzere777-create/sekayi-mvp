import { validateLedgerState } from "./ledger-state.mjs";
import { compareCollectedSchemaMetadata } from "./catalog-metadata.mjs";
import { buildSchemaVerificationMetadata, compareSchemaVerification } from "./schema-verification.mjs";

/**
 * Build ledger rows only after the supplied catalog exactly matches the
 * canonical baseline. This plans records; it never creates a table or writes
 * to PostgreSQL.
 */
export function buildBaselineAdoptionPlan({
  expectedSchema,
  collectedSchema,
  migrations,
  ordinalExceptionDeclaration = null,
  structuralReferenceSha256 = null,
}) {
  if (!Array.isArray(migrations)) {
    throw new TypeError("A validated migration list is required.");
  }
  const baselines = migrations.filter(({ kind }) => kind === "baseline");
  if (baselines.length !== 1) {
    throw new Error("Baseline adoption requires exactly one baseline migration.");
  }
  const baseline = baselines[0];
  let comparison;
  if (collectedSchema?.structuralMetadata && collectedSchema?.ordinalMetadata) {
    const expectedVerification = buildSchemaVerificationMetadata(expectedSchema);
    comparison = compareSchemaVerification({
      expectedStructural: expectedVerification.structuralMetadata,
      actualStructural: collectedSchema.structuralMetadata,
      expectedOrdinals: expectedVerification.ordinals,
      actualOrdinals: collectedSchema.ordinalMetadata,
      exceptionDeclaration: ordinalExceptionDeclaration,
      baselineId: baseline.id,
      baselineSha256: baseline.sha256,
      exceptionStructuralSha256: structuralReferenceSha256,
    });
    if (collectedSchema.unexpectedRelations?.length) {
      comparison.matches = false;
      comparison.issues.push("Catalog contains unsupported or unexpected relations.");
    }
  } else {
    comparison = compareCollectedSchemaMetadata(expectedSchema, collectedSchema);
  }
  if (!comparison.matches) {
    const paths = [
      ...(comparison.differences ?? []).map(({ path }) => path),
      ...(comparison.issues ?? []),
      ...(comparison.differences ?? []).map(({ key, expectedOrdinal, observedOrdinal }) =>
        key ? `${key} ordinal ${expectedOrdinal} != ${observedOrdinal}` : null,
      ).filter(Boolean),
    ].join(", ");
    throw new Error(
      `Refusing baseline adoption without exact schema parity.${paths ? ` Differences: ${paths}` : ""}`,
    );
  }

  const includedMigrations = (baseline.includes ?? []).map((includedId) => {
    const migration = migrations.find(({ id }) => id === includedId);
    if (!migration) {
      throw new Error(`Baseline includes unknown migration ${includedId}.`);
    }
    return migration;
  });
  const ledgerEntries = [
    {
      migrationId: baseline.id,
      checksum: baseline.sha256,
      disposition: "adopted",
    },
    ...includedMigrations.map((migration) => ({
      migrationId: migration.id,
      checksum: migration.sha256,
      disposition: "included_in_baseline",
      baselineId: baseline.id,
    })),
  ];
  const validation = validateLedgerState({ migrations, ledgerEntries });
  if (validation.issues.length > 0) {
    throw new Error(`Adoption ledger plan is inconsistent: ${validation.issues.join(" ")}`);
  }

  const migrationById = new Map(migrations.map((migration) => [migration.id, migration]));
  const rows = ledgerEntries.map((entry) => ({
    migration_id: entry.migrationId,
    filename: migrationById.get(entry.migrationId).file,
    checksum: entry.checksum,
    disposition: entry.disposition,
    baseline_id: entry.baselineId ?? null,
  }));

  return {
    baselineId: baseline.id,
    schemaFingerprint: comparison.actualSha256 ?? comparison.actualStructuralSha256,
    structuralFingerprint: comparison.actualStructuralSha256 ?? null,
    ordinalFingerprint: comparison.actualOrdinalSha256 ?? null,
    rows,
    completed: validation.completed,
  };
}
