import { beforeEach, describe, expect, it, mock } from "bun:test";

type Row = Record<string, unknown>;

const targetRow = mock<() => Promise<Row | null>>(async () => null);
const calls: string[] = [];
const record = (name: string, result: unknown = {}) =>
  mock(async (args?: unknown) => {
    calls.push(`${name}:${JSON.stringify(args ?? null)}`);
    return result;
  });

const transaction = {
  user: { findUnique: targetRow, update: record("user.update") },
  shopOrder: {
    findMany: record("shopOrder.findMany", [
      { id: "s1", itemId: "i1", quantity: 2 },
    ]),
    updateMany: record("shopOrder.updateMany", { count: 1 }),
  },
  shopGift: {
    findUnique: mock(async (): Promise<Row | null> => null),
    findMany: record("shopGift.findMany", []),
    updateMany: record("shopGift.updateMany", { count: 1 }),
  },
  shopItem: { updateMany: record("shopItem.updateMany") },
  passportOrder: { updateMany: record("passportOrder.updateMany", { count: 1 }) },
  project: { updateMany: record("project.updateMany", { count: 3 }) },
  mcpToken: { updateMany: record("mcpToken.updateMany") },
  mcpOAuthRefreshToken: { updateMany: record("mcpOAuthRefreshToken.updateMany") },
  session: { deleteMany: record("session.deleteMany") },
  submission: { findMany: record("submission.findMany", []) },
};

mock.module("@/lib/prisma", () => ({
  prisma: {
    $transaction: (callback: (value: typeof transaction) => unknown) => callback(transaction)
  }
}));
mock.module("@/lib/audit", () => ({ auditLog: record("audit") }));
mock.module("@/lib/submission-accounting", () => ({
  lockSubmissionUser: record("lock"),
}));
const adjust = record("adjustCredits", 0);
const refund = mock(async (input: Row) => input.amount);
mock.module("@/lib/services/credits.service", () => ({
  adjustCredits: adjust,
  addCredits: refund,
}));

const { banUser, BanError } = await import("./ban.service");
const { adminServiceActor } = await import("./serviceActor");

const baseTarget = {
  id: "u2",
  email: "maker@example.com",
  role: "PARTICIPANT",
  bannedAt: null,
  creditsBalance: 40,
};

beforeEach(() => {
  calls.length = 0;
  targetRow.mockImplementation(async () => ({ ...baseTarget }));
});

describe("banUser", () => {
  it("refuses to ban yourself", async () => {
    await expect(
      banUser({ actor: adminServiceActor("u2"), targetId: "u2", reason: "fraud" }),
    ).rejects.toBeInstanceOf(BanError);
  });

  it("requires a reason", async () => {
    await expect(
      banUser({ actor: adminServiceActor("u1"), targetId: "u2", reason: "  " }),
    ).rejects.toBeInstanceOf(BanError);
  });

  it("refuses superadmins and already banned users", async () => {
    targetRow.mockImplementation(async () => ({ ...baseTarget, role: "SUPERADMIN" }));
    await expect(
      banUser({ actor: adminServiceActor("u1"), targetId: "u2", reason: "fraud" }),
    ).rejects.toBeInstanceOf(BanError);

    targetRow.mockImplementation(async () => ({ ...baseTarget, bannedAt: new Date() }));
    await expect(
      banUser({ actor: adminServiceActor("u1"), targetId: "u2", reason: "fraud" }),
    ).rejects.toBeInstanceOf(BanError);
  });

  it("revokes everything and reports counts", async () => {
    const summary = await banUser({
      actor: adminServiceActor("u1"),
      targetId: "u2",
      reason: "fraud",
    });
    expect(summary).toMatchObject({
      creditsRevoked: 40,
      shopOrdersCancelled: 1,
      passportOrdersCancelled: 1,
      projectsFlagged: 3,
    });
    expect(adjust).toHaveBeenCalledTimes(1);
    expect(calls.some((call) => call.startsWith("shopItem.updateMany"))).toBe(true);
    expect(calls.some((call) => call.startsWith("mcpToken.updateMany"))).toBe(true);
    expect(calls.some((call) => call.startsWith("session.deleteMany"))).toBe(true);
    expect(calls.some((call) => call.startsWith("audit"))).toBe(true);
  });

  it("returns stock only to items that count it, since -1 means unlimited", async () => {
    calls.length = 0;
    await banUser({ actor: adminServiceActor("u1"), targetId: "u2", reason: "fraud" });
    const restock = calls.find((call) => call.startsWith("shopItem.updateMany"));
    expect(restock).toContain('"stock":{"gte":0}');
  });


  it("leaves an order alone that was delivered in the meantime", async () => {
    calls.length = 0;
    transaction.shopOrder.updateMany.mockImplementationOnce(async () => ({ count: 0 }));
    const summary = await banUser({
      actor: adminServiceActor("u1"),
      targetId: "u2",
      reason: "fraud",
    });
    expect(summary.shopOrdersCancelled).toBe(0);
    expect(calls.some((call) => call.startsWith("shopItem.updateMany"))).toBe(false);
  });

  it("gives a gift's sender the stamps back when its receiver is banned", async () => {
    transaction.shopGift.findUnique.mockImplementationOnce(async () => ({
      senderId: "u3",
      creditsSpent: 30,
    }));
    await banUser({ actor: adminServiceActor("u1"), targetId: "u2", reason: "fraud" });
    expect(refund.mock.calls.map((call) => call[0])).toMatchObject([
      { userId: "u3", amount: 30, type: "REFUNDED", shopOrderId: "s1" },
    ]);
  });
});
