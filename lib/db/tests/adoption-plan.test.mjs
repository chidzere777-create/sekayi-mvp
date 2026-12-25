import { describe, expect, it } from "vitest";
import { buildBaselineAdoptionPlan } from "../src/migrations/adoption-plan.mjs";

const baselineId = "00000000_sekayi_baseline_v1";
const bulkId = "20261115_add_products_bulk_import_key";
const disputesId = "20261218_workers_disputes";
const baselineHash = "b".repeat(64);
const bulkHash = "a".repeat(64);
const disputesHash = "c".repeat(64);

function schemaMetadata() {
  return {
    formatVersion: 1,
    postgresMajorVersion: 16,
    extensions: [{ name: "plpgsql", version: "1.0", schema: "pg_catalog" }],
    schemas: [{
      name: "public",
      tables: [{
        name: "accounts",
        columns: [{
          name: "id",
          ordinal: 1,
          type: "integer",
          nullable: false,
          defaultExpression: null,
          generated: false,
          identity: false,
        }],
        constraints: [{
          name: "accounts_pkey",
          kind: "primary_key",
          definition: "PRIMARY KEY (id)",
          validated: true,
          deferrable: false,
          initiallyDeferred: false,
        }],
        indexes: [{
          name: "accounts_pkey",
          definition: "CREATE UNIQUE INDEX accounts_pkey ON public.accounts USING btree (id)",
          unique: true,
          valid: true,
          ready: true,
        }],
      }],
    }],
    sequences: [],
  };
}

function manifest() {
  return [
    {
      id: baselineId,
      file: `${baselineId}.sql`,
      sha256: baselineHash,
      kind: "baseline",
      includes: [bulkId, disputesId],
    },
    {
      id: bulkId,
      file: `${bulkId}.sql`,
      sha256: bulkHash,
      kind: "migration",
    },
    {
      id: disputesId,
      file: `${disputesId}.sql`,
      sha256: disputesHash,
      kind: "migration",
    },
  ];
}

describe("database-free baseline adoption planning", () => {
  it("plans adopted baseline and included-history rows only after exact parity", () => {
    const schema = schemaMetadata();
    const result = buildBaselineAdoptionPlan({
      expectedSchema: schema,
      collectedSchema: { metadata: structuredClone(schema), unexpectedRelations: [] },
      migrations: manifest(),
    });

    expect(result.baselineId).toBe(baselineId);
    expect(result.schemaFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(result.rows).toEqual([
      {
        migration_id: baselineId,
        filename: `${baselineId}.sql`,
        checksum: baselineHash,
        disposition: "adopted",
        baseline_id: null,
      },
      {
        migration_id: bulkId,
        filename: `${bulkId}.sql`,
        checksum: bulkHash,
        disposition: "included_in_baseline",
        baseline_id: baselineId,
      },
      {
        migration_id: disputesId,
        filename: `${disputesId}.sql`,
        checksum: disputesHash,
        disposition: "included_in_baseline",
        baseline_id: baselineId,
      },
    ]);
    expect(result.completed).toEqual([baselineId, bulkId, disputesId]);
  });

  it("refuses a mismatch in indexes or other schema metadata", () => {
    const expected = schemaMetadata();
    const actual = structuredClone(expected);
    actual.schemas[0].tables[0].indexes[0].definition += " WHERE id > 0";

    expect(() => buildBaselineAdoptionPlan({
      expectedSchema: expected,
      collectedSchema: { metadata: actual, unexpectedRelations: [] },
      migrations: manifest(),
    })).toThrow(/exact schema parity/);
  });

  it("refuses unexpected relations omitted from the table snapshot", () => {
    const schema = schemaMetadata();

    expect(() => buildBaselineAdoptionPlan({
      expectedSchema: schema,
      collectedSchema: {
        metadata: structuredClone(schema),
        unexpectedRelations: [{ schema: "public", name: "unexpected_view", kind: "v" }],
      },
      migrations: manifest(),
    })).toThrow(/exact schema parity/);
  });

  it("refuses missing included migration records in the manifest", () => {
    const migrations = manifest();
    migrations[0].includes = [bulkId, "20261218_missing_history"];

    expect(() => buildBaselineAdoptionPlan({
      expectedSchema: schemaMetadata(),
      collectedSchema: { metadata: schemaMetadata(), unexpectedRelations: [] },
      migrations,
    })).toThrow(/includes unknown migration/);
  });
});
