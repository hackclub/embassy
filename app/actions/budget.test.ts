import { beforeEach, describe, expect, it, mock } from "bun:test";

let currentRole: string | null = "ADMIN";
const realOrg = await import("@/lib/org");
mock.module("@/lib/org", () => ({
  ...realOrg,
  getCurrentUserWithRole: async () => (currentRole ? { id: "user-1", role: currentRole } : null),
}));
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({ ...realRateLimit, rateLimitIdentifier: async () => ({ allowed: true }) }));
const realAudit = await import("@/lib/audit");
mock.module("@/lib/audit", () => ({ ...realAudit, auditLog: async () => undefined }));

const create = mock(async (args: { data: Record<string, unknown> }) => ({ id: "entry-1", ...args.data }));
const updateMany = mock(async () => ({ count: 1 }));
const deleteMany = mock(async () => ({ count: 0 }));
const findUnique = mock(async () => null);
mock.module("@/lib/prisma", () => ({
  prisma: {
    budgetEntry: { create, updateMany, deleteMany, findUnique },
    budgetOrderExclusion: { upsert: mock(async () => ({})), deleteMany: mock(async () => ({ count: 0 })) },
    shopOrder: { findUnique: mock(async () => null) },
  },
}));
const syncHcb = mock(async () => ({ ok: true, created: 0, updated: 0, total: 0 }));
const realBudget = await import("@/lib/services/budget.service");
mock.module("@/lib/services/budget.service", () => ({
  ...realBudget,
  syncHcb,
  syncAirtableHours: async () => ({ ok: false, error: "off" }),
}));
mock.module("@/lib/services/budgetReminder.service", () => ({ postBudgetReminder: async () => ({ off: true }) }));

const actions = await import("./budget");

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const validEntry = {
  memo: "Stickers",
  amount: "12.50",
  direction: "out",
  category: "EXTERNAL",
  occurredOn: "2026-11-05",
};

beforeEach(() => {
  create.mockClear();
  updateMany.mockClear();
  deleteMany.mockClear();
  syncHcb.mockClear();
});

describe("budget actions authorization", () => {
  for (const role of [null, "PARTICIPANT", "ORGANIZER", "ADMIN"]) {
    it(`refuses ${role ?? "signed out"} users and touches nothing`, async () => {
      currentRole = role;
      expect((await actions.addBudgetEntryAction({}, form(validEntry))).error).toBeDefined();
      expect((await actions.syncBudgetAction()).error).toBeDefined();
      expect((await actions.setBudgetCategoryAction("entry-1", "FINE")).error).toBeDefined();
      expect((await actions.setBudgetEntryExcludedAction("entry-1", true)).error).toBeDefined();
      expect((await actions.deleteManualBudgetEntryAction("entry-1")).error).toBeDefined();
      expect((await actions.setOrderExcludedAction("order-1", true)).error).toBeDefined();
      expect((await actions.sendBudgetReminderAction()).error).toBeDefined();
      expect(create).not.toHaveBeenCalled();
      expect(updateMany).not.toHaveBeenCalled();
      expect(deleteMany).not.toHaveBeenCalled();
      expect(syncHcb).not.toHaveBeenCalled();
    });
  }
});

describe("budget actions for superadmins", () => {
  beforeEach(() => {
    currentRole = "SUPERADMIN";
  });

  it("stores money out as negative cents with a locked category", async () => {
    const result = await actions.addBudgetEntryAction({}, form(validEntry));
    expect(result.ok).toBe("Added -$12.50");
    const data = create.mock.calls[0]![0].data;
    expect(data.amountCents).toBe(-1250);
    expect(data.source).toBe("MANUAL");
    expect(data.categoryLocked).toBe(true);
  });

  it("rejects zero, negative and malformed amounts", async () => {
    for (const amount of ["0", "-5", "12.345", "lots"]) {
      expect((await actions.addBudgetEntryAction({}, form({ ...validEntry, amount }))).error).toBeDefined();
    }
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects unknown categories", async () => {
    expect((await actions.setBudgetCategoryAction("entry-1", "BRIBES")).error).toBe("Invalid category");
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("only deletes manual entries", async () => {
    const result = await actions.deleteManualBudgetEntryAction("hcb-entry");
    expect(deleteMany.mock.calls[0]).toEqual([{ where: { id: "hcb-entry", source: "MANUAL" } }] as never);
    expect(result.error).toContain("Only manual entries");
  });

  it("refuses to exclude an order that does not exist", async () => {
    expect((await actions.setOrderExcludedAction("missing", true)).error).toBe("Order not found");
  });
});
