import { describe, expect, test } from "bun:test";
import {
  buildLedgerRows,
  ledgerCsv,
  ledgerHeader,
  type LedgerTransaction,
} from "./userLedger";

const reviewer = {
  id: "reviewer-1",
  slackId: "U1",
  displayName: "Rev",
  name: "Rev Legal",
};
const fulfiller = {
  id: "staff-1",
  slackId: "U2",
  displayName: null,
  name: null,
};
const slackNames = new Map([
  ["U1", "rev-slack"],
  ["U2", "staff-slack"],
]);
const staffNames = { slackNames, canViewNames: false };
const superadminNames = { slackNames, canViewNames: true };

function earned(overrides: Partial<LedgerTransaction> = {}): LedgerTransaction {
  return {
    id: "tx-earn",
    amount: 40,
    type: "EARNED",
    description: null,
    createdAt: new Date("2026-01-02T00:00:00Z"),
    submission: {
      id: "sub-1",
      title: "Robot arm v1",
      status: "APPROVED",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      reviewedAt: new Date("2026-01-02T00:00:00Z"),
      ariDecision: "approved",
      ariApprovedHours: 8,
      reviewer,
      project: { id: "proj-1", title: "Robot arm" },
    },
    shopOrder: null,
    ...overrides,
  };
}

function spent(overrides: Partial<LedgerTransaction> = {}): LedgerTransaction {
  return {
    id: "tx-spend",
    amount: -25,
    type: "SPENT",
    description: null,
    createdAt: new Date("2026-01-05T00:00:00Z"),
    submission: null,
    shopOrder: {
      id: "order-1",
      quantity: 1,
      status: "FULFILLED",
      createdAt: new Date("2026-01-05T00:00:00Z"),
      fulfilledAt: new Date("2026-01-09T00:00:00Z"),
      fulfillmentNote: "shipped",
      cancelledAt: null,
      item: { name: "Sticker pack" },
      fulfilledBy: fulfiller,
      cancelledBy: null,
    },
    ...overrides,
  };
}

function column(row: string[], name: string): string {
  return row[ledgerHeader.indexOf(name)] ?? "";
}

function onlyRow(transaction: LedgerTransaction): string[] {
  const [row] = buildLedgerRows([transaction], staffNames);
  if (!row) throw new Error("expected one ledger row");
  return row;
}

describe("buildLedgerRows", () => {
  test("sorts oldest first and keeps a running balance", () => {
    const rows = buildLedgerRows([spent(), earned()], staffNames);
    expect(rows.map((row) => column(row, "Type"))).toEqual(["earned", "spent"]);
    expect(rows.map((row) => column(row, "Running balance"))).toEqual([
      "40",
      "15",
    ]);
  });

  test("traces earned stamps back to the project and reviewer", () => {
    const row = onlyRow(earned());
    expect(column(row, "Project")).toBe("Robot arm");
    expect(column(row, "Submission")).toBe("Robot arm v1");
    expect(column(row, "Approved hours")).toBe("8");
    expect(column(row, "Review decision")).toBe("approved");
    expect(column(row, "Reviewed by")).toBe("rev-slack");
    expect(column(row, "Reason")).toBe("Approved ship: Robot arm v1");
  });

  test("shows what was bought and who fulfilled it", () => {
    const row = onlyRow(spent());
    expect(column(row, "Item")).toBe("Sticker pack");
    expect(column(row, "Order status")).toBe("fulfilled");
    expect(column(row, "Fulfilled by")).toBe("staff-slack");
    expect(column(row, "Fulfilled at")).toBe("2026-01-09T00:00:00.000Z");
    expect(column(row, "Reason")).toBe("Bought 1 × Sticker pack");
  });

  test("prefers the stored description and leaves unlinked columns blank", () => {
    const row = onlyRow(
      earned({
        type: "ADJUSTED",
        amount: 5,
        description: "manual fix",
        submission: null,
      }),
    );
    expect(column(row, "Reason")).toBe("manual fix");
    expect(column(row, "Project")).toBe("");
    expect(column(row, "Fulfilled by")).toBe("");
  });

  test("breaks same-instant ties by id so exports are stable", () => {
    const at = new Date("2026-02-01T00:00:00Z");
    const rows = buildLedgerRows(
      [
        spent({ id: "tx-b", createdAt: at }),
        earned({ id: "tx-a", createdAt: at }),
      ],
      staffNames,
    );
    expect(rows.map((row) => column(row, "Transaction ID"))).toEqual([
      "tx-a",
      "tx-b",
    ]);
  });
});

describe("ledger names", () => {
  test("never shows the real name to non-superadmins", () => {
    const row = onlyRow(earned({ shopOrder: null }));
    expect(row.join(",")).not.toContain("Rev Legal");
    expect(column(row, "Reviewed by")).toBe("rev-slack");
  });

  test("falls back to a neutral label without a slack name", () => {
    const row = onlyRow(
      earned({
        submission: {
          ...earned().submission!,
          reviewer: { id: "x", slackId: null },
        },
      }),
    );
    expect(column(row, "Reviewed by")).toBe("Unknown");
  });

  test("superadmins see the preferred name", () => {
    const [row] = buildLedgerRows([earned()], superadminNames);
    expect(column(row ?? [], "Reviewed by")).toBe("Rev");
  });
});

describe("ledgerCsv", () => {
  test("guards formula-looking cells", () => {
    const csv = ledgerCsv(
      [earned({ description: "=HYPERLINK(1)" })],
      staffNames,
    );
    expect(csv.split("\r\n")[0]).toBe(ledgerHeader.join(","));
    expect(csv).toContain("'=HYPERLINK(1)");
  });
});
