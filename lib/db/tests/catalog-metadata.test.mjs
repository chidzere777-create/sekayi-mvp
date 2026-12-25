import { describe, expect, it } from "vitest";
import {
  collectSchemaMetadata,
  compareCollectedSchemaMetadata,
} from "../src/migrations/catalog-metadata.mjs";

function catalogClient(overrides = {}) {
  const calls = [];
  const responses = {
    server: [{ server_version_num: 160016 }],
    extensions: [{ name: "plpgsql", version: "1.0", schema: "pg_catalog" }],
    relations: [],
    tables: [{ schema: "public", name: "example" }],
    column_collations: [],
    custom_types: [],
    columns: [
      {
        schema: "public",
        table_name: "example",
        name: "id",
        ordinal: 1,
        type: "integer",
        nullable: false,
        default_expression: "nextval('example_id_seq'::regclass)",
        generated: false,
        identity: false,
      },
      {
        schema: "public",
        table_name: "example",
        name: "name",
        ordinal: 2,
        type: "text",
        nullable: false,
        default_expression: null,
        generated: false,
        identity: false,
      },
    ],
    constraints: [{
      schema: "public",
      table_name: "example",
      name: "example_pkey",
      kind: "primary_key",
      definition: "PRIMARY KEY (id)",
      validated: true,
      deferrable: false,
      initially_deferred: false,
    }],
    indexes: [{
      schema: "public",
      table_name: "example",
      name: "example_pkey",
      definition: "CREATE UNIQUE INDEX example_pkey ON public.example USING btree (id)",
      unique: true,
      valid: true,
      ready: true,
    }],
    sequences: [{
      schema: "public",
      name: "example_id_seq",
      data_type: "bigint",
      start_value: "1",
      increment: "1",
      minimum: "1",
      maximum: "9223372036854775807",
      cache: "1",
      cycle: false,
      owner_schema: "public",
      owner_table: "example",
      owner_column: "id",
      default_expression: "nextval('example_id_seq'::regclass)",
    }],
    ...overrides,
  };

  return {
    calls,
    client: {
      async query(sql, params = []) {
        calls.push({ sql, params });
        const match = sql.match(/sekayi_catalog:([a-z_]+)/);
        if (!match || !responses[match[1]]) {
          throw new Error("Unexpected catalog query.");
        }
        return { rows: responses[match[1]] };
      },
    },
  };
}

describe("catalog-only schema metadata collection", () => {
  it("collects schema structure and sequence definitions without reading rows", async () => {
    const { client, calls } = catalogClient();

    const result = await collectSchemaMetadata(client);

    expect(result.unexpectedRelations).toEqual([]);
    expect(result.metadata.postgresMajorVersion).toBe(16);
    expect(result.metadata.extensions).toEqual([
      { name: "plpgsql", version: "1.0", schema: "pg_catalog" },
    ]);
    expect(result.metadata.schemas[0].tables[0].columns).toHaveLength(2);
    expect(result.metadata.schemas[0].tables[0].constraints[0].definition)
      .toBe("PRIMARY KEY (id)");
    expect(result.metadata.schemas[0].tables[0].indexes[0].ready).toBe(true);
    expect(result.metadata.sequences[0]).toMatchObject({
      name: "example_id_seq",
      startValue: "1",
      increment: "1",
      ownedBy: { schema: "public", table: "example", column: "id" },
    });
    expect(calls).toHaveLength(10);
    expect(calls.some(({ sql }) => /\bSELECT\s+\*\b/i.test(sql))).toBe(false);
    expect(calls.filter(({ params }) => params.length > 0).every(
      ({ sql, params }) => sql.includes("sekayi_catalog:custom_types")
        ? params.length === 1
        : params[1]?.includes("sekayi_schema_migrations"),
    )).toBe(true);
  });

  it("uses a non-reserved alias in the column-collation query", async () => {
    const { client, calls } = catalogClient();

    await collectSchemaMetadata(client);

    const query = calls.find(({ sql }) => sql.includes("sekayi_catalog:column_collations"))?.sql;
    expect(query).toContain("JOIN pg_catalog.pg_collation AS collation_row");
    expect(query).not.toMatch(/\bcollation\./);
    for (const field of [
      "collname",
      "collprovider",
      "collisdeterministic",
      "collcollate",
      "collctype",
      "collversion",
      "oid",
      "collnamespace",
    ]) {
      expect(query).toContain(`collation_row.${field}`);
    }
  });

  it("returns non-table relations separately so callers can reject unexpected objects", async () => {
    const { client } = catalogClient({
      relations: [{ schema: "public", name: "unexpected_view", kind: "v" }],
    });

    const result = await collectSchemaMetadata(client);
    const comparison = compareCollectedSchemaMetadata(result.metadata, result);

    expect(result.unexpectedRelations).toEqual([
      { schema: "public", name: "unexpected_view", kind: "v" },
    ]);
    expect(comparison.matches).toBe(false);
    expect(comparison.differences).toContainEqual({
      path: "unexpectedRelations",
      expected: [],
      actual: result.unexpectedRelations,
    });
  });

  it("rejects an invalid client or schema selection before querying", async () => {
    await expect(collectSchemaMetadata({})).rejects.toThrow(
      "A connected PostgreSQL query client is required.",
    );
    const { client, calls } = catalogClient();

    await expect(collectSchemaMetadata(client, { schemas: [] })).rejects.toThrow(
      "Schema names and excluded table names must be non-empty string arrays.",
    );
    expect(calls).toEqual([]);
  });
});
