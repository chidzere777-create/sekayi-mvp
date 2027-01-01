import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildSchemaVerificationMetadata,
  compareSchemaVerification,
  fingerprintStructuralMetadata,
  fingerprintOrdinalMetadata,
  normalizeReviewedOrdinals,
} from "../src/migrations/schema-verification.mjs";

const BASELINE_ID = "00000000_sekayi_baseline_v1";
const BASELINE_SHA = "b13367bf810eabb764a65ceb027044507c055f09b316409e4e74ca1c22e7cf00";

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
            name: "id", ordinal: 1, type: "integer", nullable: false,
            defaultExpression: null, generated: false, identity: false,
          },
          {
            name: "label", ordinal: 2, type: "text", nullable: true,
            defaultExpression: null, generated: false, identity: false,
          },
        ],
        constraints: [{
          name: "example_pkey", kind: "primary_key", definition: "PRIMARY KEY (id)",
          validated: true, deferrable: false, initiallyDeferred: false,
        }],
        indexes: [{
          name: "example_pkey",
          definition: "CREATE UNIQUE INDEX example_pkey ON public.example USING btree (id)",
          unique: true, valid: true, ready: true,
        }],
      }],
    }],
    sequences: [{
      schema: "public", name: "example_id_seq", dataType: "bigint",
      startValue: "1", increment: "1", minimum: "1",
      maximum: "9223372036854775807", cache: "1", cycle: false,
      ownedBy: { schema: "public", table: "example", column: "id" },
      defaultExpression: "nextval('example_id_seq'::regclass)",
    }],
  };
}

function verification(input, extras) {
  const built = buildSchemaVerificationMetadata(input, extras);
  expect(built.issues).toEqual([]);
  return built;
}

function declaration(expectedBuilt, differences) {
  return {
    formatVersion: 1,
    baselineId: BASELINE_ID,
    baselineSha256: BASELINE_SHA,
    structuralSha256: fingerprintStructuralMetadata(expectedBuilt.structuralMetadata).sha256,
    reviewStatus: "approved",
    exceptions: differences.map(({ key, expectedOrdinal, observedOrdinal }) => {
      const [schema, table, column] = key.split(".");
      return {
        schema, table, column, expectedOrdinal, observedOrdinal,
        reason: "Exact reviewed test fixture.",
        reviewStatus: "approved",
      };
    }),
  };
}

function compare(expected, actual, exceptionDeclaration = null, extras = {}) {
  const expectedBuilt = verification(expected, extras.expected);
  const actualBuilt = verification(actual, extras.actual);
  return compareSchemaVerification({
    expectedStructural: expectedBuilt.structuralMetadata,
    actualStructural: actualBuilt.structuralMetadata,
    expectedOrdinals: expectedBuilt.ordinals,
    actualOrdinals: actualBuilt.ordinals,
    exceptionDeclaration,
    baselineId: BASELINE_ID,
    baselineSha256: BASELINE_SHA,
  });
}

describe("strict structural and independent ordinal verification", () => {
  it("accepts exact canonical structure and order without exceptions", () => {
    const input = metadata();
    const result = compare(input, structuredClone(input));
    expect(result.matches).toBe(true);
    expect(result.structuralMatches).toBe(true);
    expect(result.ordinalMatches).toBe(true);
    expect(result.differences).toEqual([]);
  });

  it("reports ordinal-only differences while preserving structural parity", () => {
    const expected = metadata();
    const actual = structuredClone(expected);
    actual.schemas[0].tables[0].columns[1].ordinal = 3;
    const result = compare(expected, actual);
    expect(result.matches).toBe(false);
    expect(result.structuralMatches).toBe(true);
    expect(result.ordinalMatches).toBe(false);
    expect(result.differences).toEqual([
      { key: "public.example.label", expectedOrdinal: 2, observedOrdinal: 3 },
    ]);
  });

  it("accepts only an exact approved ordinal exception", () => {
    const expected = metadata();
    const actual = structuredClone(expected);
    actual.schemas[0].tables[0].columns[1].ordinal = 3;
    const expectedBuilt = verification(expected);
    const actualBuilt = verification(actual);
    const initial = compareSchemaVerification({
      expectedStructural: expectedBuilt.structuralMetadata,
      actualStructural: actualBuilt.structuralMetadata,
      expectedOrdinals: expectedBuilt.ordinals,
      actualOrdinals: actualBuilt.ordinals,
      baselineId: BASELINE_ID,
      baselineSha256: BASELINE_SHA,
    });
    const result = compareSchemaVerification({
      expectedStructural: expectedBuilt.structuralMetadata,
      actualStructural: actualBuilt.structuralMetadata,
      expectedOrdinals: expectedBuilt.ordinals,
      actualOrdinals: actualBuilt.ordinals,
      exceptionDeclaration: declaration(expectedBuilt, initial.differences),
      baselineId: BASELINE_ID,
      baselineSha256: BASELINE_SHA,
    });
    expect(result.matches).toBe(true);
    expect(result.structuralMatches).toBe(true);
    expect(result.ordinalMatches).toBe(true);
    const normalized = normalizeReviewedOrdinals(actual, declaration(expectedBuilt, initial.differences), {
      baselineId: BASELINE_ID,
      baselineSha256: BASELINE_SHA,
      structuralSha256: fingerprintStructuralMetadata(expectedBuilt.structuralMetadata).sha256,
    });
    expect(normalized.issues).toEqual([]);
    expect(normalized.metadata.schemas[0].tables[0].columns[1].ordinal).toBe(2);
  });

  it("rejects changed, missing, extra, and duplicate column mappings", () => {
    const expected = metadata();
    const changedOrder = structuredClone(expected);
    changedOrder.schemas[0].tables[0].columns[1].ordinal = 3;
    const approved = declaration(verification(expected), [{
      key: "public.example.label", expectedOrdinal: 2, observedOrdinal: 3,
    }]);
    const changedAgain = structuredClone(changedOrder);
    changedAgain.schemas[0].tables[0].columns[1].ordinal = 4;
    expect(compare(expected, changedAgain, approved).matches).toBe(false);

    const missing = structuredClone(expected);
    missing.schemas[0].tables[0].columns.pop();
    expect(compare(expected, missing).structuralMatches).toBe(false);
    const extra = structuredClone(expected);
    extra.schemas[0].tables[0].columns.push({
      name: "extra", ordinal: 3, type: "text", nullable: true,
      defaultExpression: null, generated: false, identity: false,
    });
    expect(compare(expected, extra).structuralMatches).toBe(false);
    const duplicate = structuredClone(expected);
    duplicate.schemas[0].tables[0].columns[1].name = "id";
    expect(buildSchemaVerificationMetadata(duplicate).issues.join(" "))
      .toMatch(/duplicate id/);
  });

  it("rejects type, nullability, and default differences independently", () => {
    for (const mutate of [
      (input) => { input.schemas[0].tables[0].columns[1].type = "varchar"; },
      (input) => { input.schemas[0].tables[0].columns[1].nullable = false; },
      (input) => { input.schemas[0].tables[0].columns[1].defaultExpression = "'x'::text"; },
    ]) {
      const expected = metadata();
      const actual = structuredClone(expected);
      mutate(actual);
      const result = compare(expected, actual);
      expect(result.structuralMatches).toBe(false);
      expect(result.matches).toBe(false);
    }
  });

  it("rejects key, foreign-key, check, and partial-index definition differences", () => {
    const mutations = [
      (input) => { input.schemas[0].tables[0].constraints[0].definition = "PRIMARY KEY (label)"; },
      (input) => { input.schemas[0].tables[0].constraints[0] = {
        name: "example_fk", kind: "foreign_key", definition: "FOREIGN KEY (id) REFERENCES other(id)",
        validated: true, deferrable: false, initiallyDeferred: false,
      }; },
      (input) => { input.schemas[0].tables[0].constraints[0] = {
        name: "example_check", kind: "check", definition: "CHECK (id > 0)",
        validated: true, deferrable: false, initiallyDeferred: false,
      }; },
      (input) => { input.schemas[0].tables[0].indexes[0].definition += " WHERE id > 0"; },
    ];
    for (const mutate of mutations) {
      const expected = metadata();
      const actual = structuredClone(expected);
      mutate(actual);
      expect(compare(expected, actual).structuralMatches).toBe(false);
    }
  });

  it("rejects sequence ownership, explicit collation, and custom-type differences", () => {
    const expected = metadata();
    const wrongOwner = structuredClone(expected);
    wrongOwner.sequences[0].ownedBy.column = "label";
    expect(compare(expected, wrongOwner).structuralMatches).toBe(false);

    const collation = {
      schema: "public",
      table: "example",
      column: "label",
      collationSchema: "public",
      collationName: "test_collation",
      definition: {
        provider: "c", deterministic: true, collate: "C", ctype: "C", version: null,
      },
    };
    expect(compare(expected, expected, null, {
      expected: { columnCollations: [], customTypes: [] },
      actual: { columnCollations: [collation], customTypes: [] },
    }).structuralMatches).toBe(false);

    const customType = {
      schema: "public", name: "test_enum", kind: "e",
      baseType: null, notNull: false, defaultExpression: null,
      enumLabels: ["a", "b"], constraints: [], attributes: [], rangeSubtype: null,
    };
    const withType = structuredClone(expected);
    withType.schemas[0].tables[0].columns[1].type = "public.test_enum";
    expect(compare(expected, withType, null, {
      expected: { columnCollations: [], customTypes: [] },
      actual: { columnCollations: [], customTypes: [customType] },
    }).structuralMatches).toBe(false);
  });

  it("rejects wrong baseline identity, checksum, structural reference, and unknown fields", () => {
    const expected = metadata();
    const actual = structuredClone(expected);
    actual.schemas[0].tables[0].columns[1].ordinal = 3;
    const expectedBuilt = verification(expected);
    const actualBuilt = verification(actual);
    const initial = compareSchemaVerification({
      expectedStructural: expectedBuilt.structuralMetadata,
      actualStructural: actualBuilt.structuralMetadata,
      expectedOrdinals: expectedBuilt.ordinals,
      actualOrdinals: actualBuilt.ordinals,
      baselineId: BASELINE_ID,
      baselineSha256: BASELINE_SHA,
    });
    const valid = declaration(expectedBuilt, initial.differences);
    for (const [key, value] of [
      ["baselineId", "00000000_other_baseline"],
      ["baselineSha256", "0".repeat(64)],
      ["structuralSha256", "f".repeat(64)],
    ]) {
      expect(compareSchemaVerification({
        expectedStructural: expectedBuilt.structuralMetadata,
        actualStructural: actualBuilt.structuralMetadata,
        expectedOrdinals: expectedBuilt.ordinals,
        actualOrdinals: actualBuilt.ordinals,
        exceptionDeclaration: { ...valid, [key]: value },
        baselineId: BASELINE_ID,
        baselineSha256: BASELINE_SHA,
      }).matches).toBe(false);
    }
    expect(compareSchemaVerification({
      expectedStructural: expectedBuilt.structuralMetadata,
      actualStructural: actualBuilt.structuralMetadata,
      expectedOrdinals: expectedBuilt.ordinals,
      actualOrdinals: actualBuilt.ordinals,
      exceptionDeclaration: { ...valid, wildcard: "public.example.*" },
      baselineId: BASELINE_ID,
      baselineSha256: BASELINE_SHA,
    }).matches).toBe(false);
  });

  it("requires approved provenance for the known environment-specific declaration", async () => {
    const declarationFile = JSON.parse(await readFile(
      new URL("../src/migrations/adoption-ordinal-exceptions.json", import.meta.url),
      "utf8",
    ));
    const evidence = await readFile(new URL(
      "../audit-evidence/sekayi-dev-catalog-public-orders-products-workers-providers-20270101092146.json",
      import.meta.url,
    ));
    const evidenceSha256 = createHash("sha256").update(evidence).digest("hex");

    expect(declarationFile.reviewStatus).toBe("approved");
    expect(declarationFile.review).toEqual({
      evidenceSha256: "4726b8b7791dafb1fa3d0db1232454a1f4b5cf7d4d7dfaf1e0f50886a6291211",
      reviewedBy: "chidzere777-create",
      reviewedAt: "2027-01-01T09:30:21.702Z",
    });
    expect(evidenceSha256).toBe(declarationFile.review.evidenceSha256);
    expect(declarationFile.exceptions).toHaveLength(20);
    expect(declarationFile.exceptions.every((entry) => entry.reviewStatus === "approved"))
      .toBe(true);
    expect(declarationFile.baselineId).toBe(BASELINE_ID);
    expect(declarationFile.baselineSha256).toBe(BASELINE_SHA);
    const mappings = Object.fromEntries(declarationFile.exceptions.map((entry) => [
      `${entry.table}.${entry.column}`,
      [entry.expectedOrdinal, entry.observedOrdinal],
    ]));
    expect(mappings).toEqual({
      "orders.checkout_attempt_id": [3, 8],
      "orders.status": [4, 3],
      "orders.total": [5, 4],
      "orders.delivery_location": [6, 5],
      "orders.created_at": [7, 6],
      "orders.updated_at": [8, 7],
      "products.images": [10, 12],
      "products.bulk_import_key": [11, 13],
      "products.created_at": [12, 10],
      "products.updated_at": [13, 11],
      "workers_providers.public_phone": [15, 20],
      "workers_providers.public_whatsapp": [16, 21],
      "workers_providers.public_contact_opt_in": [17, 22],
      "workers_providers.public_contact_consented_at": [18, 23],
      "workers_providers.public_contact_pending_review": [19, 24],
      "workers_providers.status": [20, 15],
      "workers_providers.submitted_at": [21, 16],
      "workers_providers.reviewed_at": [22, 17],
      "workers_providers.created_at": [23, 18],
      "workers_providers.updated_at": [24, 19],
    });
  });

  it("canonicalizes structural and ordinal outputs deterministically", () => {
    const expected = metadata();
    const reversed = structuredClone(expected);
    reversed.schemas[0].tables[0].columns.reverse();
    const first = verification(expected);
    const second = verification(reversed);
    expect(fingerprintStructuralMetadata(first.structuralMetadata).sha256)
      .toBe(fingerprintStructuralMetadata(second.structuralMetadata).sha256);
    expect(fingerprintOrdinalMetadata(first.ordinals).sha256)
      .toBe(fingerprintOrdinalMetadata(second.ordinals).sha256);
  });
});
