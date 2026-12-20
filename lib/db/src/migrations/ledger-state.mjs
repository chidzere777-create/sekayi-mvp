const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const MIGRATION_ID_PATTERN = /^\d{8}_[a-z0-9]+(?:_[a-z0-9]+)*$/;
const KINDS = new Set(["baseline", "migration"]);
const DISPOSITIONS = new Set([
  "applied",
  "adopted",
  "included_in_baseline",
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/**
 * Validate normalized manifest metadata against ledger rows. This module is
 * database-free: it does not read files, inspect environment variables, or
 * connect to PostgreSQL.
 *
 * Migration shape:
 *   { id, sha256, kind: "baseline"|"migration", requires?: string[],
 *     includes?: string[] }
 *
 * Ledger shape:
 *   { migrationId, checksum, disposition, baselineId? }
 */
export function validateLedgerState({ migrations, ledgerEntries }) {
  const issues = [];
  if (!Array.isArray(migrations)) {
    return { issues: ["migrations must be an array."], ready: [], blocked: [] };
  }
  if (!Array.isArray(ledgerEntries)) {
    return { issues: ["ledgerEntries must be an array."], ready: [], blocked: [] };
  }

  const migrationById = new Map();
  for (const [index, migration] of migrations.entries()) {
    const label = `Migration ${index + 1}`;
    if (!isRecord(migration)) {
      issues.push(`${label} must be an object.`);
      continue;
    }
    if (
      typeof migration.id !== "string" ||
      !MIGRATION_ID_PATTERN.test(migration.id)
    ) {
      issues.push(`${label} has an invalid id.`);
      continue;
    }
    if (migrationById.has(migration.id)) {
      issues.push(`${migration.id}: duplicate manifest migration ID.`);
      continue;
    }
    if (!SHA256_PATTERN.test(migration.sha256 || "")) {
      issues.push(`${migration.id}: invalid manifest checksum.`);
    }
    if (!KINDS.has(migration.kind)) {
      issues.push(`${migration.id}: kind must be baseline or migration.`);
    }
    if (migration.requires !== undefined && !stringList(migration.requires)) {
      issues.push(`${migration.id}: requires must be an array of migration IDs.`);
    }
    if (migration.includes !== undefined && !stringList(migration.includes)) {
      issues.push(`${migration.id}: includes must be an array of migration IDs.`);
    }
    migrationById.set(migration.id, {
      ...migration,
      requires: migration.requires ?? [],
      includes: migration.includes ?? [],
    });
  }

  const baselines = [...migrationById.values()].filter(
    (migration) => migration.kind === "baseline",
  );
  if (baselines.length > 1) {
    issues.push("Only one baseline may be present in a migration plan.");
  }

  const includedBy = new Map();
  for (const migration of migrationById.values()) {
    if (migration.kind !== "baseline" && migration.includes.length > 0) {
      issues.push(`${migration.id}: only a baseline may include migrations.`);
    }
    const localIncludes = new Set();
    for (const includedId of migration.includes) {
      if (localIncludes.has(includedId)) {
        issues.push(`${migration.id}: duplicate included migration ${includedId}.`);
        continue;
      }
      localIncludes.add(includedId);
      const included = migrationById.get(includedId);
      if (!included) {
        issues.push(`${migration.id}: includes unknown migration ${includedId}.`);
        continue;
      }
      if (included.kind !== "migration") {
        issues.push(`${migration.id}: may include only forward migrations.`);
        continue;
      }
      if (includedBy.has(includedId)) {
        issues.push(`${includedId}: included by more than one baseline.`);
        continue;
      }
      includedBy.set(includedId, migration.id);
    }

    const localRequirements = new Set();
    for (const requiredId of migration.requires) {
      if (localRequirements.has(requiredId)) {
        issues.push(`${migration.id}: duplicate prerequisite ${requiredId}.`);
        continue;
      }
      localRequirements.add(requiredId);
      if (!migrationById.has(requiredId)) {
        issues.push(`${migration.id}: requires unknown migration ${requiredId}.`);
      }
      if (requiredId === migration.id) {
        issues.push(`${migration.id}: cannot require itself.`);
      }
    }
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) {
      issues.push(`${id}: prerequisite cycle detected.`);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    const migration = migrationById.get(id);
    for (const requiredId of migration?.requires ?? []) {
      if (migrationById.has(requiredId)) visit(requiredId);
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of migrationById.keys()) visit(id);

  const ledgerById = new Map();
  for (const [index, entry] of ledgerEntries.entries()) {
    const label = `Ledger entry ${index + 1}`;
    if (!isRecord(entry) || typeof entry.migrationId !== "string") {
      issues.push(`${label} must contain a migrationId.`);
      continue;
    }
    if (ledgerById.has(entry.migrationId)) {
      issues.push(`${entry.migrationId}: duplicate ledger entry.`);
      continue;
    }
    ledgerById.set(entry.migrationId, entry);

    const migration = migrationById.get(entry.migrationId);
    if (!migration) {
      issues.push(`${entry.migrationId}: unknown ledger migration ID.`);
      continue;
    }
    if (!SHA256_PATTERN.test(entry.checksum || "")) {
      issues.push(`${entry.migrationId}: invalid ledger checksum.`);
    } else if (
      SHA256_PATTERN.test(migration.sha256 || "") &&
      entry.checksum !== migration.sha256
    ) {
      issues.push(`${entry.migrationId}: ledger checksum does not match manifest.`);
    }
    if (!DISPOSITIONS.has(entry.disposition)) {
      issues.push(`${entry.migrationId}: invalid ledger disposition.`);
      continue;
    }
    if (migration.kind === "baseline") {
      if (!["applied", "adopted"].includes(entry.disposition)) {
        issues.push(`${entry.migrationId}: baseline disposition must be applied or adopted.`);
      }
      if (entry.baselineId !== undefined) {
        issues.push(`${entry.migrationId}: a baseline cannot reference another baseline.`);
      }
    } else if (entry.disposition === "adopted") {
      issues.push(`${entry.migrationId}: only a baseline may be adopted.`);
    } else if (
      entry.disposition === "included_in_baseline" &&
      typeof entry.baselineId !== "string"
    ) {
      issues.push(`${entry.migrationId}: included migrations require baselineId.`);
    } else if (
      entry.disposition === "applied" &&
      entry.baselineId !== undefined
    ) {
      issues.push(`${entry.migrationId}: applied migrations cannot reference a baseline.`);
    }
  }

  for (const [migrationId, entry] of ledgerById) {
    if (entry.disposition !== "included_in_baseline") continue;
    const expectedBaselineId = includedBy.get(migrationId);
    if (!expectedBaselineId || entry.baselineId !== expectedBaselineId) {
      issues.push(`${migrationId}: ledger baseline relationship does not match manifest.`);
      continue;
    }
    const baselineEntry = ledgerById.get(expectedBaselineId);
    if (!baselineEntry || !["applied", "adopted"].includes(baselineEntry.disposition)) {
      issues.push(`${migrationId}: included baseline is not recorded as applied or adopted.`);
    }
  }

  const completed = new Set();
  for (const [id, entry] of ledgerById) {
    if (["applied", "adopted"].includes(entry.disposition)) completed.add(id);
    if (
      entry.disposition === "included_in_baseline" &&
      entry.baselineId &&
      ["applied", "adopted"].includes(ledgerById.get(entry.baselineId)?.disposition)
    ) {
      completed.add(id);
    }
  }

  for (const [id, entry] of ledgerById) {
    const migration = migrationById.get(id);
    if (!migration || !["applied", "adopted"].includes(entry.disposition)) continue;
    for (const requiredId of migration.requires) {
      if (!completed.has(requiredId)) {
        issues.push(`${id}: recorded before prerequisite ${requiredId}.`);
      }
    }
  }

  for (const baseline of baselines) {
    const baselineEntry = ledgerById.get(baseline.id);
    if (baselineEntry && ["applied", "adopted"].includes(baselineEntry.disposition)) {
      for (const includedId of baseline.includes) {
        const includedEntry = ledgerById.get(includedId);
        if (
          !includedEntry ||
          includedEntry.disposition !== "included_in_baseline" ||
          includedEntry.baselineId !== baseline.id
        ) {
          issues.push(`${includedId}: missing baseline-inclusion ledger record.`);
        }
      }
    }
  }

  const pending = [...migrationById.values()]
    .filter((migration) => !ledgerById.has(migration.id) && !includedBy.has(migration.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const ready = [];
  const blocked = [];
  for (const migration of pending) {
    const missingPrerequisites = migration.requires.filter(
      (requiredId) => !completed.has(requiredId),
    );
    if (missingPrerequisites.length > 0) {
      blocked.push({ id: migration.id, missingPrerequisites });
    } else {
      ready.push(migration.id);
    }
  }

  return {
    issues: [...new Set(issues)],
    ready,
    blocked,
    completed: [...completed].sort((a, b) => a.localeCompare(b)),
  };
}
