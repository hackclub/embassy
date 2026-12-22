import { beforeEach, describe, expect, test } from "bun:test";
import { validate } from "../../../tests/contracts/validate.mjs";
import {
  db,
  keyId,
  resetStore,
  secret,
  signedRequest,
} from "../../../tests/thesisAdminKit";

const { handleThesisRequest } = await import("../dispatch");
const { shopModule } = await import("./shop");
const { ordersModule } = await import("./orders");
const { budgetModule } = await import("./budget");

const modules = [shopModule, ordersModule, budgetModule];
const base = "/api/thesis/v1";
const call = (request: Request) => handleThesisRequest(request, modules);

type Row = Record<string, unknown>;
const calls: { name: string; args: unknown }[] = [];
const state = {
  item: null as Row | null,
  order: null as Row | null,
  orderCount: 0,
  claimCount: 1,
  entry: null as Row | null,
};

const record = (name: string, result: unknown) => async (args?: unknown) => {
  calls.push({ name, args });
  return typeof result === "function" ? (result as () => unknown)() : result;
};

const now = new Date("2026-12-01T00:00:00Z");
const itemRow = () => ({
  id: "item1",
  name: "Sticker pack",
  description: null,
  imageUrl: null,
  price: 10,
  category: "stickers",
  stock: 5,
  maxPerUser: -1,
  isActive: true,
  isPinned: false,
  grantAmountCents: null,
  costCents: 300,
  sourcingUrl: null,
  sourcingNotes: null,
  separateQueue: false,
  createdAt: now,
  updatedAt: now,
  regionPrices: [{ region: "us", price: null, hidden: false, costCents: 300 }],
});
const orderRow = () => ({
  id: "order1",
  quantity: 1,
  creditsSpent: 10,
  status: "PENDING",
  note: null,
  fulfillmentNote: "ship to the usual place",
  fulfillmentMethod: null,
  actualCostCents: null,
  fallbackGrantCents: null,
  region: "us",
  createdAt: now,
  updatedAt: now,
  item: {
    id: "item1",
    name: "Sticker pack",
    costCents: 300,
    grantAmountCents: null,
    separateQueue: false,
  },
  user: { id: "user1", slackId: "U0NAMED01" },
});

Object.assign(db, {
  shopItem: {
    findUnique: record("shopItem.findUnique", () => state.item),
    findMany: record("shopItem.findMany", () =>
      state.item ? [state.item] : [],
    ),
    count: record("shopItem.count", () => 1),
    update: record("shopItem.update", () => ({
      ...state.item,
      name: "Renamed",
    })),
  },
  shopGift: {
    count: record("shopGift.count", () => 0),
    findUnique: record("shopGift.findUnique", () => null),
    aggregate: record("shopGift.aggregate", () => ({ _sum: { creditsSpent: null } })),
  },
  shopOrder: {
    findUnique: record("shopOrder.findUnique", () => state.order),
    findFirst: record("shopOrder.findFirst", () => state.order),
    findMany: record("shopOrder.findMany", () =>
      state.order ? [state.order] : [],
    ),
    count: record("shopOrder.count", () => state.orderCount),
    updateMany: record("shopOrder.updateMany", () => ({
      count: state.claimCount,
    })),
  },
  budgetEntry: {
    findUnique: record("budgetEntry.findUnique", () => state.entry),
    deleteMany: record("budgetEntry.deleteMany", () => ({ count: 0 })),
  },
  $transaction: async (run: (tx: unknown) => unknown) => run(db),
});

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  calls.length = 0;
  state.item = itemRow();
  state.order = orderRow();
  state.orderCount = 0;
  state.claimCount = 1;
  state.entry = null;
});

const send = (options: Parameters<typeof signedRequest>[0]) =>
  call(signedRequest(options));
const status = async (options: Parameters<typeof signedRequest>[0]) =>
  (await send(options)).status;

describe("authorization", () => {
  test("reviewers and the system role are limited", async () => {
    expect(await status({ path: `${base}/shop/items`, role: "reviewer" })).toBe(
      403,
    );
    expect(await status({ path: `${base}/shop/items`, role: "system" })).toBe(
      200,
    );
    expect(
      await status({
        method: "PATCH",
        path: `${base}/shop/items/item1`,
        role: "system",
        body: { name: "x" },
        idempotencyKey: "system-key-1",
      }),
    ).toBe(403);
  });

  test("superadmin-only actions refuse admins", async () => {
    const cases: [string, string, unknown][] = [
      ["DELETE", "/shop/items/item1", undefined],
      ["POST", "/orders/order1/refund", { reason: "because" }],
      ["GET", "/orders/order1/fulfilment", undefined],
      ["PUT", "/orders/order1/fulfilment", { fulfilment_note: "x" }],
      ["POST", "/grants/export", { mark_fulfilled: false }],
      ["POST", "/budget/sync", undefined],
      [
        "POST",
        "/budget/entries",
        {
          occurred_on: "2026-12-01",
          memo: "memo",
          amount_cents: -100,
          category: "OTHER",
        },
      ],
      ["PATCH", "/budget/entries/e1", { category: "OTHER" }],
      ["DELETE", "/budget/entries/e1", undefined],
      [
        "POST",
        "/budget/orders/order1/exclude",
        { excluded: true, reason: "dummy" },
      ],
    ];
    for (const [method, path, body] of cases) {
      expect(
        await status({
          method,
          path: `${base}${path}`,
          role: "admin",
          body,
          idempotencyKey: "admin-key-1",
        }),
      ).toBe(403);
    }
  });

  test("fulfilment and grant export need pii even for superadmin", async () => {
    expect(
      await status({
        path: `${base}/orders/order1/fulfilment`,
        role: "superadmin",
      }),
    ).toBe(403);
    expect(
      await status({
        method: "POST",
        path: `${base}/grants/export`,
        role: "superadmin",
        body: { mark_fulfilled: false },
        idempotencyKey: "export-key-1",
      }),
    ).toBe(403);
  });
});

describe("shop", () => {
  test("items validate against the contract", async () => {
    const response = await send({ path: `${base}/shop/items` });
    const body = (await response.json()) as { data: unknown[] };
    expect(response.status).toBe(200);
    expect(validate("admin-api-v1#/$defs/shopItem", body.data[0])).toEqual([]);
  });

  test("a patch updates the item and an empty one is refused", async () => {
    const response = await send({
      method: "PATCH",
      path: `${base}/shop/items/item1`,
      body: { name: "Renamed", price: "12" },
      idempotencyKey: "patch-key-1",
    });
    expect(response.status).toBe(200);
    expect(calls.some((entry) => entry.name === "shopItem.update")).toBe(true);
    expect(
      await status({
        method: "PATCH",
        path: `${base}/shop/items/item1`,
        body: {},
        idempotencyKey: "patch-key-2",
      }),
    ).toBe(400);
  });

  test("an item with orders cannot be deleted", async () => {
    state.orderCount = 2;
    expect(
      await status({
        method: "DELETE",
        path: `${base}/shop/items/item1`,
        role: "superadmin",
        idempotencyKey: "delete-key-1",
      }),
    ).toBe(409);
  });

  test("a missing item is 404", async () => {
    state.item = null;
    expect(await status({ path: `${base}/shop/items/nope` })).toBe(404);
  });

  test("no change moves an item into or out of the passport and ID queues", async () => {
    let key = 0;
    const patch = (body: Row) =>
      status({
        method: "PATCH",
        path: `${base}/shop/items/item1`,
        body,
        idempotencyKey: `guard-key-${(key += 1)}`,
      });
    expect(await patch({ separate_queue: false })).toBe(403);
    expect(await patch({ category: "ID" })).toBe(403);
    expect(await patch({ category: " passport " })).toBe(403);
    state.item = { ...itemRow(), category: "id" };
    expect(await patch({ category: "stickers" })).toBe(403);
    expect(await patch({ category: null })).toBe(403);
    state.item = { ...itemRow(), separateQueue: true };
    expect(await patch({ category: "stickers" })).toBe(403);
    expect(await patch({ name: "Renamed" })).toBe(200);
    expect(
      await status({
        method: "POST",
        path: `${base}/shop/items`,
        body: { name: "Card", price: "5", category: "id" },
        idempotencyKey: `guard-key-${(key += 1)}`,
      }),
    ).toBe(403);
    state.item = { ...itemRow(), category: "Passport", separateQueue: true };
    for (const [from, label] of [
      ["passport", "Travel"],
      ["stickers", "Id"],
      ["pass%25", "Travel"],
    ]) {
      expect(
        await status({
          method: "PATCH",
          path: `${base}/shop/categories/${from}`,
          body: { label },
          idempotencyKey: `guard-key-${(key += 1)}`,
        }),
      ).toBe(403);
    }
    expect(calls.some((entry) => entry.name === "shopItem.update")).toBe(true);
    expect(
      calls.filter((entry) => entry.name === "shopItem.update"),
    ).toHaveLength(1);
  });
});

describe("orders", () => {
  test("personal columns are only selected with pii", async () => {
    await send({ path: `${base}/orders` });
    const plain = JSON.stringify(
      calls.find((entry) => entry.name === "shopOrder.findMany")?.args,
    );
    expect(plain).not.toContain('"email"');
    expect(plain).toContain('"user":{"select":{"id":true,"slackId":true}}');
    calls.length = 0;
    await send({ path: `${base}/orders`, role: "superadmin", pii: true });
    const pii = JSON.stringify(
      calls.find((entry) => entry.name === "shopOrder.findMany")?.args,
    );
    expect(pii).toContain('"email"');
  });

  test("the list validates against the contract", async () => {
    const response = await send({
      path: `${base}/orders`,
      query: "status=pending",
    });
    expect(
      validate("admin-api-v1#/$defs/orderList", await response.json()),
    ).toEqual([]);
  });

  test("fulfil works once, 409s when not pending, and replays idempotently", async () => {
    const options = {
      method: "POST",
      path: `${base}/orders/order1/fulfil`,
      body: { note: "sent" },
      idempotencyKey: "fulfil-key-1",
    };
    expect((await send(options)).status).toBe(200);
    const claims = calls.filter(
      (entry) => entry.name === "shopOrder.updateMany",
    ).length;
    const replay = await send(options);
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(
      calls.filter((entry) => entry.name === "shopOrder.updateMany").length,
    ).toBe(claims);

    state.claimCount = 0;
    expect(await status({ ...options, idempotencyKey: "fulfil-key-2" })).toBe(
      409,
    );
  });

  test("bulk fulfil reports skipped orders", async () => {
    state.claimCount = 0;
    const response = await send({
      method: "POST",
      path: `${base}/orders/fulfil`,
      body: { ids: ["order1"] },
      idempotencyKey: "bulk-key-1",
    });
    expect(await response.json()).toMatchObject({
      fulfilled: [],
      skipped: [{ id: "order1" }],
    });
  });

  test("a grant above what the stamps cover is refused", async () => {
    expect(
      await status({
        method: "POST",
        path: `${base}/orders/order1/grant`,
        body: { grant_cents: 100000, reason: "sourcing failed" },
        idempotencyKey: "grant-key-1",
      }),
    ).toBe(400);
  });

  test("a partial refund is refused", async () => {
    expect(
      await status({
        method: "POST",
        path: `${base}/orders/order1/refund`,
        role: "superadmin",
        body: { reason: "mistake", amount: { amount: "3", unit: "stamps" } },
        idempotencyKey: "refund-key-1",
      }),
    ).toBe(400);
  });

  test("the fulfilment read returns the recipient and is audited", async () => {
    const response = await send({
      path: `${base}/orders/order1/fulfilment`,
      role: "superadmin",
      pii: true,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      order_id: "order1",
      fulfilment_note: "ship to the usual place",
    });
  });
});

describe("budget", () => {
  test("only manual entries can be deleted", async () => {
    state.entry = {
      id: "e1",
      source: "HCB",
      memo: "hcb row",
      amountCents: -100,
      category: "OTHER",
      categoryLocked: false,
      occurredOn: now,
      pending: false,
      receiptMissing: false,
      note: null,
      excludedAt: null,
      excludeReason: null,
      createdAt: now,
    };
    expect(
      await status({
        method: "DELETE",
        path: `${base}/budget/entries/e1`,
        role: "superadmin",
        idempotencyKey: "budget-key-1",
      }),
    ).toBe(409);
  });

  test("an unknown entry is 404", async () => {
    expect(
      await status({
        method: "PATCH",
        path: `${base}/budget/entries/missing`,
        role: "superadmin",
        body: { category: "OTHER" },
        idempotencyKey: "budget-key-2",
      }),
    ).toBe(404);
  });
});
