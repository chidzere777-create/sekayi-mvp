import { createHash } from "node:crypto";
import { canonicalizeSchemaMetadata } from "./schema-fingerprint.mjs";

const SHA256 = /^[a-f0-9]{64}$/;
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value, keys) {
  return record(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key));
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (record(value)) {
    return `{${Object.keys(value).sort(compareText)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sortBy(items, key) {
  return [...items].sort((a, b) => compareText(key(a), key(b)));
}

/**
 * Build a structural schema view and a separate column-order inventory from
 * validated v1 catalog metadata. Ordinals never participate in structural
 * equality; every column remains present and is independently inventoried.
 */
export function buildSchemaVerificationMetadata(
  metadata,
  { columnCollations = [], customTypes = [] } = {},
) {
  const validated = canonicalizeSchemaMetadata(metadata);
  const issues = [...validated.issues];
  if (!Array.isArray(columnCollations) || !Array.isArray(customTypes)) {
    return {
      structuralMetadata: null,
      ordinals: null,
      issues: [...issues, "Collation and custom-type metadata must be arrays."],
    };
  }
  if (issues.length) return { structuralMetadata: null, ordinals: null, issues };

  const collationByColumn = new Map();
  for (const item of columnCollations) {
    if (
      !exactKeys(item, [
        "schema", "table", "column", "collationSchema", "collationName", "definition",
      ]) ||
      ![
        item.schema,
        item.table,
        item.column,
        item.collationSchema,
        item.collationName,
      ].every(
        (value) => typeof value === "string" && value.length > 0,
      )
    ) {
      issues.push("A column collation record is incomplete or malformed.");
      continue;
    }
    const key = `${item.schema}.${item.table}.${item.column}`;
    if (collationByColumn.has(key)) issues.push(`Duplicate column collation ${key}.`);
    collationByColumn.set(
      key,
      `${item.collationSchema}.${item.collationName}`,
    );
  }

  const collationsById = new Map();
  for (const item of columnCollations) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.collationSchema !== "string" ||
      typeof item.collationName !== "string"
    ) continue;
    const id = `${item.collationSchema}.${item.collationName}`;
    const definition = item.definition;
    if (
      !exactKeys(item, [
        "schema", "table", "column", "collationSchema", "collationName", "definition",
      ]) ||
      !record(definition) ||
      !exactKeys(definition, [
        "provider",
        "deterministic",
        "collate",
        "ctype",
        "version",
      ]) ||
      typeof definition.provider !== "string" ||
      typeof definition.deterministic !== "boolean" ||
      typeof definition.collate !== "string" ||
      typeof definition.ctype !== "string" ||
      !(definition.version === null || typeof definition.version === "string")
    ) {
      issues.push(`Collation definition ${id} is incomplete or malformed.`);
      continue;
    }
    const qualifiedName = id;
    const collation = {
      schema: item.collationSchema,
      name: item.collationName,
      ...definition,
    };
    const prior = collationsById.get(qualifiedName);
    if (prior && canonicalJson(prior) !== canonicalJson(collation)) {
      issues.push(`Conflicting collation definitions for ${qualifiedName}.`);
    }
    collationsById.set(qualifiedName, collation);
  }

  const types = [];
  for (const type of customTypes) {
    if (
      !exactKeys(type, [
        "schema",
        "name",
        "kind",
        "baseType",
        "notNull",
        "defaultExpression",
        "enumLabels",
        "constraints",
        "attributes",
        "rangeSubtype",
      ]) ||
      ![type.schema, type.name, type.kind].every(
        (value) => typeof value === "string" && value.length > 0,
      ) ||
      !(type.baseType === null || typeof type.baseType === "string") ||
      typeof type.notNull !== "boolean" ||
      !(type.defaultExpression === null || typeof type.defaultExpression === "string") ||
      !Array.isArray(type.enumLabels) ||
      !type.enumLabels.every((value) => typeof value === "string") ||
      !Array.isArray(type.constraints) ||
      !type.constraints.every((value) => typeof value === "string") ||
      !Array.isArray(type.attributes) ||
      !type.attributes.every((attribute) =>
        exactKeys(attribute, ["name", "type", "notNull"]) &&
        typeof attribute.name === "string" &&
        typeof attribute.type === "string" &&
        typeof attribute.notNull === "boolean"
      ) ||
      !(type.rangeSubtype === null || typeof type.rangeSubtype === "string")
    ) {
      issues.push("A custom type record is incomplete or malformed.");
      continue;
    }
    types.push(structuredClone(type));
  }
  const typeIds = new Set();
  for (const type of types) {
    const id = `${type.schema}.${type.name}`;
    if (typeIds.has(id)) issues.push(`Duplicate custom type ${id}.`);
    typeIds.add(id);
  }

  const ordinals = [];
  const schemas = validated.canonicalMetadata.schemas.map((schema) => ({
    name: schema.name,
    tables: schema.tables.map((table) => ({
      name: table.name,
      columns: table.columns.map((column) => {
        const key = `${schema.name}.${table.name}.${column.name}`;
        const collation = collationByColumn.get(key) ?? null;
        if (collation && !collationsById.has(collation)) {
          issues.push(`${key}: collation definition is missing.`);
        }
        ordinals.push({
          schema: schema.name,
          table: table.name,
          column: column.name,
          ordinal: column.ordinal,
        });
        return {
          name: column.name,
          type: column.type,
          collation,
          nullable: column.nullable,
          defaultExpression: column.defaultExpression,
          generated: column.generated,
          identity: column.identity,
        };
      }).sort((a, b) => compareText(a.name, b.name)),
      constraints: structuredClone(table.constraints),
      indexes: structuredClone(table.indexes),
    })),
  }));

  const knownColumns = new Set(
    schemas.flatMap((schema) => schema.tables.flatMap((table) =>
      table.columns.map((column) => `${schema.name}.${table.name}.${column.name}`),
    )),
  );
  for (const key of collationByColumn.keys()) {
    if (!knownColumns.has(key)) issues.push(`${key}: collation references an unknown column.`);
  }
  ordinals.sort((a, b) =>
    compareText(`${a.schema}.${a.table}.${a.column}`, `${b.schema}.${b.table}.${b.column}`),
  );
  if (issues.length) {
    return { structuralMetadata: null, ordinals: null, issues: [...new Set(issues)] };
  }
  return {
    structuralMetadata: {
      formatVersion: 2,
      postgresMajorVersion: validated.canonicalMetadata.postgresMajorVersion,
      extensions: structuredClone(validated.canonicalMetadata.extensions),
      collations: sortBy([...collationsById.values()], (item) => `${item.schema}.${item.name}`),
      customTypes: sortBy(types, (item) => `${item.schema}.${item.name}`),
      schemas,
      sequences: structuredClone(validated.canonicalMetadata.sequences),
    },
    ordinals,
    issues: [],
  };
}

function canonicalizeStructuralMetadata(metadata) {
  const issues = [];
  const topKeys = [
    "formatVersion",
    "postgresMajorVersion",
    "extensions",
    "collations",
    "customTypes",
    "schemas",
    "sequences",
  ];
  if (!exactKeys(metadata, topKeys) || metadata.formatVersion !== 2) {
    return { canonicalMetadata: null, canonicalJson: null, issues: ["Invalid structural metadata format."] };
  }
  if (!Number.isInteger(metadata.postgresMajorVersion) || metadata.postgresMajorVersion < 1) {
    issues.push("postgresMajorVersion must be a positive integer.");
  }
  if (
    !Array.isArray(metadata.extensions) ||
    !Array.isArray(metadata.collations) ||
    !Array.isArray(metadata.customTypes) ||
    !Array.isArray(metadata.schemas) ||
    !Array.isArray(metadata.sequences)
  ) {
    return { canonicalMetadata: null, canonicalJson: null, issues: ["Structural metadata collections must be arrays."] };
  }
  for (const extension of metadata.extensions) {
    if (
      !exactKeys(extension, ["name", "version", "schema"]) ||
      ![extension.name, extension.version, extension.schema].every(
        (value) => typeof value === "string" && value.length > 0,
      )
    ) {
      issues.push("An extension record is malformed.");
    }
  }
  for (const collation of metadata.collations) {
    if (
      !exactKeys(collation, [
        "schema", "name", "provider", "deterministic", "collate", "ctype", "version",
      ]) ||
      ![collation.schema, collation.name, collation.provider, collation.collate, collation.ctype]
        .every((value) => typeof value === "string" && value.length > 0) ||
      typeof collation.deterministic !== "boolean" ||
      !(collation.version === null || typeof collation.version === "string")
    ) {
      issues.push("A structural collation record is malformed.");
    }
  }
  for (const type of metadata.customTypes) {
    if (
      !exactKeys(type, [
        "schema", "name", "kind", "baseType", "notNull", "defaultExpression",
        "enumLabels", "constraints", "attributes", "rangeSubtype",
      ]) ||
      ![type.schema, type.name, type.kind].every(
        (value) => typeof value === "string" && value.length > 0,
      ) ||
      !(type.baseType === null || typeof type.baseType === "string") ||
      typeof type.notNull !== "boolean" ||
      !(type.defaultExpression === null || typeof type.defaultExpression === "string") ||
      !Array.isArray(type.enumLabels) ||
      !type.enumLabels.every((value) => typeof value === "string") ||
      !Array.isArray(type.constraints) ||
      !type.constraints.every((value) => typeof value === "string") ||
      !Array.isArray(type.attributes) ||
      !type.attributes.every((attribute) =>
        exactKeys(attribute, ["name", "type", "notNull"]) &&
        typeof attribute.name === "string" &&
        typeof attribute.type === "string" &&
        typeof attribute.notNull === "boolean"
      ) ||
      !(type.rangeSubtype === null || typeof type.rangeSubtype === "string")
    ) {
      issues.push("A structural custom-type record is malformed.");
    }
  }
  const schemas = [];
  const seenSchemas = new Set();
  for (const schema of metadata.schemas) {
    if (!exactKeys(schema, ["name", "tables"]) || typeof schema.name !== "string" || !Array.isArray(schema.tables)) {
      issues.push("A schema record is malformed.");
      continue;
    }
    if (seenSchemas.has(schema.name)) issues.push(`Duplicate schema ${schema.name}.`);
    seenSchemas.add(schema.name);
    const seenTables = new Set();
    const tables = [];
    for (const table of schema.tables) {
      if (!exactKeys(table, ["name", "columns", "constraints", "indexes"]) ||
        typeof table.name !== "string" || !Array.isArray(table.columns) ||
        !Array.isArray(table.constraints) || !Array.isArray(table.indexes)) {
        issues.push(`${schema.name}: malformed table metadata.`);
        continue;
      }
      if (seenTables.has(table.name)) issues.push(`${schema.name}: duplicate table ${table.name}.`);
      seenTables.add(table.name);
      const seenColumns = new Set();
      const columns = [];
      for (const column of table.columns) {
        if (!exactKeys(column, [
          "name", "type", "collation", "nullable", "defaultExpression", "generated", "identity",
        ]) ||
          typeof column.name !== "string" || !column.name ||
          typeof column.type !== "string" || !column.type ||
          !(column.collation === null || typeof column.collation === "string") ||
          typeof column.nullable !== "boolean" ||
          !(column.defaultExpression === null || typeof column.defaultExpression === "string") ||
          typeof column.generated !== "boolean" ||
          typeof column.identity !== "boolean") {
          issues.push(`${schema.name}.${table.name}: malformed column metadata.`);
          continue;
        }
        if (seenColumns.has(column.name)) issues.push(`${schema.name}.${table.name}: duplicate column ${column.name}.`);
        seenColumns.add(column.name);
        columns.push(structuredClone(column));
      }
      if (columns.length === 0) issues.push(`${schema.name}.${table.name}: table has no columns.`);
      tables.push({
        name: table.name,
        columns: sortBy(columns, (column) => column.name),
        constraints: structuredClone(table.constraints),
        indexes: structuredClone(table.indexes),
      });
    }
    schemas.push({ name: schema.name, tables: sortBy(tables, (table) => table.name) });
  }
  const canonicalMetadata = {
    formatVersion: 2,
    postgresMajorVersion: metadata.postgresMajorVersion,
    extensions: sortBy(structuredClone(metadata.extensions), (item) => `${item.schema}.${item.name}`),
    collations: sortBy(structuredClone(metadata.collations), (item) => `${item.schema}.${item.name}`),
    customTypes: sortBy(structuredClone(metadata.customTypes), (item) => `${item.schema}.${item.name}`),
    schemas: sortBy(schemas, (schema) => schema.name),
    sequences: sortBy(structuredClone(metadata.sequences), (item) => `${item.schema}.${item.name}`),
  };
  const legacyValidation = canonicalizeSchemaMetadata({
    formatVersion: 1,
    postgresMajorVersion: canonicalMetadata.postgresMajorVersion,
    extensions: canonicalMetadata.extensions,
    schemas: canonicalMetadata.schemas.map((schema) => ({
      name: schema.name,
      tables: schema.tables.map((table) => ({
        name: table.name,
        columns: table.columns.map((column, index) => {
          const { collation, ...legacyColumn } = column;
          return { ...legacyColumn, ordinal: index + 1 };
        }),
        constraints: table.constraints,
        indexes: table.indexes,
      })),
    })),
    sequences: canonicalMetadata.sequences,
  });
  if (legacyValidation.issues.length) {
    issues.push(...legacyValidation.issues);
  }
  const collationIds = new Set(
    canonicalMetadata.collations.map((item) => `${item.schema}.${item.name}`),
  );
  if (collationIds.size !== canonicalMetadata.collations.length) {
    issues.push("Structural metadata contains duplicate collation identities.");
  }
  const customTypeIds = new Set(
    canonicalMetadata.customTypes.map((item) => `${item.schema}.${item.name}`),
  );
  if (customTypeIds.size !== canonicalMetadata.customTypes.length) {
    issues.push("Structural metadata contains duplicate custom type identities.");
  }
  for (const schema of canonicalMetadata.schemas) {
    for (const table of schema.tables) {
      for (const column of table.columns) {
        if (
          column.collation !== null &&
          !collationIds.has(column.collation)
        ) {
          issues.push(`${schema.name}.${table.name}.${column.name}: collation definition is missing.`);
        }
      }
    }
  }
  if (issues.length) {
    return { canonicalMetadata: null, canonicalJson: null, issues: [...new Set(issues)] };
  }
  return { canonicalMetadata, canonicalJson: canonicalJson(canonicalMetadata), issues: [] };
}

export function fingerprintStructuralMetadata(metadata) {
  const result = canonicalizeStructuralMetadata(metadata);
  return {
    ...result,
    sha256: result.issues.length
      ? null
      : createHash("sha256").update(result.canonicalJson).digest("hex"),
  };
}

export function fingerprintOrdinalMetadata(ordinals) {
  if (!Array.isArray(ordinals)) {
    return { canonicalOrdinals: null, canonicalJson: null, sha256: null, issues: ["Ordinals must be an array."] };
  }
  const issues = [];
  const names = new Set();
  const positions = new Set();
  const canonicalOrdinals = [];
  for (const entry of ordinals) {
    if (
      !exactKeys(entry, ["schema", "table", "column", "ordinal"]) ||
      ![entry.schema, entry.table, entry.column].every((value) => typeof value === "string" && value) ||
      !Number.isInteger(entry.ordinal) ||
      entry.ordinal < 1
    ) {
      issues.push("An ordinal record is incomplete or malformed.");
      continue;
    }
    const name = `${entry.schema}.${entry.table}.${entry.column}`;
    const position = `${entry.schema}.${entry.table}.${entry.ordinal}`;
    if (names.has(name)) issues.push(`Duplicate ordinal column ${name}.`);
    if (positions.has(position)) issues.push(`Duplicate ordinal ${position}.`);
    names.add(name);
    positions.add(position);
    canonicalOrdinals.push({ ...entry });
  }
  const sorted = sortBy(canonicalOrdinals, (entry) =>
    `${entry.schema}.${entry.table}.${entry.column}`,
  );
  const json = issues.length ? null : canonicalJson(sorted);
  return {
    canonicalOrdinals: issues.length ? null : sorted,
    canonicalJson: json,
    sha256: json === null ? null : createHash("sha256").update(json).digest("hex"),
    issues: [...new Set(issues)],
  };
}

export function normalizeReviewedOrdinals(metadata, declaration, {
  baselineId,
  baselineSha256,
  structuralSha256,
}) {
  const canonical = canonicalizeSchemaMetadata(metadata);
  if (canonical.issues.length) {
    return { metadata: null, issues: canonical.issues };
  }
  const expectedOrdinalMap = new Map();
  if (
    !exactKeys(declaration, [
      "formatVersion", "baselineId", "baselineSha256", "structuralSha256", "reviewStatus", "review", "exceptions",
    ]) ||
    declaration.formatVersion !== 1 ||
    declaration.baselineId !== baselineId ||
    declaration.baselineSha256 !== baselineSha256 ||
    declaration.structuralSha256 !== structuralSha256 ||
    declaration.reviewStatus !== "approved" ||
    !exactKeys(declaration.review, ["evidenceSha256", "reviewedBy", "reviewedAt"]) ||
    !/^[a-f0-9]{64}$/.test(declaration.review.evidenceSha256) ||
    typeof declaration.review.reviewedBy !== "string" || !declaration.review.reviewedBy.trim() ||
    typeof declaration.review.reviewedAt !== "string" ||
    !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(declaration.review.reviewedAt) ||
    !Number.isFinite(Date.parse(declaration.review.reviewedAt)) ||
    !Array.isArray(declaration.exceptions) ||
    declaration.exceptions.length === 0
  ) {
    return { metadata: null, issues: ["Ordinal exceptions are not an exact approved declaration for this baseline."] };
  }
  const result = structuredClone(canonical.canonicalMetadata);
  for (const exception of declaration.exceptions) {
    if (
      !exactKeys(exception, [
        "schema", "table", "column", "expectedOrdinal", "observedOrdinal", "reason", "reviewStatus",
      ]) ||
      ![exception.schema, exception.table, exception.column, exception.reason].every(
        (value) => typeof value === "string" && value.length > 0,
      ) ||
      !Number.isInteger(exception.expectedOrdinal) ||
      !Number.isInteger(exception.observedOrdinal) ||
      exception.expectedOrdinal < 1 ||
      exception.observedOrdinal < 1 ||
      exception.expectedOrdinal === exception.observedOrdinal ||
      exception.reviewStatus !== "approved"
    ) {
      return { metadata: null, issues: ["An ordinal exception is malformed or not individually approved."] };
    }
    const key = `${exception.schema}.${exception.table}.${exception.column}`;
    if (expectedOrdinalMap.has(key)) {
      return { metadata: null, issues: [`Duplicate ordinal exception ${key}.`] };
    }
    expectedOrdinalMap.set(key, exception);
  }

  for (const schema of result.schemas) {
    for (const table of schema.tables) {
      for (const column of table.columns) {
        const key = `${schema.name}.${table.name}.${column.name}`;
        const exception = expectedOrdinalMap.get(key);
        if (!exception) continue;
        if (column.ordinal !== exception.observedOrdinal) {
          return {
            metadata: null,
            issues: [`${key}: observed ordinal does not match the reviewed exception.`],
          };
        }
        column.ordinal = exception.expectedOrdinal;
        expectedOrdinalMap.delete(key);
      }
    }
  }
  if (expectedOrdinalMap.size) {
    return {
      metadata: null,
      issues: [`Ordinal exceptions reference missing columns: ${[...expectedOrdinalMap.keys()].join(", ")}.`],
    };
  }
  return { metadata: result, issues: [] };
}

function ordinalMap(ordinals) {
  return new Map(ordinals.map((entry) => [
    `${entry.schema}.${entry.table}.${entry.column}`,
    entry.ordinal,
  ]));
}

function validateExceptions(declaration, {
  baselineId,
  baselineSha256,
  structuralSha256,
  differences,
}) {
  const issues = [];
  if (!exactKeys(declaration, [
    "formatVersion", "baselineId", "baselineSha256", "structuralSha256", "reviewStatus", "review", "exceptions",
  ]) ||
    declaration.formatVersion !== 1 ||
    declaration.baselineId !== baselineId ||
    declaration.baselineSha256 !== baselineSha256 ||
    declaration.structuralSha256 !== structuralSha256 ||
    !["pending_review", "approved"].includes(declaration.reviewStatus) ||
    (declaration.reviewStatus === "approved" && (
      !exactKeys(declaration.review, ["evidenceSha256", "reviewedBy", "reviewedAt"]) ||
      !/^[a-f0-9]{64}$/.test(declaration.review.evidenceSha256) ||
      typeof declaration.review.reviewedBy !== "string" || !declaration.review.reviewedBy.trim() ||
      typeof declaration.review.reviewedAt !== "string" ||
      !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(declaration.review.reviewedAt) ||
      !Number.isFinite(Date.parse(declaration.review.reviewedAt))
    )) ||
    (declaration.reviewStatus === "pending_review" && declaration.review !== undefined) ||
    !Array.isArray(declaration.exceptions)) {
    return { matches: false, issues: ["Ordinal exception declaration is malformed or detached from the baseline."] };
  }
  if (declaration.reviewStatus !== "approved") {
    issues.push("Ordinal exceptions have not been explicitly approved.");
  }
  const seen = new Set();
  const declared = new Map();
  for (const exception of declaration.exceptions) {
    if (
      !exactKeys(exception, [
        "schema", "table", "column", "expectedOrdinal", "observedOrdinal", "reason", "reviewStatus",
      ]) ||
      ![exception.schema, exception.table, exception.column, exception.reason].every(
        (value) => typeof value === "string" && value.length > 0,
      ) ||
      !Number.isInteger(exception.expectedOrdinal) || exception.expectedOrdinal < 1 ||
      !Number.isInteger(exception.observedOrdinal) || exception.observedOrdinal < 1 ||
      exception.reviewStatus !== "approved"
    ) {
      issues.push("An ordinal exception is malformed or not individually approved.");
      continue;
    }
    const key = `${exception.schema}.${exception.table}.${exception.column}`;
    if (seen.has(key)) issues.push(`Duplicate ordinal exception ${key}.`);
    seen.add(key);
    declared.set(key, exception);
  }
  const actualDifferences = new Map(differences.map((difference) => [difference.key, difference]));
  for (const [key, difference] of actualDifferences) {
    const exception = declared.get(key);
    if (
      !exception ||
      exception.expectedOrdinal !== difference.expectedOrdinal ||
      exception.observedOrdinal !== difference.observedOrdinal
    ) {
      issues.push(`${key}: observed ordinal difference is not exactly approved.`);
    }
  }
  for (const key of declared.keys()) {
    if (!actualDifferences.has(key)) issues.push(`${key}: stale ordinal exception does not match an observed difference.`);
  }
  return { matches: issues.length === 0, issues };
}

/**
 * Structural parity is exact. Ordinal differences are returned separately and
 * can pass only through an explicitly supplied, checksum-bound declaration.
 */
export function compareSchemaVerification({
  expectedStructural,
  actualStructural,
  expectedOrdinals,
  actualOrdinals,
  exceptionDeclaration = null,
  baselineId,
  baselineSha256,
  exceptionStructuralSha256 = null,
}) {
  const expectedFingerprint = fingerprintStructuralMetadata(expectedStructural);
  const actualFingerprint = fingerprintStructuralMetadata(actualStructural);
  const expectedOrder = fingerprintOrdinalMetadata(expectedOrdinals);
  const actualOrder = fingerprintOrdinalMetadata(actualOrdinals);
  const issues = [
    ...expectedFingerprint.issues.map((issue) => `Expected: ${issue}`),
    ...actualFingerprint.issues.map((issue) => `Actual: ${issue}`),
    ...expectedOrder.issues.map((issue) => `Expected ordinals: ${issue}`),
    ...actualOrder.issues.map((issue) => `Actual ordinals: ${issue}`),
  ];
  if (issues.length) {
    return {
      matches: false,
      structuralMatches: false,
      ordinalMatches: false,
      expectedStructuralSha256: expectedFingerprint.sha256,
      actualStructuralSha256: actualFingerprint.sha256,
      expectedOrdinalSha256: expectedOrder.sha256,
      actualOrdinalSha256: actualOrder.sha256,
      differences: [],
      issues,
    };
  }
  const expectedStructuralCanonical = expectedFingerprint.canonicalMetadata;
  const actualStructuralCanonical = actualFingerprint.canonicalMetadata;
  const structuralMatches =
    expectedFingerprint.sha256 === actualFingerprint.sha256 &&
    canonicalJson(expectedStructuralCanonical) === canonicalJson(actualStructuralCanonical);
  const expectedMap = ordinalMap(expectedOrder.canonicalOrdinals);
  const actualMap = ordinalMap(actualOrder.canonicalOrdinals);
  const ordinalKeys = [...new Set([...expectedMap.keys(), ...actualMap.keys()])].sort(compareText);
  const differences = ordinalKeys
    .filter((key) => expectedMap.get(key) !== actualMap.get(key))
    .map((key) => ({
      key,
      expectedOrdinal: expectedMap.get(key) ?? null,
      observedOrdinal: actualMap.get(key) ?? null,
    }));
  const ordinalMatches = differences.length === 0
    ? exceptionDeclaration === null
    : exceptionDeclaration !== null && validateExceptions(exceptionDeclaration, {
      baselineId,
      baselineSha256,
      structuralSha256: exceptionStructuralSha256 ?? expectedFingerprint.sha256,
      differences,
    }).matches;
  const exceptionIssues = differences.length && exceptionDeclaration
    ? validateExceptions(exceptionDeclaration, {
      baselineId,
      baselineSha256,
      structuralSha256: exceptionStructuralSha256 ?? expectedFingerprint.sha256,
      differences,
    }).issues
    : [];
  return {
    matches: structuralMatches && ordinalMatches,
    structuralMatches,
    ordinalMatches,
    expectedStructuralSha256: expectedFingerprint.sha256,
    actualStructuralSha256: actualFingerprint.sha256,
    expectedOrdinalSha256: expectedOrder.sha256,
    actualOrdinalSha256: actualOrder.sha256,
    differences,
    issues: [
      ...(structuralMatches ? [] : ["Structural fingerprints differ; ordinal exceptions cannot waive structural differences."]),
      ...(!ordinalMatches && differences.length === 0
        ? ["A stale or unnecessary ordinal exception declaration was supplied."]
        : []),
      ...exceptionIssues,
    ],
  };
}

export const schemaVerificationInternals = Object.freeze({
  canonicalizeStructuralMetadata,
  validateExceptions,
});
