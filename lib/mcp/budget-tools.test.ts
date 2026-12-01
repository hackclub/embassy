import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

const auditLog = mock<(params: unknown) => Promise<undefined>>(async () => undefined);
mock.module("@/lib/audit", () => ({ auditLog }));

const baseEntry = {
  id: "entry-1",
  source: "MANUAL",
  hcbTransactionId: null,
  amountCents: -1250,
  memo: "Stickers",
  category: "EXTERNAL",
  categoryLocked: true,
  occurredOn: new Date("2026-11-05T00:00:00Z"),
  pending: false,
  receiptMissing: false,
  hcbUrl: null,
  note: null,
  createdById: "admin-1",
  excludedAt: null,
  excludedById: null,
  excludeReason: null,
  createdAt: new Date("2026-11-05T10:00:00Z"),
  updatedAt: new Date("2026-11-05T10:00:00Z"),
};

let storedEntry: Record<string, unknown> | null = baseEntry;
let updateCount = 1;
let deleteCount = 1;
let storedOrder: { id: string } | null = { id: "order-1" };
const createEntry = mock(async (args: { data: Record<string, unknown> }) => ({
  ...baseEntry,
  ...args.data,
}));
const findEntry = mock(async () => storedEntry);
const findEntries = mock<(args: unknown) => Promise<unknown>>(async () => [baseEntry, { ...baseEntry, id: "entry-2" }]);
const updateEntries = mock<(args: unknown) => Promise<unknown>>(async () => ({ count: updateCount }));
const deleteEntries = mock<(args: unknown) => Promise<unknown>>(async () => ({ count: deleteCount }));
const upsertExclusion = mock<(args: unknown) => Promise<unknown>>(async () => ({}));
const deleteExclusions = mock<(args: unknown) => Promise<unknown>>(async () => ({ count: 1 }));
const findExclusion = mock(async () => null);
const findSyncState = mock(async () => null);
mock.module("@/lib/prisma", () => ({
  prisma: {
    budgetEntry: {
      create: createEntry,
      findUnique: findEntry,
      findMany: findEntries,
      updateMany: updateEntries,
      deleteMany: deleteEntries,
    },
    budgetOrderExclusion: {
      upsert: upsertExclusion,
      deleteMany: deleteExclusions,
      findUnique: findExclusion,
    },
    shopOrder: { findUnique: mock(async () => storedOrder) },
    budgetSyncState: { findUnique: findSyncState },
  },
}));

const syncHcb = mock(async () => ({ ok: false as const, error: "Set HCB_ORG_SLUG to sync from HCB." }));
const syncAirtableHours = mock(async () => ({
  ok: false as const,
  error: "Unified Airtable is not configured.",
}));
const realBudgetService = await import("@/lib/services/budget.service");
mock.module("@/lib/services/budget.service", () => ({
  ...realBudgetService,
  syncHcb,
  syncAirtableHours,
}));

const revalidatePath = mock<(path: string) => undefined>(() => undefined);
mock.module("next/cache", () => ({ revalidatePath }));

let rateLimitAllowed = true;
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({
    allowed: rateLimitAllowed,
    remaining: 0,
    resetTime: Date.now() + 60_000,
    totalRequests: 1,
  }),
}));

const { registerBudgetReadTools, registerBudgetWriteTools } = await import("./budget-tools");

type Handler = (args: Record<string, unknown>) => Promise<{
  structuredContent: Record<string, unknown>;
}>;
type Definition = { inputSchema: { safeParse: (value: unknown) => { success: boolean } } };

function capture(register: (server: McpServer, actor: McpActor) => void, role: McpActor["role"]) {
  const handlers = new Map<string, Handler>();
  const definitions = new Map<string, Definition>();
  const server = {
    registerTool(name: string, definition: Definition, callback: Handler) {
      handlers.set(name, callback);
      definitions.set(name, definition);
    },
  } as unknown as McpServer;
  register(server, {
    userId: "admin-1",
    role,
    scopes: ["admin:read", "admin:write"],
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  });
  return { handlers, definitions };
}

function writeTool(name: string, role: McpActor["role"] = "SUPERADMIN") {
  const handler = capture(registerBudgetWriteTools, role).handlers.get(name);
  if (!handler) throw new Error(`${name} was not registered`);
  return handler;
}

beforeEach(() => {
  for (const fn of [
    auditLog,
    createEntry,
    findEntry,
    findEntries,
    updateEntries,
    deleteEntries,
    upsertExclusion,
    deleteExclusions,
    syncHcb,
    syncAirtableHours,
    revalidatePath,
  ]) {
    fn.mockClear();
  }
  storedEntry = baseEntry;
  updateCount = 1;
  deleteCount = 1;
  storedOrder = { id: "order-1" };
  rateLimitAllowed = true;
});

describe("budget write tools authorization", () => {
  test("every write tool refuses an owner below superadmin and touches nothing", async () => {
    const calls: [string, Record<string, unknown>][] = [
      ["add_budget_entry", { memo: "Stickers", amount: "5", direction: "out", category: "EXTERNAL", occurredOn: "2026-11-05" }],
      ["set_budget_entry_category", { id: "entry-1", category: "FINE" }],
      ["set_budget_entry_excluded", { id: "entry-1", excluded: true }],
      ["delete_manual_budget_entry", { id: "entry-1" }],
      ["set_budget_order_excluded", { shopOrderId: "order-1", excluded: true }],
      ["sync_budget", {}],
    ];
    for (const [name, args] of calls) {
      await expect(writeTool(name, "ADMIN")(args)).rejects.toThrow(
        "Only superadmins can edit the budget.",
      );
    }
    expect(createEntry).not.toHaveBeenCalled();
    expect(updateEntries).not.toHaveBeenCalled();
    expect(deleteEntries).not.toHaveBeenCalled();
    expect(upsertExclusion).not.toHaveBeenCalled();
    expect(syncHcb).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("read tools refuse an admin who is not a superadmin", async () => {
    const { handlers } = capture(registerBudgetReadTools, "ADMIN");

    await expect(handlers.get("list_budget_entries")?.({ limit: 25 })).rejects.toThrow(
      "Only superadmins can edit the budget.",
    );
    await expect(handlers.get("get_budget_overview")?.({})).rejects.toThrow(
      "Only superadmins can edit the budget.",
    );
  });

  test("write tools stop at the rate limit", async () => {
    rateLimitAllowed = false;

    await expect(writeTool("sync_budget")({})).rejects.toThrow(/rate limit/);
    expect(syncHcb).not.toHaveBeenCalled();
  });
});

describe("add_budget_entry", () => {
  const args = {
    memo: "Stickers",
    amount: "12.50",
    direction: "out",
    category: "EXTERNAL",
    occurredOn: "2026-11-05",
  };

  test("stores money out as negative cents, audits and revalidates", async () => {
    const result = await writeTool("add_budget_entry")(args);

    const data = (createEntry.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({ amountCents: -1250, source: "MANUAL", categoryLocked: true });
    expect(result.structuredContent).toMatchObject({
      before: null,
      after: { amountCents: -1250, category: "EXTERNAL", occurredOn: "2026-11-05" },
    });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "BUDGET_ENTRY_CREATED", actor: "admin-1" }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/admin/budget");
  });

  test("accepts a numeric amount", async () => {
    await writeTool("add_budget_entry")({ ...args, amount: 3, direction: "in" });

    const data = (createEntry.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;
    expect(data.amountCents).toBe(300);
  });

  test("rejects zero, negative and malformed amounts", async () => {
    for (const amount of ["0", "-5", "12.345", "lots"]) {
      await expect(writeTool("add_budget_entry")({ ...args, amount })).rejects.toThrow();
    }
    expect(createEntry).not.toHaveBeenCalled();
  });

  test("the schema rejects unknown categories and bad dates", () => {
    const schema = capture(registerBudgetWriteTools, "SUPERADMIN").definitions.get(
      "add_budget_entry",
    )?.inputSchema;

    expect(schema?.safeParse(args).success).toBe(true);
    expect(schema?.safeParse({ ...args, category: "BRIBES" }).success).toBe(false);
    expect(schema?.safeParse({ ...args, occurredOn: "yesterday" }).success).toBe(false);
    expect(schema?.safeParse({ ...args, direction: "sideways" }).success).toBe(false);
  });
});

describe("budget entry edits", () => {
  test("set_budget_entry_category reports before and after and locks the category", async () => {
    storedEntry = { ...baseEntry, category: "OTHER", categoryLocked: false };

    const result = await writeTool("set_budget_entry_category")({ id: "entry-1", category: "FINE" });

    expect(result.structuredContent).toMatchObject({
      before: { category: "OTHER", categoryLocked: false },
      after: { category: "FINE", categoryLocked: true },
    });
    expect(updateEntries).toHaveBeenCalledWith({
      where: { id: "entry-1" },
      data: { category: "FINE", categoryLocked: true },
    });
  });

  test("set_budget_entry_category reports a missing entry", async () => {
    storedEntry = null;
    updateCount = 0;

    await expect(
      writeTool("set_budget_entry_category")({ id: "ghost", category: "FINE" }),
    ).rejects.toThrow("Entry not found");
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("set_budget_entry_excluded defaults the reason and restores cleanly", async () => {
    const excluded = await writeTool("set_budget_entry_excluded")({ id: "entry-1", excluded: true });

    expect(excluded.structuredContent).toMatchObject({
      before: { excluded: false },
      after: { excluded: true, excludeReason: "dummy entry" },
    });

    storedEntry = { ...baseEntry, excludedAt: new Date(), excludeReason: "dummy entry" };
    const restored = await writeTool("set_budget_entry_excluded")({ id: "entry-1", excluded: false });

    expect(restored.structuredContent).toMatchObject({
      before: { excluded: true, excludeReason: "dummy entry" },
      after: { excluded: false, excludeReason: null },
    });
  });

  test("delete_manual_budget_entry only deletes manual rows and returns the old entry", async () => {
    const result = await writeTool("delete_manual_budget_entry")({ id: "entry-1" });

    expect(deleteEntries).toHaveBeenCalledWith({ where: { id: "entry-1", source: "MANUAL" } });
    expect(result.structuredContent).toMatchObject({
      before: { id: "entry-1", memo: "Stickers" },
      after: null,
    });

    deleteCount = 0;
    await expect(writeTool("delete_manual_budget_entry")({ id: "hcb-row" })).rejects.toThrow(
      /Only manual entries/,
    );
  });

  test("set_budget_order_excluded refuses a missing order and records an exclusion", async () => {
    const result = await writeTool("set_budget_order_excluded")({
      shopOrderId: "order-1",
      excluded: true,
      reason: "test order",
    });

    expect(result.structuredContent).toMatchObject({
      before: { excluded: false },
      after: { excluded: true, reason: "test order" },
    });
    expect(upsertExclusion).toHaveBeenCalledTimes(1);

    storedOrder = null;
    await expect(
      writeTool("set_budget_order_excluded")({ shopOrderId: "ghost", excluded: true }),
    ).rejects.toThrow("Order not found");
  });
});

describe("sync_budget", () => {
  test("degrades gracefully when nothing is configured", async () => {
    const result = await writeTool("sync_budget")({});

    expect(result.structuredContent).toMatchObject({
      ok: false,
      hcb: { ok: false },
      airtable: { ok: false },
    });
    expect(String(result.structuredContent.message)).toContain("HCB_ORG_SLUG");
    expect(syncHcb).toHaveBeenCalledTimes(1);
    expect(syncAirtableHours).toHaveBeenCalledTimes(1);
  });

  test("is ok when one source works", async () => {
    syncHcb.mockImplementationOnce(async () => ({ ok: true, created: 2, updated: 1, total: 3 }) as never);

    const result = await writeTool("sync_budget")({});

    expect(result.structuredContent).toMatchObject({ ok: true });
    expect(String(result.structuredContent.message)).toContain("HCB: 2 new, 1 refreshed");
  });
});

describe("list_budget_entries", () => {
  const list = () => capture(registerBudgetReadTools, "SUPERADMIN").handlers.get("list_budget_entries")!;

  test("builds the filter and pages with a cursor", async () => {
    const result = await list()({
      category: "FINE",
      source: "HCB",
      from: "2026-11-01",
      to: "2026-11-30",
      excluded: false,
      limit: 1,
      cursor: "entry-0",
    });

    const call = findEntries.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(call).toMatchObject({
      where: {
        category: "FINE",
        source: "HCB",
        excludedAt: null,
        occurredOn: { gte: new Date("2026-11-01T00:00:00Z"), lte: new Date("2026-11-30T00:00:00Z") },
      },
      take: 2,
      cursor: { id: "entry-0" },
      skip: 1,
    });
    expect(result.structuredContent).toMatchObject({ nextCursor: "entry-1" });
    expect(result.structuredContent.items).toHaveLength(1);
  });

  test("the schema rejects bad dates, categories and limits", () => {
    const schema = capture(registerBudgetReadTools, "SUPERADMIN").definitions.get(
      "list_budget_entries",
    )?.inputSchema;

    expect(schema?.safeParse({}).success).toBe(true);
    expect(schema?.safeParse({ from: "11/01/2026" }).success).toBe(false);
    expect(schema?.safeParse({ category: "BRIBES" }).success).toBe(false);
    expect(schema?.safeParse({ limit: 500 }).success).toBe(false);
  });
});
