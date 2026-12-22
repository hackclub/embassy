import { beforeEach, describe, expect, it, mock } from "bun:test";

type User = {
  id: string;
  creditsBalance: number;
  bannedAt: Date | null;
  shopTermsVersion: number | null;
};
type Tip = {
  id: string;
  userId: string | null;
  amount: number;
  createdAt: Date;
};
type Entry = { id?: string; userId: string; amount: number };

const tables = { user: [] as User[], tip: [] as Tip[], entry: [] as Entry[] };

const userById = (id: string) =>
  tables.user.find((row) => row.id === id) ?? null;
const tipsWhere = (where?: { userId?: string }) =>
  tables.tip.filter((row) => !where?.userId || row.userId === where.userId);

const client = {
  $queryRaw: async () => [],
  user: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      userById(where.id),
    findUniqueOrThrow: async ({ where }: { where: { id: string } }) =>
      userById(where.id)!,
    updateMany: async ({
      where,
      data,
    }: {
      where: { id: string; creditsBalance: { gte: number } };
      data: { creditsBalance: { decrement: number } };
    }) => {
      const user = userById(where.id);
      if (!user || user.creditsBalance < where.creditsBalance.gte)
        return { count: 0 };
      user.creditsBalance -= data.creditsBalance.decrement;
      return { count: 1 };
    },
  },
  creditTransaction: {
    create: async ({ data }: { data: Entry }) => {
      tables.entry.push(data);
      return data;
    },
  },
  reviewerTip: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      tables.tip.find((row) => row.id === where.id) ?? null,
    create: async ({ data }: { data: Omit<Tip, "createdAt"> }) => {
      tables.tip.push({ ...data, createdAt: new Date() });
    },
    aggregate: async ({ where }: { where?: { userId?: string } }) => ({
      _sum: {
        amount: tipsWhere(where).reduce((sum, row) => sum + row.amount, 0),
      },
      _count: { _all: tipsWhere(where).length },
    }),
    groupBy: async () =>
      [...new Set(tables.tip.map((row) => row.userId).filter(Boolean))].map(
        (userId) => ({
          userId,
        }),
      ),
    findMany: async () => [...tables.tip].reverse(),
  },
};

// one transaction at a time stands in for the row lock, and a throw rolls back
let queue: Promise<unknown> = Promise.resolve();
const db = {
  ...client,
  $transaction: (run: (tx: typeof client) => Promise<unknown>) => {
    const next = queue.then(async () => {
      const snapshot = structuredClone(tables);
      try {
        return await run(client);
      } catch (error) {
        Object.assign(tables, snapshot);
        throw error;
      }
    });
    queue = next.catch(() => undefined);
    return next;
  },
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/audit", () => ({ auditLog: async () => {} }));

const { tipReviewers, loadTipSummary, loadOwnTipTotal } =
  await import("./reviewerTip.service");

const firstKey = "6f1c2b4e-8a3d-4c5e-9f10-2b3c4d5e6f70";
const secondKey = "0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d";
const tip = (amount: number, tipKey = firstKey, userId = "maker") =>
  tipReviewers({ userId, amount, tipKey });
const balance = (id = "maker") => userById(id)!.creditsBalance;

beforeEach(() => {
  tables.tip = [];
  tables.entry = [];
  tables.user = ["maker", "other"].map((id) => ({
    id,
    creditsBalance: 10,
    bannedAt: null,
    shopTermsVersion: 1,
  }));
});

describe("tipReviewers", () => {
  it("takes the stamps and records the tip", async () => {
    expect(await tip(4)).toBe(4);
    expect(balance()).toBe(6);
    expect(tables.entry).toMatchObject([
      { id: `reviewerTip_${firstKey}`, amount: -4 },
    ]);
  });

  it("allows the exact balance", async () => {
    await tip(10);
    expect(balance()).toBe(0);
  });

  it("refuses more than the balance", async () => {
    await expect(tip(11)).rejects.toMatchObject({
      code: "INSUFFICIENT_CREDITS",
    });
    expect(balance()).toBe(10);
    expect(tables.tip).toHaveLength(0);
  });

  it("refuses zero, negative, fraction and huge amounts", async () => {
    for (const amount of [
      0,
      -3,
      1.5,
      Number.NaN,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      await expect(tip(amount)).rejects.toMatchObject({
        code: "invalid_amount",
      });
    }
    await expect(tip(999999)).rejects.toMatchObject({
      code: "INSUFFICIENT_CREDITS",
    });
    expect(balance()).toBe(10);
  });

  it("refuses a key that is not a uuid", async () => {
    await expect(tip(1, "nope")).rejects.toMatchObject({ code: "invalid_key" });
  });

  it("refuses banned makers and unaccepted terms", async () => {
    userById("maker")!.bannedAt = new Date();
    await expect(tip(1)).rejects.toMatchObject({ code: "banned" });
    userById("maker")!.bannedAt = null;
    userById("maker")!.shopTermsVersion = null;
    await expect(tip(1)).rejects.toMatchObject({ code: "terms" });
    expect(balance()).toBe(10);
  });

  it("takes stamps once for the same key", async () => {
    expect(await Promise.all([tip(4), tip(4)])).toEqual([4, 4]);
    expect(balance()).toBe(6);
    expect(tables.tip).toHaveLength(1);
  });

  it("refuses another maker reusing a key", async () => {
    await tip(4);
    await expect(tip(4, firstKey, "other")).rejects.toMatchObject({
      code: "invalid_key",
    });
    expect(balance("other")).toBe(10);
    expect(await loadOwnTipTotal("other")).toBe(0);
  });

  it("cannot overspend with two different tips at once", async () => {
    const results = await Promise.allSettled([tip(7), tip(7, secondKey)]);
    expect(results.map((result) => result.status)).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(balance()).toBe(3);
    expect(tables.tip).toHaveLength(1);
  });

  it("sums up tips for admins", async () => {
    await tip(2);
    await tip(3, secondKey, "other");
    expect(await loadTipSummary(false)).toMatchObject({
      totalStamps: 5,
      tipCount: 2,
      peopleCount: 2,
    });
    expect(await loadOwnTipTotal("maker")).toBe(2);
  });
});
