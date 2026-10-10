import { mock } from "bun:test";
import assert from "node:assert/strict";
import type { Role } from "../../generated/prisma/enums";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

type AuditRow = {
  entityType: string;
  entityId: string;
  action: string;
  actor: string;
  actorType: string;
  beforeValue?: unknown;
  afterValue?: unknown;
  description?: string;
  txScoped: boolean;
  via: "strict" | "safe";
};

type LedgerRow = {
  userId: string;
  amount: number;
  type: string;
  submissionId: string | null;
  shopOrderId: string | null;
  description: string | null;
};

type Item = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  maxPerUser: number;
  isActive: boolean;
  category: string | null;
};

type Order = {
  id: string;
  userId: string;
  itemId: string;
  quantity: number;
  creditsSpent: number;
  status: "PENDING" | "FULFILLED" | "CANCELLED";
  cancelledAt: Date | null;
  cancelledById: string | null;
};

type Submission = {
  id: string;
  userId: string;
  title: string;
  status: string;
  creditsAwarded: number | null;
  hackatimeSourceUid: string | null;
  hackatimeSourceProjects: string[];
  hackatimeSourceStartDate: string | null;
};

type Store = {
  balances: Record<string, number>;
  ledger: LedgerRow[];
  audits: AuditRow[];
  items: Record<string, Item>;
  orders: Record<string, Order>;
  submissions: Record<string, Submission>;
  cancelledPassports: number;
};

const MAKER = "maker-1";
const OPENING = 100;
const ITEM = "item-sticker";
const ORDER = "order-0000000000000001";
const SUBMISSION = "submission-000000000001";

function freshStore(): Store {
  return {
    balances: { [MAKER]: OPENING },
    ledger: [],
    audits: [],
    items: {
      [ITEM]: {
        id: ITEM,
        name: "Sticker pack",
        price: 25,
        stock: 5,
        maxPerUser: -1,
        isActive: true,
        category: "merch",
      },
    },
    orders: {},
    submissions: {},
    cancelledPassports: 0,
  };
}

const store: Store = freshStore();
let failUserUpdate = false;
let failStockDecrement = false;
let failAuditWrite = false;
let orderCounter = 0;

const storeFor = new WeakMap<object, Store>();

function snapshot(): Store {
  return structuredClone(store);
}

function restore(saved: Store): void {
  for (const key of Object.keys(store) as (keyof Store)[]) {
    if (key === "items" || key === "orders" || key === "submissions") continue;
    (store[key] as unknown) = saved[key];
  }
  for (const table of ["items", "orders", "submissions"] as const) {
    for (const key of Object.keys(store[table])) {
      if (!(key in saved[table])) delete store[table][key];
    }
    Object.assign(store[table], saved[table]);
  }
}

function rows<T>(table: Record<string, T>): T[] {
  return Object.values(table);
}

function findOne<T>(table: Record<string, T>, where: Row): T | null {
  const id = (where as { id?: unknown }).id;
  return typeof id === "string" ? table[id] ?? null : null;
}

function matchesOrder(order: Order, where: Row): boolean {
  for (const [key, value] of Object.entries(where)) {
    if (key === "id") {
      if (order.id !== value) return false;
      continue;
    }
    if (key === "status" && value && typeof value === "object") {
      const filter = value as { not?: string; in?: string[] };
      if (filter.not && order.status === filter.not) return false;
      if (filter.in && !filter.in.includes(order.status)) return false;
      continue;
    }
    if (key === "cancelledAt") {
      if ((order.cancelledAt ?? null) !== (value as Date | null)) return false;
      continue;
    }
    if ((order as unknown as Row)[key] !== value) return false;
  }
  return true;
}

function makeClient() {
  const client = {
    $executeRaw: async () => 0,
    $queryRaw: async () => [{ id: MAKER }],

    auditLog: {
      create: async ({ data }: Row) => ({ id: `audit-${store.audits.length + 1}`, ...(data as Row) }),
    },

    user: {
      findUnique: async ({ where, select }: Row) => {
        const user = findOne({ [MAKER]: { id: MAKER, name: "Robin Maker", email: "robin@example.test" } }, where);
        if (!user) return null;
        const full: Row = { ...user, creditsBalance: store.balances[MAKER] ?? 0 };
        if (!select) return full;
        const wanted = Object.keys(select as Row);
        const out: Row = { id: full.id };
        for (const key of wanted) if (key in full) out[key] = full[key];
        return out;
      },
      findUniqueOrThrow: async ({ where }: Row) => {
        const user = findOne({ [MAKER]: { id: MAKER } }, where);
        if (!user) throw new Error("no such user");
        return { id: MAKER, creditsBalance: store.balances[MAKER] ?? 0 };
      },
      update: async ({ data }: Row) => {
        if (failUserUpdate) throw new Error("balance write failed");
        const move = data.creditsBalance as { increment?: number; decrement?: number };
        store.balances[MAKER] =
          (store.balances[MAKER] ?? 0) + (move?.increment ?? -(move?.decrement ?? 0));
        return { id: MAKER, creditsBalance: store.balances[MAKER] };
      },
      updateMany: async ({ where, data }: Row) => {
        if (failUserUpdate) throw new Error("balance write failed");
        const guard = (where as { creditsBalance?: { gte?: number } }).creditsBalance;
        const balance = store.balances[MAKER] ?? 0;
        if (guard?.gte !== undefined && balance < guard.gte) return { count: 0 };
        const move = data.creditsBalance as { increment?: number; decrement?: number };
        store.balances[MAKER] = balance + (move?.increment ?? -(move?.decrement ?? 0));
        return { count: 1 };
      },
    },

    creditTransaction: {
      create: async ({ data }: Row) => {
        store.ledger.push(data as LedgerRow);
        return data;
      },
    },

    shopItem: {
      findUnique: async ({ where }: Row) => findOne(store.items, where),
      update: async ({ where, data }: Row) => {
        const item = findOne(store.items, where);
        if (!item) throw new Error("no such item");
        const move = (data as Row).stock as { increment?: number };
        if (move?.increment !== undefined) item.stock = (item.stock ?? 0) + move.increment;
        return item;
      },
      updateMany: async ({ where, data }: Row) => {
        const item = findOne(store.items, where);
        if (!item) return { count: 0 };
        const guard = (where as { stock?: { gte?: number } }).stock;
        const decrement = (data as Row).stock as { decrement: number };
        if (failStockDecrement) return { count: 0 };
        if (guard?.gte !== undefined && (item.stock ?? 0) < guard.gte) return { count: 0 };
        item.stock = (item.stock ?? 0) - decrement.decrement;
        return { count: 1 };
      },
    },

    shopOrder: {
      create: async ({ data }: Row) => {
        const order: Order = {
          cancelledAt: null,
          cancelledById: null,
          status: "PENDING",
          quantity: 1,
          creditsSpent: 0,
          userId: MAKER,
          itemId: ITEM,
          ...(data as Partial<Order>),
          id: `${ORDER}-${++orderCounter}`,
        };
        store.orders[order.id] = order;
        return order;
      },
      findUnique: async ({ where, include, select }: Row) => {
        const order = findOne(store.orders, where);
        if (!order) return null;
        const full: Row = { ...order };
        if (include && typeof include === "object" && include.item) {
          full.item = store.items[order.itemId] ?? null;
        }
        if (!select) return full;
        const wanted = Object.keys(select as Row);
        const picked: Row = { id: full.id };
        for (const key of wanted) if (key in full) picked[key] = full[key];
        return picked;
      },
      updateMany: async ({ where, data }: Row) => {
        const hits = rows(store.orders).filter((order) => matchesOrder(order, where));
        for (const order of hits) Object.assign(order, data);
        return { count: hits.length };
      },
      aggregate: async ({ where }: Row) => {
        const hits = rows(store.orders).filter((order) => matchesOrder(order, where));
        return {
          _sum: { quantity: hits.reduce((sum, order) => sum + order.quantity, 0) },
        };
      },
    },

    passportOrder: {
      updateMany: async () => {
        store.cancelledPassports += 1;
        return { count: 1 };
      },
    },

    submission: {
      findUnique: async ({ where }: Row) => findOne(store.submissions, where),
    },
  };

  return client;
}

const prisma = {
  ...makeClient(),
  $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    const saved = snapshot();
    const tx = makeClient();
    storeFor.set(tx, store);
    try {
      return await fn(tx);
    } catch (error) {
      restore(saved);
      throw error;
    }
  },
};

function write(params: Row, tx: unknown, via: "strict" | "safe"): void {
  const target = (tx && typeof tx === "object" ? storeFor.get(tx) : undefined) ?? store;
  if (failAuditWrite) throw new Error("audit insert failed");
  target.audits.push({
    entityType: String(params.entityType),
    entityId: String(params.entityId),
    action: String(params.action),
    actor: String(params.actor),
    actorType: String(params.actorType),
    beforeValue: params.beforeValue,
    afterValue: params.afterValue,
    description: params.description === undefined ? undefined : String(params.description),
    txScoped: Boolean(tx),
    via,
  });
}

mock.module("../../lib/prisma", () => ({ prisma }));
mock.module("../../lib/audit", () => ({
  auditLog: async (params: Row, tx?: unknown) => write(params, tx, "strict"),
  auditLogSafe: async (params: Row, tx?: unknown) => write(params, tx, "safe"),
}));
mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: <T,>(fn: T) => fn,
  unstable_noStore: () => {},
}));
mock.module("next/navigation", () => ({
  redirect: () => {
    throw new Error("unexpected redirect");
  },
}));

let role: Role = "SUPERADMIN";
const RANK: Role[] = ["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"];
mock.module("../../lib/org", () => ({
  getCurrentUserWithRole: async () => ({ id: "admin-1", role }),
  hasRole: (actual: Role, required: Role) => RANK.indexOf(actual) >= RANK.indexOf(required),
  hasPIIAccess: (actual: Role) => RANK.indexOf(actual) >= RANK.indexOf("SUPERADMIN"),
  isOrgMember: async () => true,
  isSuperadminEmail: () => false,
  generateApiKeyWithHash: async () => ({ token: "t", hash: "h" }),
}));
mock.module("../../lib/logger", () => ({
  default: { error: () => {}, info: () => {}, warn: () => {} },
  createLogger: () => ({ error: () => {}, info: () => {}, warn: () => {} }),
}));
mock.module("../../lib/bypass", () => ({ isBypassUser: () => false }));
mock.module("../../lib/rate-limit", () => ({
  rateLimitIdentifier: async () => ({ allowed: true, remaining: 9, resetTime: 0, totalRequests: 1 }),
  rateLimit: async () => ({ allowed: true }),
  getRateLimitHeaders: () => ({}),
  createRateLimitResponse: () => new Response("slow down", { status: 429 }),
  RATE_LIMITS: {},
}));
mock.module("../../lib/constants", () => ({
  MAX_CREDIT_ADJUSTMENT: 5000,
  MAX_PENDING_SUBMISSIONS_PER_USER: 5,
  MAX_REVIEWABLE_HOURS: 2000,
}));
mock.module("../../lib/recipient-token", () => ({
  newRecipientToken: async () => ({ enc: "e", hash: "h", raw: "r" }),
  storeRecipientToken: async () => {},
}));
mock.module("../../lib/services/email.service", () => ({
  deliverOrderEmail: async () => ({ ok: true }),
  processEmailQueue: async () => {},
}));
mock.module("../../lib/airtable", () => ({ isAirtableConfigured: () => false }));
mock.module("../../lib/airtable-sync", () => ({ syncAllToAirtable: async () => ({ ok: true }) }));
mock.module("../../lib/sentry", () => ({ captureAPIError: () => {} }));

const { buyItem, buyItemInTx, refundOrder } = await import("../../lib/services/shop.service");
const { refundOrders } = await import("../../lib/services/fulfillment.service");
const { addCredits, spendCredits } = await import("../../lib/services/credits.service");
const { reverseSubmissionCredits } = await import("../../lib/submission-accounting");
const { refundShopOrdersAction, fulfillShopOrdersAction } = await import(
  "../../app/actions/fulfillment"
);
const { adjustCreditsAction } = await import("../../app/actions/admin");

function reset() {
  const fresh = freshStore();
  for (const key of Object.keys(store) as (keyof Store)[]) {
    if (key === "items" || key === "orders" || key === "submissions") continue;
    (store[key] as unknown) = fresh[key];
  }
  for (const table of ["items", "orders", "submissions"] as const) {
    for (const key of Object.keys(store[table])) delete store[table][key];
    Object.assign(store[table], fresh[table]);
  }
  failUserUpdate = false;
  failStockDecrement = false;
  failAuditWrite = false;
  orderCounter = 0;
  role = "SUPERADMIN";
}

function creditActions(): AuditRow[] {
  return store.audits.filter((row) => row.action.startsWith("CREDITS_"));
}

function only(action: string): AuditRow {
  const hits = creditActions().filter((row) => row.action === action);
  assert.equal(hits.length, 1, `expected exactly one ${action} row, got ${hits.length}`);
  return hits[0]!;
}

function amount(row: AuditRow): number {
  const value = (row.afterValue as Row | undefined)?.amount;
  assert.equal(typeof value, "number", `${row.action} carried no numeric amount`);
  return value as number;
}

async function withTx<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
  const saved = snapshot();
  const tx = makeClient();
  storeFor.set(tx, store);
  try {
    return await fn(tx);
  } catch (error) {
    restore(saved);
    throw error;
  }
}

function pendingOrder(overrides: Partial<Order> = {}): Order {
  const order: Order = {
    id: ORDER,
    userId: MAKER,
    itemId: ITEM,
    quantity: 2,
    creditsSpent: 50,
    status: "PENDING",
    cancelledAt: null,
    cancelledById: null,
    ...overrides,
  };
  store.orders[order.id] = order;
  return order;
}

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const v of Array.isArray(value) ? value : [value]) data.append(key, v);
  }
  return data;
}

const failures: string[] = [];
async function check(name: string, run: () => Promise<void>) {
  reset();
  try {
    await run();
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

await check("a purchase writes one CREDITS_SPENT row with the item and a negative amount", async () => {
  const result = await buyItem(MAKER, ITEM, 2);
  const row = only("CREDITS_SPENT");

  assert.equal(amount(row), -50);
  assert.equal(row.entityType, "ShopOrder");
  assert.equal(row.entityId, result.orderId);
  assert.equal(row.actor, MAKER);
  assert.equal(row.actorType, "RECIPIENT");
  assert.deepEqual(row.afterValue, {
    amount: -50,
    balanceBefore: 100,
    balanceAfter: 50,
    userId: MAKER,
    itemId: ITEM,
    itemName: "Sticker pack",
    quantity: 2,
  });
  assert.equal(store.balances[MAKER], 50);
  assert.equal(store.ledger.length, 1);
  assert.equal(store.ledger[0]!.amount, -50);
});

await check("the purchase audit row is written inside the buy transaction", async () => {
  await buyItem(MAKER, ITEM, 1);
  const row = only("CREDITS_SPENT");
  assert.equal(row.txScoped, true, "the row was written outside the transaction");
  assert.equal(row.via, "strict", "the row went through auditLogSafe");
});

await check("a caller supplying its own transaction still gets the row on it", async () => {
  const result = await withTx((tx) => buyItemInTx(tx as never, MAKER, ITEM, 1));
  const row = only("CREDITS_SPENT");
  assert.equal(row.txScoped, true);
  assert.equal(row.entityId, result.orderId);
  assert.equal(row.via, "strict");
});

await check("a balance write that throws leaves no audit row behind", async () => {
  failUserUpdate = true;
  await assert.rejects(buyItem(MAKER, ITEM, 1));
  assert.deepEqual(store.audits, []);
  assert.equal(store.balances[MAKER], 100);
  assert.deepEqual(store.ledger, []);
});

await check("an item that sells out mid-purchase leaves no audit row behind", async () => {
  failStockDecrement = true;
  await assert.rejects(buyItem(MAKER, ITEM, 1));
  assert.deepEqual(store.audits, [], "a rolled back purchase was logged as money spent");
  assert.equal(store.balances[MAKER], 100);
  assert.deepEqual(store.ledger, []);
});

await check("a refused purchase for want of credits logs nothing", async () => {
  await assert.rejects(buyItem(MAKER, ITEM, 99));
  assert.deepEqual(store.audits, []);
  assert.deepEqual(store.ledger, []);
});

await check("a free item moves no credits and logs no credit row", async () => {
  store.items[ITEM]!.price = 0;
  const result = await buyItem(MAKER, ITEM, 1);
  assert.deepEqual(store.ledger, []);
  assert.deepEqual(creditActions(), []);
  assert.equal(store.orders[result.orderId]!.status, "PENDING");
});

await check("a refund writes one CREDITS_REFUNDED row with a positive amount", async () => {
  pendingOrder();
  const result = await refundOrder(ORDER, { id: "admin-1", actorType: "ADMIN" });

  assert.equal(result.creditsRefunded, 50);
  const row = only("CREDITS_REFUNDED");
  assert.equal(amount(row), 50);
  assert.equal(row.entityType, "ShopOrder");
  assert.equal(row.entityId, ORDER);
  assert.equal(row.actor, "admin-1");
  assert.equal(row.actorType, "ADMIN");
  assert.equal(row.txScoped, true);
  assert.deepEqual(row.beforeValue, { status: "PENDING", creditsSpent: 50 });
  assert.deepEqual(row.afterValue, {
    status: "CANCELLED",
    amount: 50,
    balanceBefore: 100,
    balanceAfter: 150,
    userId: MAKER,
    itemId: ITEM,
    quantity: 2,
  });
  assert.equal(store.balances[MAKER], 150);
  assert.equal(store.items[ITEM]!.stock, 7);
});

await check("a refund whose balance write throws leaves no audit row", async () => {
  pendingOrder();
  failUserUpdate = true;
  await assert.rejects(refundOrder(ORDER, { id: "admin-1", actorType: "ADMIN" }));
  assert.deepEqual(store.audits, []);
  assert.equal(store.balances[MAKER], 100);
  assert.equal(store.orders[ORDER]!.status, "PENDING");
  assert.deepEqual(store.ledger, []);
});

await check("refunding the same order twice logs one row, not two", async () => {
  pendingOrder();
  await refundOrder(ORDER, { id: "admin-1", actorType: "ADMIN" });
  await assert.rejects(refundOrder(ORDER, { id: "admin-1", actorType: "ADMIN" }));
  assert.equal(creditActions().filter((r) => r.action === "CREDITS_REFUNDED").length, 1);
  assert.equal(store.balances[MAKER], 150);
});

await check("a zero credit refund cancels the order without a credit row", async () => {
  pendingOrder({ creditsSpent: 0 });
  const result = await refundOrder(ORDER, { id: "admin-1", actorType: "ADMIN" });
  assert.equal(result.creditsRefunded, 0);
  assert.deepEqual(creditActions(), []);
  assert.equal(store.orders[ORDER]!.status, "CANCELLED");
});

await check("bulk refund names the actor on every row and totals each order", async () => {
  pendingOrder();
  const second = pendingOrder({ id: "order-0000000000000002", creditsSpent: 25, quantity: 1 });
  const result = await refundOrders([ORDER, second.id, "order-0000000000000003"], {
    actorId: "admin-1",
  });

  assert.deepEqual(result.refunded, [ORDER, second.id]);
  assert.equal(result.failed.length, 1);
  assert.deepEqual(result.creditsRefunded, { [ORDER]: 50, [second.id]: 25 });

  const rows = creditActions().filter((row) => row.action === "CREDITS_REFUNDED");
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.actor, "admin-1");
    assert.equal(row.actorType, "ADMIN");
    assert.equal(row.txScoped, true);
    assert.equal((row.afterValue as Row).userId, MAKER);
  }
  assert.deepEqual(rows.map((row) => amount(row)), [50, 25]);
});

await check("the refund action records the refunded figure on the order row", async () => {
  pendingOrder();
  const state = await refundShopOrdersAction(undefined, form({ orderId: [ORDER] }));
  assert.ok(state?.ok, JSON.stringify(state));

  const cancelled = store.audits.find((row) => row.action === "SHOP_ORDER_CANCELLED");
  assert.ok(cancelled, "the cancelled order was not logged");
  assert.deepEqual(cancelled.afterValue, { status: "CANCELLED", creditsRefunded: 50 });
  assert.match(cancelled.description ?? "", /refunded 50 credits/);

  const refunded = creditActions().filter((row) => row.action === "CREDITS_REFUNDED");
  assert.equal(refunded.length, 1, "the refund was logged twice for one movement");
});

await check("the refund action is refused for an admin and logs nothing", async () => {
  role = "ADMIN";
  pendingOrder();
  const state = await refundShopOrdersAction(undefined, form({ orderId: [ORDER] }));
  assert.ok(state?.error);
  assert.deepEqual(store.audits, []);
  assert.deepEqual(store.ledger, []);
});

await check("fulfilling an order moves no credits and logs no credit row", async () => {
  pendingOrder();
  const state = await fulfillShopOrdersAction(undefined, form({ orderId: [ORDER] }));
  assert.ok(state?.ok, JSON.stringify(state));
  assert.deepEqual(creditActions(), []);
  assert.equal(store.balances[MAKER], 100);
});

await check("an award writes one positive CREDITS_AWARDED row naming the submission", async () => {
  const balance = await addCredits({
    userId: MAKER,
    amount: 40,
    type: "EARNED",
    submissionId: SUBMISSION,
    description: "Credits for accepted submission: Lamp",
  });

  assert.equal(balance, 140);
  const row = only("CREDITS_AWARDED");
  assert.equal(amount(row), 40);
  assert.equal(row.entityType, "Submission");
  assert.equal(row.entityId, SUBMISSION);
  assert.equal(row.actorType, "SYSTEM");
  assert.equal(row.txScoped, true);
  assert.deepEqual(row.afterValue, {
    amount: 40,
    balanceBefore: 100,
    balanceAfter: 140,
    userId: MAKER,
    type: "EARNED",
  });
});

await check("an award with no submission is filed against the maker", async () => {
  await withTx((tx) =>
    addCredits({ userId: MAKER, amount: 5, type: "REFUNDED" }, tx as never),
  );
  const row = only("CREDITS_AWARDED");
  assert.equal(row.entityType, "User");
  assert.equal(row.entityId, MAKER);
  assert.equal(amount(row), 5);
});

await check("an audit write that fails takes the balance change with it", async () => {
  failAuditWrite = true;
  await assert.rejects(
    withTx((tx) =>
      addCredits({ userId: MAKER, amount: 40, type: "EARNED", submissionId: SUBMISSION }, tx as never),
    ),
  );
  assert.deepEqual(store.audits, [], "a failed audit write left a row");
  assert.equal(store.balances[MAKER], 100, "the balance survived a failed audit write");
  assert.deepEqual(store.ledger, [], "the ledger row survived a failed audit write");
});

await check("a purchase whose audit write fails rolls the whole purchase back", async () => {
  failAuditWrite = true;
  await assert.rejects(buyItem(MAKER, ITEM, 1));
  assert.deepEqual(store.audits, []);
  assert.equal(store.balances[MAKER], 100);
  assert.deepEqual(store.ledger, []);
  assert.deepEqual(Object.keys(store.orders), [], "an order survived the rollback");
  assert.equal(store.items[ITEM]!.stock, 5, "stock moved for a rolled back purchase");
});

await check("a refund whose audit write fails takes the refund with it", async () => {
  pendingOrder();
  failAuditWrite = true;
  await assert.rejects(refundOrder(ORDER, { id: "admin-1", actorType: "ADMIN" }));
  assert.deepEqual(store.audits, []);
  assert.equal(store.balances[MAKER], 100);
  assert.equal(store.orders[ORDER]!.status, "PENDING", "the order stayed cancelled");
  assert.deepEqual(store.ledger, []);
});

await check("two awards log two rows rather than collapsing into one", async () => {
  await withTx((tx) => addCredits({ userId: MAKER, amount: 10, type: "EARNED" }, tx as never));
  await withTx((tx) => addCredits({ userId: MAKER, amount: 15, type: "EARNED" }, tx as never));
  const rows = creditActions().filter((row) => row.action === "CREDITS_AWARDED");
  assert.deepEqual(rows.map(amount), [10, 15]);
  assert.deepEqual(rows.map((row) => (row.afterValue as Row).balanceAfter), [110, 125]);
});

await check("the admin adjustment path logs exactly one row carrying the amount", async () => {
  const state = await adjustCreditsAction(
    undefined,
    form({ userId: MAKER, amount: "30", description: "Good catch on the review" }),
  );
  assert.ok(state?.ok, JSON.stringify(state));

  const adjusted = store.audits.filter((row) => row.action === "CREDITS_ADJUSTED");
  assert.equal(adjusted.length, 1, "the adjustment was logged more than once");
  assert.deepEqual(adjusted[0]!.afterValue, { amount: 30, reason: "Good catch on the review" });
  assert.equal(adjusted[0]!.actor, "admin-1");
  assert.equal(adjusted[0]!.actorType, "ADMIN");
  assert.equal(adjusted[0]!.txScoped, true);
  assert.equal(store.balances[MAKER], 130);
  assert.deepEqual(store.ledger.map((row) => row.amount), [30]);
});

await check("an adjustment that would go below zero logs nothing", async () => {
  const state = await adjustCreditsAction(
    undefined,
    form({ userId: MAKER, amount: "-500", description: "Clawback" }),
  );
  assert.ok(state?.error);
  assert.deepEqual(store.audits, []);
  assert.equal(store.balances[MAKER], 100);
});

await check("a reversal writes a negative CREDITS_REVERSED row on the submission", async () => {
  const submission: Submission = {
    id: SUBMISSION,
    userId: MAKER,
    title: "Lamp",
    status: "ACCEPTED",
    creditsAwarded: 40,
    hackatimeSourceUid: "ht-maker",
    hackatimeSourceProjects: ["source-1"],
    hackatimeSourceStartDate: "2026-09-01",
  };

  await withTx((tx) => reverseSubmissionCredits(tx as never, submission as never));

  const row = only("CREDITS_REVERSED");
  assert.equal(amount(row), -40);
  assert.equal(row.entityType, "Submission");
  assert.equal(row.entityId, SUBMISSION);
  assert.equal(row.actor, "ari");
  assert.equal(row.actorType, "SYSTEM");
  assert.equal(row.txScoped, true);
  assert.deepEqual(row.beforeValue, { creditsAwarded: 40 });
  assert.deepEqual(row.afterValue, {
    amount: -40,
    balanceBefore: 100,
    balanceAfter: 60,
    userId: MAKER,
    submissionId: SUBMISSION,
  });
  assert.match(row.description ?? "", /Reversed 40 credits/);
  assert.equal(store.balances[MAKER], 60);
  assert.deepEqual(store.ledger.map((row) => row.amount), [-40]);
});

await check("a reversal with an explicit actor attributes the row to it", async () => {
  const submission: Submission = {
    id: SUBMISSION,
    userId: MAKER,
    title: "Lamp",
    status: "ACCEPTED",
    creditsAwarded: 10,
    hackatimeSourceUid: "ht-maker",
    hackatimeSourceProjects: ["source-1"],
    hackatimeSourceStartDate: "2026-09-01",
  };
  await withTx((tx) =>
    reverseSubmissionCredits(tx as never, submission as never, {
      id: "admin-9",
      actorType: "ADMIN",
    }),
  );
  const row = only("CREDITS_REVERSED");
  assert.equal(row.actor, "admin-9");
  assert.equal(row.actorType, "ADMIN");
});

await check("reversing an award that was never paid logs nothing", async () => {
  await withTx((tx) =>
    reverseSubmissionCredits(tx as never, {
      id: SUBMISSION,
      userId: MAKER,
      title: "Lamp",
      status: "SUBMITTED",
      creditsAwarded: null,
    } as never),
  );
  await withTx((tx) =>
    reverseSubmissionCredits(tx as never, {
      id: SUBMISSION,
      userId: MAKER,
      title: "Lamp",
      status: "ACCEPTED",
      creditsAwarded: 0,
    } as never),
  );
  assert.deepEqual(store.audits, []);
  assert.deepEqual(store.ledger, []);
  assert.equal(store.balances[MAKER], 100);
});

await check("a reversal whose balance write throws leaves no audit row", async () => {
  failUserUpdate = true;
  await assert.rejects(
    withTx((tx) =>
      reverseSubmissionCredits(
        tx as never,
        {
          id: SUBMISSION,
          userId: MAKER,
          title: "Lamp",
          status: "ACCEPTED",
          creditsAwarded: 40,
        } as never,
      ),
    ),
  );
  assert.deepEqual(store.audits, []);
  assert.deepEqual(store.ledger, []);
  assert.equal(store.balances[MAKER], 100);
});

await check("spending below the balance refuses and logs nothing", async () => {
  await assert.rejects(
    withTx((tx) => spendCredits({ userId: MAKER, amount: 500 }, tx as never)),
  );
  assert.deepEqual(store.audits, []);
  assert.equal(store.balances[MAKER], 100);
});

await check("the ledger reconciles to the balance and every row to the ledger", async () => {
  await buyItem(MAKER, ITEM, 2);
  await withTx((tx) => addCredits({ userId: MAKER, amount: 20, type: "EARNED" }, tx as never));
  const adjusted = await adjustCreditsAction(
    undefined,
    form({ userId: MAKER, amount: "-5", description: "Rounding correction" }),
  );
  assert.ok(adjusted?.ok, JSON.stringify(adjusted));
  pendingOrder();
  await refundOrder(ORDER, { id: "admin-1", actorType: "ADMIN" });

  const ledgerTotal = store.ledger.reduce((sum, row) => sum + row.amount, 0);
  assert.equal(ledgerTotal, 15);
  assert.equal(
    OPENING + ledgerTotal,
    store.balances[MAKER],
    "the ledger does not explain the balance",
  );

  const trail = store.audits
    .filter((row) => row.action.startsWith("CREDITS_"))
    .map((row) => [row.action, amount(row)] as [string, number]);

  assert.deepEqual(trail, [
    ["CREDITS_SPENT", -50],
    ["CREDITS_AWARDED", 20],
    ["CREDITS_ADJUSTED", -5],
    ["CREDITS_REFUNDED", 50],
  ]);

  const trailTotal = trail.reduce((sum, [, value]) => sum + value, 0);
  assert.equal(
    trailTotal,
    ledgerTotal,
    "a ledger row has no audit row, or an audit row has no ledger row",
  );
});

await check("no credit row carries a maker name, email or address", async () => {
  await buyItem(MAKER, ITEM, 2);
  pendingOrder();
  await refundOrder(ORDER, { id: "admin-1", actorType: "ADMIN" });
  await withTx((tx) => addCredits({ userId: MAKER, amount: 20, type: "EARNED" }, tx as never));

  const serialised = JSON.stringify(store.audits);
  assert.ok(!serialised.includes("robin@example.test"), "an email reached an audit row");
  assert.ok(!serialised.includes("Robin Maker"), "a maker name reached an audit row");
});

if (failures.length) throw new Error(failures.join("\n"));
console.log("Credit audit checks passed");