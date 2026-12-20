import { createHash } from "node:crypto";

const INTEGER_TEXT_PATTERN = /^-?\d+$/;
const CONSTRAINT_KINDS = new Set([
  "primary_key",
  "foreign_key",
  "unique",
  "check",
  "exclusion",
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  return (
    isRecord(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isIntegerText(value) {
  return typeof value === "string" && INTEGER_TEXT_PATTERN.test(value);
}

function addDuplicateNameIssues(items, getKey, label, issues) {
  const seen = new Set();
  for (const item of items) {
    const key = getKey(item);
    if (seen.has(key)) issues.push(`${label}: duplicate ${key}.`);
    seen.add(key);
  }
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Validate and canonicalize catalog metadata supplied by a caller.
 * This function never reads the filesystem, environment, or a database.
 */
export function canonicalizeSchemaMetadata(metadata) {
  const issues = [];
  const topKeys = [
    "formatVersion",
    "postgresMajorVersion",
    "extensions",
    "schemas",
    "sequences",
  ];
  if (!hasExactKeys(metadata, topKeys)) {
    return {
      canonicalMetadata: null,
      canonicalJson: null,
      issues: ["Fingerprint metadata must contain exactly the supported top-level fields."],
    };
  }
  if (metadata.formatVersion !== 1) {
    issues.push("formatVersion must be 1.");
  }
  if (!Number.isInteger(metadata.postgresMajorVersion) || metadata.postgresMajorVersion < 1) {
    issues.push("postgresMajorVersion must be a positive integer.");
  }
  for (const field of ["extensions", "schemas", "sequences"]) {
    if (!Array.isArray(metadata[field])) issues.push(`${field} must be an array.`);
  }
  if (issues.length > 0) {
    return { canonicalMetadata: null, canonicalJson: null, issues };
  }

  const extensions = [];
  for (const [index, extension] of metadata.extensions.entries()) {
    const label = `extensions[${index}]`;
    if (
      !hasExactKeys(extension, ["name", "version", "schema"]) ||
      !nonEmptyString(extension.name) ||
      !nonEmptyString(extension.version) ||
      !nonEmptyString(extension.schema)
    ) {
      issues.push(`${label} is incomplete or malformed.`);
      continue;
    }
    extensions.push({
      name: extension.name,
      version: extension.version,
      schema: extension.schema,
    });
  }
  addDuplicateNameIssues(
    extensions,
    (extension) => `${extension.schema}.${extension.name}`,
    "extensions",
    issues,
  );

  const schemas = [];
  for (const [schemaIndex, schema] of metadata.schemas.entries()) {
    const schemaLabel = `schemas[${schemaIndex}]`;
    if (
      !hasExactKeys(schema, ["name", "tables"]) ||
      !nonEmptyString(schema.name) ||
      !Array.isArray(schema.tables)
    ) {
      issues.push(`${schemaLabel} is incomplete or malformed.`);
      continue;
    }
    const tables = [];
    for (const [tableIndex, table] of schema.tables.entries()) {
      const tableLabel = `${schemaLabel}.tables[${tableIndex}]`;
      if (
        !hasExactKeys(table, ["name", "columns", "constraints", "indexes"]) ||
        !nonEmptyString(table.name) ||
        !Array.isArray(table.columns) ||
        !Array.isArray(table.constraints) ||
        !Array.isArray(table.indexes)
      ) {
        issues.push(`${tableLabel} is incomplete or malformed.`);
        continue;
      }

      const columns = [];
      for (const [columnIndex, column] of table.columns.entries()) {
        const label = `${tableLabel}.columns[${columnIndex}]`;
        if (
          !hasExactKeys(column, [
            "name",
            "ordinal",
            "type",
            "nullable",
            "defaultExpression",
            "generated",
            "identity",
          ]) ||
          !nonEmptyString(column.name) ||
          !Number.isInteger(column.ordinal) ||
          column.ordinal < 1 ||
          !nonEmptyString(column.type) ||
          typeof column.nullable !== "boolean" ||
          !(column.defaultExpression === null || typeof column.defaultExpression === "string") ||
          typeof column.generated !== "boolean" ||
          typeof column.identity !== "boolean"
        ) {
          issues.push(`${label} is incomplete or malformed.`);
          continue;
        }
        columns.push({ ...column });
      }
      addDuplicateNameIssues(columns, (column) => column.name, `${tableLabel}.columns`, issues);
      const ordinals = new Set();
      for (const column of columns) {
        if (ordinals.has(column.ordinal)) {
          issues.push(`${tableLabel}.columns: duplicate ordinal ${column.ordinal}.`);
        }
        ordinals.add(column.ordinal);
      }
      columns.sort((a, b) => a.ordinal - b.ordinal || a.name.localeCompare(b.name));

      const constraints = [];
      for (const [constraintIndex, constraint] of table.constraints.entries()) {
        const label = `${tableLabel}.constraints[${constraintIndex}]`;
        if (
          !hasExactKeys(constraint, [
            "name",
            "kind",
            "definition",
            "validated",
            "deferrable",
            "initiallyDeferred",
          ]) ||
          !nonEmptyString(constraint.name) ||
          !CONSTRAINT_KINDS.has(constraint.kind) ||
          !nonEmptyString(constraint.definition) ||
          typeof constraint.validated !== "boolean" ||
          typeof constraint.deferrable !== "boolean" ||
          typeof constraint.initiallyDeferred !== "boolean" ||
          (constraint.initiallyDeferred && !constraint.deferrable)
        ) {
          issues.push(`${label} is incomplete or malformed.`);
          continue;
        }
        constraints.push({ ...constraint });
      }
      addDuplicateNameIssues(
        constraints,
        (constraint) => constraint.name,
        `${tableLabel}.constraints`,
        issues,
      );
      constraints.sort((a, b) => a.name.localeCompare(b.name));

      const indexes = [];
      for (const [indexIndex, index] of table.indexes.entries()) {
        const label = `${tableLabel}.indexes[${indexIndex}]`;
        if (
          !hasExactKeys(index, ["name", "definition", "unique", "valid", "ready"]) ||
          !nonEmptyString(index.name) ||
          !nonEmptyString(index.definition) ||
          typeof index.unique !== "boolean" ||
          typeof index.valid !== "boolean" ||
          typeof index.ready !== "boolean"
        ) {
          issues.push(`${label} is incomplete or malformed.`);
          continue;
        }
        indexes.push({ ...index });
      }
      addDuplicateNameIssues(indexes, (index) => index.name, `${tableLabel}.indexes`, issues);
      indexes.sort((a, b) => a.name.localeCompare(b.name));
      if (columns.length === 0) issues.push(`${tableLabel} must contain at least one valid column.`);
      tables.push({ name: table.name, columns, constraints, indexes });
    }
    addDuplicateNameIssues(tables, (table) => table.name, `${schemaLabel}.tables`, issues);
    tables.sort((a, b) => a.name.localeCompare(b.name));
    schemas.push({ name: schema.name, tables });
  }
  addDuplicateNameIssues(schemas, (schema) => schema.name, "schemas", issues);
  schemas.sort((a, b) => a.name.localeCompare(b.name));

  const sequences = [];
  for (const [index, sequence] of metadata.sequences.entries()) {
    const label = `sequences[${index}]`;
    const numericFieldsValid = [
      "startValue",
      "increment",
      "minimum",
      "maximum",
      "cache",
    ].every((field) => isIntegerText(sequence?.[field]));
    let validSequenceRange = false;
    if (numericFieldsValid) {
      const start = BigInt(sequence.startValue);
      const increment = BigInt(sequence.increment);
      const minimum = BigInt(sequence.minimum);
      const maximum = BigInt(sequence.maximum);
      const cache = BigInt(sequence.cache);
      validSequenceRange =
        increment !== 0n &&
        cache > 0n &&
        minimum <= maximum &&
        start >= minimum &&
        start <= maximum;
    }
    if (
      !hasExactKeys(sequence, [
        "schema",
        "name",
        "dataType",
        "startValue",
        "increment",
        "minimum",
        "maximum",
        "cache",
        "cycle",
        "ownedBy",
        "defaultExpression",
      ]) ||
      !nonEmptyString(sequence.schema) ||
      !nonEmptyString(sequence.name) ||
      !nonEmptyString(sequence.dataType) ||
      !numericFieldsValid ||
      !validSequenceRange ||
      typeof sequence.cycle !== "boolean" ||
      !(
        sequence.ownedBy === null ||
        (hasExactKeys(sequence.ownedBy, ["schema", "table", "column"]) &&
          nonEmptyString(sequence.ownedBy.schema) &&
          nonEmptyString(sequence.ownedBy.table) &&
          nonEmptyString(sequence.ownedBy.column))
      ) ||
      !(sequence.defaultExpression === null || typeof sequence.defaultExpression === "string")
    ) {
      issues.push(`${label} is incomplete or malformed.`);
      continue;
    }
    sequences.push({ ...sequence, ownedBy: sequence.ownedBy ? { ...sequence.ownedBy } : null });
  }
  addDuplicateNameIssues(
    sequences,
    (sequence) => `${sequence.schema}.${sequence.name}`,
    "sequences",
    issues,
  );
  sequences.sort((a, b) =>
    `${a.schema}.${a.name}`.localeCompare(`${b.schema}.${b.name}`),
  );

  if (issues.length > 0) {
    return { canonicalMetadata: null, canonicalJson: null, issues: [...new Set(issues)] };
  }

  const canonicalMetadata = {
    formatVersion: metadata.formatVersion,
    postgresMajorVersion: metadata.postgresMajorVersion,
    extensions: extensions.sort((a, b) =>
      `${a.schema}.${a.name}`.localeCompare(`${b.schema}.${b.name}`),
    ),
    schemas,
    sequences,
  };
  return {
    canonicalMetadata,
    canonicalJson: canonicalJson(canonicalMetadata),
    issues: [],
  };
}

export function fingerprintSchemaMetadata(metadata) {
  const result = canonicalizeSchemaMetadata(metadata);
  if (result.issues.length > 0) {
    return { ...result, sha256: null };
  }
  return {
    ...result,
    sha256: createHash("sha256").update(result.canonicalJson).digest("hex"),
  };
}
