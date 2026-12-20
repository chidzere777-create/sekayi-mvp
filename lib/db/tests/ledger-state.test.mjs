import { describe, expect, it } from "vitest";
import { validateLedgerState } from "../src/migrations/ledger-state.mjs";

const checksum = (character) => character.repeat(64);
const baseline = {
  id: "00000000_sekayi_baseline_v1",
  sha256: checksum("a"),
  kind: "baseline",
  includes: [
    "20261115_add_products_bulk_import_key",
    "20261218_workers_disputes",
  ],
};
const productsMigration = {
  id: "20261115_add_products_bulk_import_key",
  sha256: checksum("b"),
  kind: "migration",
};
const disputesMigration = {
  id: "20261218_workers_disputes",
  sha256: checksum("c"),
  kind: "migration",
};
const forwardMigration = {
  id: "20270101_forward_change",
  sha256: checksum("d"),
  kind: "migration",
  requires: [baseline.id],
};
const migrations = [
  baseline,
  productsMigration,
  disputesMigration,
  forwardMigration,
];
const appliedBaseline = {
  migrationId: baseline.id,
  checksum: baseline.sha256,
  disposition: "applied",
};
const includedRows = [
  {
    migrationId: productsMigration.id,
    checksum: productsMigration.sha256,
    disposition: "included_in_baseline",
    baselineId: baseline.id,
  },
  {
    migrationId: disputesMigration.id,
    checksum: disputesMigration.sha256,
    disposition: "included_in_baseline",
    baselineId: baseline.id,
  },
];

describe("database-free migration ledger validation", () => {
  it("offers only the baseline before any ledger records exist", () => {
    const result = validateLedgerState({ migrations, ledgerEntries: [] });

    expect(result.issues).toEqual([]);
    expect(result.ready).toEqual([baseline.id]);
    expect(result.blocked).toEqual([
      { id: forwardMigration.id, missingPrerequisites: [baseline.id] },
    ]);
  });

  it("accepts baseline-included historical migrations without treating them as executed", () => {
    const result = validateLedgerState({
      migrations,
      ledgerEntries: [appliedBaseline, ...includedRows],
    });

    expect(result.issues).toEqual([]);
    expect(result.completed).toEqual([
      baseline.id,
      productsMigration.id,
      disputesMigration.id,
    ]);
    expect(result.ready).toEqual([forwardMigration.id]);
  });

  it("accepts adoption only for a baseline", () => {
    const result = validateLedgerState({
      migrations,
      ledgerEntries: [
        { ...appliedBaseline, disposition: "adopted" },
        ...includedRows,
      ],
    });

    expect(result.issues).toEqual([]);
  });

  it("rejects unknown and duplicate ledger migration IDs", () => {
    const result = validateLedgerState({
      migrations,
      ledgerEntries: [
        appliedBaseline,
        { ...appliedBaseline },
        {
          migrationId: "20270102_unknown",
          checksum: checksum("e"),
          disposition: "applied",
        },
      ],
    });

    expect(result.issues).toContain(`${baseline.id}: duplicate ledger entry.`);
    expect(result.issues).toContain("20270102_unknown: unknown ledger migration ID.");
  });

  it("rejects invalid dispositions and baseline relationships", () => {
    const result = validateLedgerState({
      migrations,
      ledgerEntries: [
        { ...appliedBaseline, disposition: "maybe_applied" },
        {
          migrationId: productsMigration.id,
          checksum: productsMigration.sha256,
          disposition: "included_in_baseline",
          baselineId: disputesMigration.id,
        },
        {
          migrationId: disputesMigration.id,
          checksum: disputesMigration.sha256,
          disposition: "adopted",
        },
      ],
    });

    expect(result.issues).toContain(`${baseline.id}: invalid ledger disposition.`);
    expect(result.issues).toContain(
      `${productsMigration.id}: ledger baseline relationship does not match manifest.`,
    );
    expect(result.issues).toContain(
      `${disputesMigration.id}: only a baseline may be adopted.`,
    );
  });

  it("rejects a missing baseline-inclusion record", () => {
    const result = validateLedgerState({
      migrations,
      ledgerEntries: [appliedBaseline, includedRows[0]],
    });

    expect(result.issues).toContain(
      `${disputesMigration.id}: missing baseline-inclusion ledger record.`,
    );
  });

  it("rejects ledger checksum drift", () => {
    const result = validateLedgerState({
      migrations,
      ledgerEntries: [{ ...appliedBaseline, checksum: checksum("f") }],
    });

    expect(result.issues).toContain(
      `${baseline.id}: ledger checksum does not match manifest.`,
    );
  });

  it("blocks pending migrations whose prerequisites are not recorded", () => {
    const dependent = {
      ...forwardMigration,
      requires: [baseline.id, disputesMigration.id],
    };
    const result = validateLedgerState({
      migrations: [baseline, productsMigration, disputesMigration, dependent],
      ledgerEntries: [],
    });

    expect(result.ready).toEqual([baseline.id]);
    expect(result.blocked).toEqual([
      {
        id: dependent.id,
        missingPrerequisites: [baseline.id, disputesMigration.id],
      },
    ]);
  });

  it("rejects unknown prerequisites and prerequisite cycles", () => {
    const first = {
      id: "20270102_first",
      sha256: checksum("e"),
      kind: "migration",
      requires: ["20270103_second", "20270104_missing"],
    };
    const second = {
      id: "20270103_second",
      sha256: checksum("f"),
      kind: "migration",
      requires: [first.id],
    };
    const result = validateLedgerState({
      migrations: [first, second],
      ledgerEntries: [],
    });

    expect(result.issues).toContain(
      `${first.id}: requires unknown migration 20270104_missing.`,
    );
    expect(result.issues).toContain(`${first.id}: prerequisite cycle detected.`);
  });

  it("rejects an applied migration recorded before its prerequisite", () => {
    const result = validateLedgerState({
      migrations,
      ledgerEntries: [{
        migrationId: forwardMigration.id,
        checksum: forwardMigration.sha256,
        disposition: "applied",
      }],
    });

    expect(result.issues).toContain(
      `${forwardMigration.id}: recorded before prerequisite ${baseline.id}.`,
    );
  });

  it("rejects malformed migration identities and duplicate manifest IDs", () => {
    const result = validateLedgerState({
      migrations: [
        { ...baseline, id: "bad id" },
        baseline,
        baseline,
        { ...productsMigration, sha256: "not-a-checksum" },
      ],
      ledgerEntries: [],
    });

    expect(result.issues).toContain("Migration 1 has an invalid id.");
    expect(result.issues).toContain(`${baseline.id}: duplicate manifest migration ID.`);
    expect(result.issues).toContain(`${productsMigration.id}: invalid manifest checksum.`);
  });
});
