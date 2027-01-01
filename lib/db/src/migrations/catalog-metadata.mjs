import {
  canonicalizeSchemaMetadata,
  fingerprintSchemaMetadata,
} from "./schema-fingerprint.mjs";
import {
  buildSchemaVerificationMetadata,
  fingerprintOrdinalMetadata,
  fingerprintStructuralMetadata,
} from "./schema-verification.mjs";

const SERVER_VERSION_QUERY = `
  /* sekayi_catalog:server */
  SELECT current_setting('server_version_num')::integer AS server_version_num
`;

const EXTENSIONS_QUERY = `
  /* sekayi_catalog:extensions */
  SELECT extension.extname AS name,
         extension.extversion AS version,
         namespace.nspname AS schema
  FROM pg_catalog.pg_extension AS extension
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = extension.extnamespace
  ORDER BY namespace.nspname, extension.extname
`;

const RELATIONS_QUERY = `
  /* sekayi_catalog:relations */
  SELECT namespace.nspname AS schema,
         relation.relname AS name,
         relation.relkind AS kind
  FROM pg_catalog.pg_class AS relation
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = ANY($1::text[])
    AND relation.relkind NOT IN ('r', 'p', 'S', 'i', 'I', 'c')
    AND relation.relname <> ALL($2::text[])
  ORDER BY namespace.nspname, relation.relname
`;

const TABLES_QUERY = `
  /* sekayi_catalog:tables */
  SELECT namespace.nspname AS schema,
         relation.relname AS name
  FROM pg_catalog.pg_class AS relation
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = ANY($1::text[])
    AND relation.relkind IN ('r', 'p')
    AND relation.relname <> ALL($2::text[])
  ORDER BY namespace.nspname, relation.relname
`;

const COLUMNS_QUERY = `
  /* sekayi_catalog:columns */
  SELECT namespace.nspname AS schema,
         relation.relname AS table_name,
         attribute.attname AS name,
         attribute.attnum::integer AS ordinal,
         pg_catalog.format_type(attribute.atttypid, attribute.atttypmod) AS type,
         NOT attribute.attnotnull AS nullable,
         pg_catalog.pg_get_expr(default_value.adbin, default_value.adrelid) AS default_expression,
         (attribute.attgenerated <> '') AS generated,
         (attribute.attidentity <> '') AS identity
  FROM pg_catalog.pg_attribute AS attribute
  JOIN pg_catalog.pg_class AS relation
    ON relation.oid = attribute.attrelid
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  LEFT JOIN pg_catalog.pg_attrdef AS default_value
    ON default_value.adrelid = relation.oid
   AND default_value.adnum = attribute.attnum
  WHERE namespace.nspname = ANY($1::text[])
    AND relation.relkind IN ('r', 'p')
    AND relation.relname <> ALL($2::text[])
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped
  ORDER BY namespace.nspname, relation.relname, attribute.attnum
`;

const COLUMN_COLLATIONS_QUERY = `
  /* sekayi_catalog:column_collations */
  SELECT namespace.nspname AS schema,
         relation.relname AS table_name,
         attribute.attname AS column_name,
         collation_namespace.nspname AS collation_schema,
         collation_row.collname AS collation_name,
         jsonb_build_object(
           'provider', collation_row.collprovider::text,
           'deterministic', collation_row.collisdeterministic,
           'collate', COALESCE(collation_row.collcollate, ''),
           'ctype', COALESCE(collation_row.collctype, ''),
           'version', collation_row.collversion
         ) AS definition
  FROM pg_catalog.pg_attribute AS attribute
  JOIN pg_catalog.pg_class AS relation ON relation.oid = attribute.attrelid
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  JOIN pg_catalog.pg_type AS data_type ON data_type.oid = attribute.atttypid
  JOIN pg_catalog.pg_collation AS collation_row
    ON collation_row.oid = attribute.attcollation
  JOIN pg_catalog.pg_namespace AS collation_namespace
    ON collation_namespace.oid = collation_row.collnamespace
  WHERE namespace.nspname = ANY($1::text[])
    AND relation.relkind IN ('r', 'p')
    AND relation.relname <> ALL($2::text[])
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped
    AND attribute.attcollation <> data_type.typcollation
  ORDER BY namespace.nspname, relation.relname, attribute.attname
`;

const CUSTOM_TYPES_QUERY = `
  /* sekayi_catalog:custom_types */
  SELECT type_namespace.nspname AS schema,
         data_type.typname AS name,
         data_type.typtype::text AS kind,
         CASE WHEN data_type.typtype = 'd'
              THEN pg_catalog.format_type(data_type.typbasetype, data_type.typtypmod)
              ELSE NULL END AS base_type,
         data_type.typnotnull AS not_null,
         pg_catalog.pg_get_expr(data_type.typdefaultbin, 0) AS default_expression,
         ARRAY(
           SELECT enum.enumlabel
           FROM pg_catalog.pg_enum AS enum
           WHERE enum.enumtypid = data_type.oid
           ORDER BY enum.enumsortorder
         ) AS enum_labels,
         ARRAY(
           SELECT pg_catalog.pg_get_constraintdef(constraint_row.oid, true)
           FROM pg_catalog.pg_constraint AS constraint_row
           WHERE constraint_row.contypid = data_type.oid
           ORDER BY constraint_row.conname
         ) AS constraints,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'name', attribute.attname,
             'type', pg_catalog.format_type(attribute.atttypid, attribute.atttypmod),
             'notNull', attribute.attnotnull
           ) ORDER BY attribute.attnum)
           FROM pg_catalog.pg_attribute AS attribute
           WHERE attribute.attrelid = data_type.typrelid
             AND attribute.attnum > 0
             AND NOT attribute.attisdropped
         ), '[]'::jsonb) AS attributes,
         (
           SELECT pg_catalog.format_type(range.rngsubtype, NULL)
           FROM pg_catalog.pg_range AS range
           WHERE range.rngtypid = data_type.oid
         ) AS range_subtype
  FROM pg_catalog.pg_type AS data_type
  JOIN pg_catalog.pg_namespace AS type_namespace
    ON type_namespace.oid = data_type.typnamespace
  LEFT JOIN pg_catalog.pg_class AS type_relation
    ON type_relation.oid = data_type.typrelid
  WHERE type_namespace.nspname = ANY($1::text[])
    AND data_type.typtype IN ('d', 'e', 'c', 'r', 'm')
    AND (data_type.typtype <> 'c' OR type_relation.relkind = 'c')
  ORDER BY type_namespace.nspname, data_type.typname
`;

const CONSTRAINTS_QUERY = `
  /* sekayi_catalog:constraints */
  SELECT namespace.nspname AS schema,
         relation.relname AS table_name,
         constraint_row.conname AS name,
         CASE constraint_row.contype
           WHEN 'p' THEN 'primary_key'
           WHEN 'f' THEN 'foreign_key'
           WHEN 'u' THEN 'unique'
           WHEN 'c' THEN 'check'
           WHEN 'x' THEN 'exclusion'
         END AS kind,
         pg_catalog.pg_get_constraintdef(constraint_row.oid, true) AS definition,
         constraint_row.convalidated AS validated,
         constraint_row.condeferrable AS deferrable,
         constraint_row.condeferred AS initially_deferred
  FROM pg_catalog.pg_constraint AS constraint_row
  JOIN pg_catalog.pg_class AS relation
    ON relation.oid = constraint_row.conrelid
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = ANY($1::text[])
    AND relation.relname <> ALL($2::text[])
  ORDER BY namespace.nspname, relation.relname, constraint_row.conname
`;

const INDEXES_QUERY = `
  /* sekayi_catalog:indexes */
  SELECT namespace.nspname AS schema,
         table_relation.relname AS table_name,
         index_relation.relname AS name,
         pg_catalog.pg_get_indexdef(index_row.indexrelid) AS definition,
         index_row.indisunique AS unique,
         index_row.indisvalid AS valid,
         index_row.indisready AS ready
  FROM pg_catalog.pg_index AS index_row
  JOIN pg_catalog.pg_class AS table_relation
    ON table_relation.oid = index_row.indrelid
  JOIN pg_catalog.pg_class AS index_relation
    ON index_relation.oid = index_row.indexrelid
  JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = table_relation.relnamespace
  WHERE namespace.nspname = ANY($1::text[])
    AND table_relation.relname <> ALL($2::text[])
  ORDER BY namespace.nspname, table_relation.relname, index_relation.relname
`;

const SEQUENCES_QUERY = `
  /* sekayi_catalog:sequences */
  SELECT sequence_namespace.nspname AS schema,
         sequence_relation.relname AS name,
         pg_catalog.format_type(sequence.seqtypid, NULL) AS data_type,
         sequence.seqstart::text AS start_value,
         sequence.seqincrement::text AS increment,
         sequence.seqmin::text AS minimum,
         sequence.seqmax::text AS maximum,
         sequence.seqcache::text AS cache,
         sequence.seqcycle AS cycle,
         owner_namespace.nspname AS owner_schema,
         owner_relation.relname AS owner_table,
         owner_attribute.attname AS owner_column,
         pg_catalog.pg_get_expr(default_value.adbin, default_value.adrelid) AS default_expression
  FROM pg_catalog.pg_class AS sequence_relation
  JOIN pg_catalog.pg_namespace AS sequence_namespace
    ON sequence_namespace.oid = sequence_relation.relnamespace
  JOIN pg_catalog.pg_sequence AS sequence
    ON sequence.seqrelid = sequence_relation.oid
  LEFT JOIN pg_catalog.pg_depend AS dependency
    ON dependency.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
   AND dependency.objid = sequence_relation.oid
   AND dependency.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
   AND dependency.deptype IN ('a', 'i')
  LEFT JOIN pg_catalog.pg_class AS owner_relation
    ON owner_relation.oid = dependency.refobjid
  LEFT JOIN pg_catalog.pg_namespace AS owner_namespace
    ON owner_namespace.oid = owner_relation.relnamespace
  LEFT JOIN pg_catalog.pg_attribute AS owner_attribute
    ON owner_attribute.attrelid = owner_relation.oid
   AND owner_attribute.attnum = dependency.refobjsubid
  LEFT JOIN pg_catalog.pg_attrdef AS default_value
    ON default_value.adrelid = owner_relation.oid
   AND default_value.adnum = owner_attribute.attnum
  WHERE sequence_namespace.nspname = ANY($1::text[])
    AND (owner_relation.relname IS NULL OR owner_relation.relname <> ALL($2::text[]))
    AND sequence_relation.relkind = 'S'
  ORDER BY sequence_namespace.nspname, sequence_relation.relname
`;

function groupBySchema(rows, schemas) {
  const grouped = new Map(schemas.map((schema) => [schema, []]));
  for (const row of rows) {
    if (!grouped.has(row.schema)) grouped.set(row.schema, []);
    grouped.get(row.schema).push(row);
  }
  return grouped;
}

function assertQueryClient(client) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("A connected PostgreSQL query client is required.");
  }
}

/**
 * Collect catalog-only schema metadata from a caller-owned connection.
 * This function never opens a connection or reads table rows.
 */
export async function collectSchemaMetadata(
  client,
  { schemas = ["public"], excludedTables = ["sekayi_schema_migrations"] } = {},
) {
  assertQueryClient(client);
  if (
    !Array.isArray(schemas) ||
    schemas.length === 0 ||
    schemas.some((schema) => typeof schema !== "string" || schema.length === 0) ||
    !Array.isArray(excludedTables) ||
    excludedTables.some((table) => typeof table !== "string" || table.length === 0)
  ) {
    throw new TypeError("Schema names and excluded table names must be non-empty string arrays.");
  }

  const versionResult = await client.query(SERVER_VERSION_QUERY);
  const extensionResult = await client.query(EXTENSIONS_QUERY);
  const relationResult = await client.query(RELATIONS_QUERY, [schemas, excludedTables]);
  const tableResult = await client.query(TABLES_QUERY, [schemas, excludedTables]);
  const columnResult = await client.query(COLUMNS_QUERY, [schemas, excludedTables]);
  const collationResult = await client.query(COLUMN_COLLATIONS_QUERY, [schemas, excludedTables]);
  const customTypeResult = await client.query(CUSTOM_TYPES_QUERY, [schemas]);
  const constraintResult = await client.query(CONSTRAINTS_QUERY, [schemas, excludedTables]);
  const indexResult = await client.query(INDEXES_QUERY, [schemas, excludedTables]);
  const sequenceResult = await client.query(SEQUENCES_QUERY, [schemas, excludedTables]);

  const serverVersionNum = Number(versionResult.rows[0]?.server_version_num);
  if (!Number.isInteger(serverVersionNum) || serverVersionNum < 10_000) {
    throw new Error("PostgreSQL server version metadata was missing or invalid.");
  }
  const postgresMajorVersion = Math.floor(serverVersionNum / 10_000);
  const tablesBySchema = groupBySchema(tableResult.rows, schemas);
  const columnsByTable = new Map();
  for (const row of columnResult.rows) {
    const key = `${row.schema}.${row.table_name}`;
    if (!columnsByTable.has(key)) columnsByTable.set(key, []);
    columnsByTable.get(key).push({
      name: row.name,
      ordinal: Number(row.ordinal),
      type: row.type,
      nullable: row.nullable,
      defaultExpression: row.default_expression,
      generated: row.generated,
      identity: row.identity,
    });
  }

  const constraintsByTable = new Map();
  for (const row of constraintResult.rows) {
    const key = `${row.schema}.${row.table_name}`;
    if (!constraintsByTable.has(key)) constraintsByTable.set(key, []);
    constraintsByTable.get(key).push({
      name: row.name,
      kind: row.kind,
      definition: row.definition,
      validated: row.validated,
      deferrable: row.deferrable,
      initiallyDeferred: row.initially_deferred,
    });
  }

  const indexesByTable = new Map();
  for (const row of indexResult.rows) {
    const key = `${row.schema}.${row.table_name}`;
    if (!indexesByTable.has(key)) indexesByTable.set(key, []);
    indexesByTable.get(key).push({
      name: row.name,
      definition: row.definition,
      unique: row.unique,
      valid: row.valid,
      ready: row.ready,
    });
  }

  const metadata = {
    formatVersion: 1,
    postgresMajorVersion,
    extensions: extensionResult.rows.map((row) => ({
      name: row.name,
      version: row.version,
      schema: row.schema,
    })),
    schemas: [...tablesBySchema].map(([schema, tables]) => ({
      name: schema,
      tables: tables.map((table) => {
        const key = `${schema}.${table.name}`;
        return {
          name: table.name,
          columns: columnsByTable.get(key) ?? [],
          constraints: constraintsByTable.get(key) ?? [],
          indexes: indexesByTable.get(key) ?? [],
        };
      }),
    })),
    sequences: sequenceResult.rows.map((row) => ({
      schema: row.schema,
      name: row.name,
      dataType: row.data_type,
      startValue: String(row.start_value),
      increment: String(row.increment),
      minimum: String(row.minimum),
      maximum: String(row.maximum),
      cache: String(row.cache),
      cycle: row.cycle,
      ownedBy: row.owner_table
        ? { schema: row.owner_schema, table: row.owner_table, column: row.owner_column }
        : null,
      defaultExpression: row.default_expression,
    })),
  };

  const canonical = canonicalizeSchemaMetadata(metadata);
  if (canonical.issues.length > 0) {
    throw new Error(`Catalog metadata was incomplete: ${canonical.issues.join(" ")}`);
  }
  const columnCollations = collationResult.rows.map((row) => ({
    schema: row.schema,
    table: row.table_name,
    column: row.column_name,
    collationSchema: row.collation_schema,
    collationName: row.collation_name,
    definition: row.definition,
  }));
  const customTypes = customTypeResult.rows.map((row) => ({
    schema: row.schema,
    name: row.name,
    kind: row.kind,
    baseType: row.base_type,
    notNull: row.not_null,
    defaultExpression: row.default_expression,
    enumLabels: row.enum_labels,
    constraints: row.constraints,
    attributes: row.attributes,
    rangeSubtype: row.range_subtype,
  }));
  const verification = buildSchemaVerificationMetadata(
    canonical.canonicalMetadata,
    { columnCollations, customTypes },
  );
  if (verification.issues.length) {
    throw new Error(`Structural catalog metadata was incomplete: ${verification.issues.join(" ")}`);
  }
  return {
    metadata: canonical.canonicalMetadata,
    structuralMetadata: verification.structuralMetadata,
    ordinalMetadata: verification.ordinals,
    structuralFingerprint: fingerprintStructuralMetadata(verification.structuralMetadata),
    ordinalFingerprint: fingerprintOrdinalMetadata(verification.ordinals),
    unexpectedRelations: relationResult.rows,
  };
}

/**
 * Compare a catalog collection while treating unsupported relation kinds as
 * drift rather than silently omitting them from the table fingerprint.
 */
export function compareCollectedSchemaMetadata(expected, collected) {
  if (
    !collected ||
    !collected.metadata ||
    !Array.isArray(collected.unexpectedRelations)
  ) {
    return {
      matches: false,
      expectedSha256: null,
      actualSha256: null,
      differences: [],
      expectedIssues: [],
      actualIssues: ["Catalog collection is incomplete."],
    };
  }

  const expectedFingerprint = fingerprintSchemaMetadata(expected);
  const actualFingerprint = fingerprintSchemaMetadata(collected.metadata);
  const differences = [];
  if (expectedFingerprint.issues.length > 0) {
    differences.push({ path: "expectedMetadata", expected: "valid", actual: expectedFingerprint.issues });
  }
  if (actualFingerprint.issues.length > 0) {
    differences.push({ path: "actualMetadata", expected: "valid", actual: actualFingerprint.issues });
  }
  if (
    expectedFingerprint.sha256 &&
    actualFingerprint.sha256 &&
    expectedFingerprint.sha256 !== actualFingerprint.sha256
  ) {
    differences.push({
      path: "schemaMetadata",
      expected: expectedFingerprint.sha256,
      actual: actualFingerprint.sha256,
    });
  }
  if (collected.unexpectedRelations.length > 0) {
    differences.push({
      path: "unexpectedRelations",
      expected: [],
      actual: collected.unexpectedRelations,
    });
  }
  return {
    matches: differences.length === 0,
    expectedSha256: expectedFingerprint.sha256,
    actualSha256: actualFingerprint.sha256,
    differences,
    expectedIssues: expectedFingerprint.issues,
    actualIssues: actualFingerprint.issues,
  };
}
