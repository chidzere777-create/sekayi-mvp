import { describe, expect, it } from "vitest";
import {
  canonicalizeSchemaMetadata,
  fingerprintSchemaMetadata,
} from "../src/migrations/schema-fingerprint.mjs";

function metadata() {
  return {
    formatVersion: 1,
    postgresMajorVersion: 16,
    extensions: [{ name: "plpgsql", version: "1.0", schema: "pg_catalog" }],
    schemas: [{
      name: "public",
      tables: [{
        name: "example",
        columns: [
          {
            name: "id",
            ordinal: 1,
            type: "integer",
            nullable: false,
            defaultExpression: "nextval('example_id_seq'::regclass)",
            generated: false,
            identity: false,
          },
          {
            name: "label",
            ordinal: 2,
            type: "text",
            nullable: false,
            defaultExpression: null,
            generated: false,
            identity: false,
          },
        ],
        constraints: [{
          name: "example_pkey",
          kind: "primary_key",
          definition: "PRIMARY KEY (id)",
          validated: true,
          deferrable: false,
          initiallyDeferred: false,
        }],
        indexes: [{
          name: "example_pkey",
          definition: "CREATE UNIQUE INDEX example_pkey ON public.example USING btree (id)",
          unique: true,
          valid: true,
          ready: true,
        }],
      }],
    }],
    sequences: [{
      schema: "public",
      name: "example_id_seq",
      dataType: "bigint",
      startValue: "1",
      increment: "1",
      minimum: "1",
      maximum: "9223372036854775807",
      cache: "1",
      cycle: false,
      ownedBy: { schema: "public", table: "example", column: "id" },
      defaultExpression: "nextval('example_id_seq'::regclass)",
    }],
  };
}

describe("database-free schema fingerprint metadata", () => {
  it("canonicalizes collection order and produces a stable SHA-256", () => {
    const original = metadata();
    const reordered = metadata();
    reordered.schemas.reverse();
    reordered.schemas[0].tables[0].columns.reverse();
    reordered.schemas[0].tables[0].constraints.reverse();
    reordered.schemas[0].tables[0].indexes.reverse();
    reordered.extensions.reverse();
    reordered.sequences.reverse();

    const first = fingerprintSchemaMetadata(original);
    const second = fingerprintSchemaMetadata(reordered);

    expect(first.issues).toEqual([]);
    expect(second.issues).toEqual([]);
    expect(first.canonicalJson).toBe(second.canonicalJson);
    expect(first.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(first.sha256).toBe(second.sha256);
  });

  it("does not mutate the supplied metadata", () => {
    const input = metadata();
    const before = structuredClone(input);

    canonicalizeSchemaMetadata(input);

    expect(input).toEqual(before);
  });

  it("rejects missing or unsupported top-level metadata", () => {
    expect(canonicalizeSchemaMetadata({}).issues).toContain(
      "Fingerprint metadata must contain exactly the supported top-level fields.",
    );
    const input = metadata();
    input.formatVersion = 2;

    expect(canonicalizeSchemaMetadata(input).issues).toContain("formatVersion must be 1.");
  });

  it("rejects missing column metadata and duplicate column names", () => {
    const incomplete = metadata();
    delete incomplete.schemas[0].tables[0].columns[0].identity;
    expect(canonicalizeSchemaMetadata(incomplete).issues).toContain(
      "schemas[0].tables[0].columns[0] is incomplete or malformed.",
    );

    const duplicate = metadata();
    duplicate.schemas[0].tables[0].columns[1].name = "id";
    expect(canonicalizeSchemaMetadata(duplicate).issues).toContain(
      "schemas[0].tables[0].columns: duplicate id.",
    );

    const duplicateOrdinal = metadata();
    duplicateOrdinal.schemas[0].tables[0].columns[1].ordinal = 1;
    expect(canonicalizeSchemaMetadata(duplicateOrdinal).issues).toContain(
      "schemas[0].tables[0].columns: duplicate ordinal 1.",
    );
  });

  it("rejects incomplete constraints and impossible deferral metadata", () => {
    const input = metadata();
    input.schemas[0].tables[0].constraints[0].deferrable = false;
    input.schemas[0].tables[0].constraints[0].initiallyDeferred = true;

    expect(canonicalizeSchemaMetadata(input).issues).toContain(
      "schemas[0].tables[0].constraints[0] is incomplete or malformed.",
    );
  });

  it("rejects duplicate table, index, and sequence identities", () => {
    const duplicateTable = metadata();
    duplicateTable.schemas[0].tables.push(
      structuredClone(duplicateTable.schemas[0].tables[0]),
    );
    expect(canonicalizeSchemaMetadata(duplicateTable).issues).toContain(
      "schemas[0].tables: duplicate example.",
    );

    const duplicateIndex = metadata();
    duplicateIndex.schemas[0].tables[0].indexes.push(
      structuredClone(duplicateIndex.schemas[0].tables[0].indexes[0]),
    );
    expect(canonicalizeSchemaMetadata(duplicateIndex).issues).toContain(
      "schemas[0].tables[0].indexes: duplicate example_pkey.",
    );

    const duplicateSequence = metadata();
    duplicateSequence.sequences.push(structuredClone(duplicateSequence.sequences[0]));
    expect(canonicalizeSchemaMetadata(duplicateSequence).issues).toContain(
      "sequences: duplicate public.example_id_seq.",
    );
  });

  it("rejects malformed sequence definitions and duplicate extensions", () => {
    const badSequence = metadata();
    badSequence.sequences[0].increment = "0";
    expect(canonicalizeSchemaMetadata(badSequence).issues).toContain(
      "sequences[0] is incomplete or malformed.",
    );

    const outOfRangeSequence = metadata();
    outOfRangeSequence.sequences[0].startValue = "0";
    expect(canonicalizeSchemaMetadata(outOfRangeSequence).issues).toContain(
      "sequences[0] is incomplete or malformed.",
    );

    const duplicateExtension = metadata();
    duplicateExtension.extensions.push(
      structuredClone(duplicateExtension.extensions[0]),
    );
    expect(canonicalizeSchemaMetadata(duplicateExtension).issues).toContain(
      "extensions: duplicate pg_catalog.plpgsql.",
    );
  });

  it("does not return a fingerprint when metadata is invalid", () => {
    const input = metadata();
    input.schemas[0].tables[0].columns = [];

    const result = fingerprintSchemaMetadata(input);
    expect(result.issues).toContain(
      "schemas[0].tables[0] must contain at least one valid column.",
    );
    expect(result.sha256).toBeNull();
  });
});
