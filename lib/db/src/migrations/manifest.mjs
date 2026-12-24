import { createHash } from "node:crypto";
import {
  lstat,
  readFile,
  readdir,
  realpath,
} from "node:fs/promises";
import {
  basename,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { validateLedgerState } from "./ledger-state.mjs";

const MIGRATION_ID_PATTERN = /^\d{8}_[a-z0-9]+(?:_[a-z0-9]+)*$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const TRANSACTION_NOTE_KEYS = new Set(["justification", "recovery"]);
const TRANSACTION_OWNERS = new Set(["runner", "migration_file"]);
const ENTRY_KEYS = new Set([
  "id",
  "file",
  "sha256",
  "transactional",
  "transactionOwner",
  "transactionNotes",
  "kind",
  "requires",
  "includes",
]);
const MIGRATION_KINDS = new Set(["baseline", "migration"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value, allowed) {
  return Object.keys(value).every((key) => allowed.has(key));
}

function isInside(parent, child) {
  const pathFromParent = relative(parent, child);
  return pathFromParent === "" ||
    (pathFromParent !== ".." &&
      !pathFromParent.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromParent));
}

function validateRelativeSqlPath(file) {
  if (
    typeof file !== "string" ||
    file.length === 0 ||
    file.includes("\\") ||
    isAbsolute(file) ||
    file.split("/").some((part) => !part || part === "." || part === "..") ||
    !file.toLowerCase().endsWith(".sql")
  ) {
    return false;
  }
  return true;
}

function validateTransactionMetadata(entry, issues) {
  if (
    entry.transactionOwner !== undefined &&
    !TRANSACTION_OWNERS.has(entry.transactionOwner)
  ) {
    issues.push(`${entry.id}: transactionOwner must be runner or migration_file.`);
  }

  if (entry.transactional) {
    if (entry.transactionNotes !== undefined) {
      issues.push(`${entry.id}: transactionNotes are only valid when transactional is false.`);
    }
    return;
  }

  if (entry.transactionOwner !== undefined) {
    issues.push(`${entry.id}: non-transactional migrations cannot declare a transaction owner.`);
  }

  const metadata = entry.transactionNotes;
  if (!isRecord(metadata) || !hasOnlyKeys(metadata, TRANSACTION_NOTE_KEYS)) {
    issues.push(`${entry.id}: non-transactional migrations require justification and recovery metadata.`);
    return;
  }

  for (const key of TRANSACTION_NOTE_KEYS) {
    if (typeof metadata[key] !== "string" || metadata[key].trim().length < 10) {
      issues.push(`${entry.id}: transactionNotes.${key} must contain at least 10 non-whitespace characters.`);
    }
  }
}

async function inspectSqlFiles(root, issues) {
  const found = new Set();

  async function visit(directory, prefix = "") {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      issues.push(`Unable to read migrations directory: ${error.message}`);
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const fullPath = resolve(directory, entry.name);

      if (entry.isSymbolicLink()) {
        issues.push(`Symbolic links are not allowed in the migrations tree: ${relativePath}`);
        continue;
      }
      if (entry.isDirectory()) {
        await visit(fullPath, relativePath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".sql")) {
        found.add(relativePath);
      }
    }
  }

  await visit(root);
  return found;
}

/**
 * Load and validate the manifest without importing the database package,
 * reading DATABASE_URL, or opening a network connection.
 */
export async function loadAndValidateManifest(migrationsDirectory) {
  const issues = [];
  let root;
  try {
    root = await realpath(migrationsDirectory);
  } catch (error) {
    return {
      migrations: [],
      issues: [`Migrations directory does not exist: ${error.message}`],
    };
  }

  const manifestPath = resolve(root, "manifest.json");
  let rawManifest;
  try {
    const manifestStats = await lstat(manifestPath);
    const realManifestPath = await realpath(manifestPath);
    if (manifestStats.isSymbolicLink() || !isInside(root, realManifestPath)) {
      return {
        migrations: [],
        issues: ["manifest.json must be a regular file inside the migrations directory."],
      };
    }
    rawManifest = await readFile(manifestPath, "utf8");
  } catch (error) {
    return {
      migrations: [],
      issues: [`Unable to read manifest.json: ${error.message}`],
    };
  }

  let manifest;
  try {
    manifest = JSON.parse(rawManifest);
  } catch (error) {
    return {
      migrations: [],
      issues: [`manifest.json is not valid JSON: ${error.message}`],
    };
  }

  if (!isRecord(manifest) || !hasOnlyKeys(manifest, new Set(["formatVersion", "migrations"]))) {
    issues.push("Manifest must be an object containing only formatVersion and migrations.");
  }
  if (manifest?.formatVersion !== 1) {
    issues.push("Manifest formatVersion must be 1.");
  }
  if (!Array.isArray(manifest?.migrations)) {
    issues.push("Manifest migrations must be an array.");
  }

  const entries = Array.isArray(manifest?.migrations) ? manifest.migrations : [];
  const ids = new Set();
  const files = new Set();
  const migrations = [];

  for (const [index, entry] of entries.entries()) {
    const label = `Migration entry ${index + 1}`;
    if (!isRecord(entry) || !hasOnlyKeys(entry, ENTRY_KEYS)) {
      issues.push(`${label} must be an object with only supported migration fields.`);
      continue;
    }

    if (typeof entry.id !== "string" || !MIGRATION_ID_PATTERN.test(entry.id)) {
      issues.push(`${label}: id must use YYYYMMDD_lowercase_slug format.`);
    } else if (ids.has(entry.id)) {
      issues.push(`${entry.id}: duplicate migration ID.`);
    } else {
      ids.add(entry.id);
    }

    if (!validateRelativeSqlPath(entry.file)) {
      issues.push(`${entry.id || label}: file must be a safe relative .sql path.`);
    } else {
      if (basename(entry.file, ".sql") !== entry.id) {
        issues.push(`${entry.id}: file basename must match the migration ID.`);
      }
      if (files.has(entry.file)) {
        issues.push(`${entry.id}: duplicate migration filename ${entry.file}.`);
      } else {
        files.add(entry.file);
      }
    }

    if (typeof entry.sha256 !== "string" || !SHA256_PATTERN.test(entry.sha256)) {
      issues.push(`${entry.id || label}: sha256 must be 64 lowercase hexadecimal characters.`);
    }
    if (typeof entry.transactional !== "boolean") {
      issues.push(`${entry.id || label}: transactional must be a boolean.`);
    } else {
      validateTransactionMetadata(entry, issues);
    }
    if (entry.kind !== undefined && !MIGRATION_KINDS.has(entry.kind)) {
      issues.push(`${entry.id || label}: kind must be baseline or migration.`);
    }
    for (const field of ["requires", "includes"]) {
      if (
        entry[field] !== undefined &&
        (!Array.isArray(entry[field]) ||
          !entry[field].every((value) => typeof value === "string"))
      ) {
        issues.push(`${entry.id || label}: ${field} must be an array of migration IDs.`);
      }
    }

    if (!validateRelativeSqlPath(entry.file)) continue;

    const migrationPath = resolve(root, entry.file);
    if (!isInside(root, migrationPath)) {
      issues.push(`${entry.id || label}: migration path escapes the migrations directory.`);
      continue;
    }

    let stats;
    try {
      const pathParts = entry.file.split("/");
      let currentPath = root;
      for (const part of pathParts) {
        currentPath = resolve(currentPath, part);
        const partStats = await lstat(currentPath);
        if (partStats.isSymbolicLink()) {
          throw new Error("symbolic link in migration path");
        }
      }
      stats = await lstat(migrationPath);
      const realMigrationPath = await realpath(migrationPath);
      if (!isInside(root, realMigrationPath)) {
        issues.push(`${entry.id || label}: migration resolves outside the migrations directory.`);
        continue;
      }
    } catch (error) {
      issues.push(`${entry.id || label}: migration file is missing or unsafe (${error.message}).`);
      continue;
    }
    if (!stats.isFile()) {
      issues.push(`${entry.id || label}: migration path is not a regular file.`);
      continue;
    }

    const bytes = await readFile(migrationPath);
    const actualSha256 = createHash("sha256").update(bytes).digest("hex");
    if (SHA256_PATTERN.test(entry.sha256) && actualSha256 !== entry.sha256) {
      issues.push(`${entry.id || label}: SHA-256 checksum mismatch.`);
    }

    migrations.push({
      id: entry.id,
      file: entry.file,
      sha256: entry.sha256,
      transactional: entry.transactional,
      kind: entry.kind ?? "migration",
      requires: entry.requires ?? [],
      includes: entry.includes ?? [],
      ...(entry.transactionOwner
        ? { transactionOwner: entry.transactionOwner }
        : {}),
      ...(entry.transactionNotes
        ? { transactionNotes: { ...entry.transactionNotes } }
        : {}),
    });
  }

  const onDiskSqlFiles = await inspectSqlFiles(root, issues);
  for (const file of [...onDiskSqlFiles].sort()) {
    if (!files.has(file)) issues.push(`Unexpected SQL file is not listed in the manifest: ${file}`);
  }

  migrations.sort((a, b) => a.id.localeCompare(b.id));
  const stateShape = validateLedgerState({
    migrations: migrations.map(({ id, sha256, kind, requires, includes }) => ({
      id,
      sha256,
      kind,
      requires,
      includes,
    })),
    ledgerEntries: [],
  });
  issues.push(...stateShape.issues);
  return { migrations, issues };
}
