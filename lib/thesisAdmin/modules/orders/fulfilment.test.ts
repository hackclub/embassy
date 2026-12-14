import { beforeEach, describe, expect, mock, test } from "bun:test";
import { validate } from "../../../../tests/contracts/validate.mjs";
import {
  db,
  keyId,
  resetStore,
  secret,
  signedRequest,
  store,
} from "../../../../tests/thesisAdminKit";
import { orderStore } from "../../../../tests/thesisOrderStore";

const notified: string[] = [];
mock.module("@/lib/services/order-notify.service", () => ({
  orderFulfilledDm: "",
  notifyOrdersFulfilled: async (ids: readonly string[]) => {
    notified.push(...ids);
    return { queued: ids.length, skippedOrders: 0 };
  },
}));

const { handleThesisRequest } = await import("../../dispatch");
const { ordersModule } = await import(".");
const { buildGrantCsv } = await import("@/lib/services/grant-export.service");

const base = "/api/thesis/v1";
const call = (request: Request) => handleThesisRequest(request, [ordersModule]);

type Row = Record<string, unknown>;
const day = 86_400_000;
const staff = { id: "staff1", slackId: "U0STAFF01" };

function item(overrides: Row = {}): Row {
  return {
    id: "item1",
    name: "Soldering kit",
    category: "tech",
    costCents: 300,
    grantAmountCents: null,
    separateQueue: false,
    regionPrices: [],
    ...overrides,
  };
}

function order(id: string, overrides: Row = {}): Row {
  const createdAt = new Date(Date.now() - 20 * day);
  return {
    id,
    userId: `user-${id}`,
    itemId: (overrides.item as Row | undefined)?.id ?? "item1",
    quantity: 1,
    creditsSpent: 40,
    status: "PENDING",
    note: null,
    fulfillmentNote: null,
    fulfillmentMethod: null,
    actualCostCents: null,
    fallbackGrantCents: null,
    fallbackGrantReason: null,
    region: "us",
    unitCostCents: 300,
    proofUrl: null,
    fulfilledAt: null,
    fulfilledById: null,
    fulfilledBy: null,
    cancelledAt: null,
    createdAt,
    updatedAt: createdAt,
    item: item(),
    user: {
      id: `user-${id}`,
      slackId: "U0NAMED01",
      email: `maker-${id}@example.org`,
      grantEmail: null,
      creditsBalance: 10,
    },
    ...overrides,
  };
}

const domain = {
  id: "item2",
  name: "$20 Domain credit",
  category: "digital",
  grantAmountCents: 2000,
};
let orders = orderStore([]);

function seed() {
  orders = orderStore([
    order("shop1"),
    order("shop2", {
      status: "FULFILLED",
      fulfillmentMethod: "SHIPPED",
      fulfilledAt: new Date(Date.now() - 18 * day),
      fulfilledById: "staff1",
      fulfilledBy: staff,
      proofUrl: "https://tracking.example/abc",
    }),
    order("grant1", { item: item(domain) }),
    order("grant2", { item: item(domain) }),
    order("passport1", {
      item: item({
        id: "item3",
        name: "Passport",
        category: "passport",
        separateQueue: true,
      }),
    }),
    order("hcid1", {
      item: item({ id: "item4", name: "Hack Club ID Card", category: "ID" }),
    }),
    order("passgrant1", {
      item: item({
        id: "item5",
        name: "$5 passport postage",
        category: "passport",
        grantAmountCents: 500,
        separateQueue: true,
      }),
    }),
  ]);
  Object.assign(db, {
    shopOrder: orders.shopOrder,
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
  });
  Object.assign(db.user, { findMany: async () => [staff] });
}

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  seed();
  notified.length = 0;
});

const send = (options: Parameters<typeof signedRequest>[0]) =>
  call(signedRequest(options));
let keyCount = 0;
const key = () => `fulfil-key-${(keyCount += 1)}`;
const post = (
  path: string,
  body: Row,
  extra: Partial<Parameters<typeof signedRequest>[0]> = {},
) =>
  send({
    method: "POST",
    path: `${base}${path}`,
    body,
    idempotencyKey: key(),
    ...extra,
  });
const rowOf = (id: string) => orders.rows.find((row) => row.id === id) as Row;
const embassyOnly = ["passport1", "hcid1", "passgrant1"];

describe("passport and Hack Club ID orders stay in Embassy", () => {
  test("they never appear in a list, a queue, the window or a detail", async () => {
    const list = (await (
      await send({ path: `${base}/orders`, query: "limit=200" })
    ).json()) as { data: Row[]; total: number };
    expect(list.data.map((entry) => entry.id).sort()).toEqual([
      "grant1",
      "grant2",
      "shop1",
      "shop2",
    ]);
    expect(list.total).toBe(4);
    for (const queue of ["manual", "grants"]) {
      const page = (await (
        await send({ path: `${base}/orders`, query: `queue=${queue}` })
      ).json()) as { data: Row[] };
      expect(
        page.data.some((entry) => embassyOnly.includes(entry.id as string)),
      ).toBe(false);
    }
    expect(
      (await send({ path: `${base}/orders`, query: "queue=passports" })).status,
    ).toBe(400);
    const window = (await (
      await send({ path: `${base}/orders/window` })
    ).json()) as { open: { count: number } };
    expect(window.open.count).toBe(3);
    for (const id of embassyOnly) {
      expect((await send({ path: `${base}/orders/${id}` })).status).toBe(404);
      expect(
        (
          await send({
            path: `${base}/orders/${id}/fulfilment`,
            role: "superadmin",
            pii: true,
          })
        ).status,
      ).toBe(404);
    }
  });

  test("no action reaches them and they never go into a grant csv", async () => {
    for (const id of embassyOnly) {
      expect((await post(`/orders/${id}/fulfil`, {})).status).toBe(404);
      expect(
        (await post(`/orders/${id}/ship`, { actual_cost_cents: 100 })).status,
      ).toBe(404);
      expect(
        (
          await post(`/orders/${id}/grant`, {
            grant_cents: 100,
            reason: "digital item",
          })
        ).status,
      ).toBe(404);
    }
    const bulk = (await (
      await post("/orders/fulfil", { ids: ["shop1", ...embassyOnly] })
    ).json()) as Row;
    expect(bulk).toEqual({
      fulfilled: ["shop1"],
      skipped: embassyOnly.map((id) => ({ id, reason: "No such order." })),
    });
    const exported = (await (
      await post(
        "/grants/export",
        { mark_fulfilled: false },
        { role: "superadmin", pii: true },
      )
    ).json()) as {
      csv: string;
      orders: string[];
    };
    expect(exported.orders).toEqual(["grant1", "grant2"]);
    expect(exported.csv).not.toContain("passgrant1");
    for (const id of embassyOnly) expect(rowOf(id).status).toBe("PENDING");
  });
});

describe("orders list for fulfilment", () => {
  test("summaries carry the 1.1 keys and staff never carry personal data", async () => {
    const response = await send({
      path: `${base}/orders`,
      query: "status=fulfilled",
      role: "superadmin",
      pii: true,
    });
    const body = (await response.json()) as { data: Row[] };
    expect(validate("admin-api-v1#/$defs/orderList", body)).toEqual([]);
    expect(body.data[0]).toMatchObject({
      fulfilled_by: { id: "staff1", slack_id: "U0STAFF01" },
      category: "tech",
      fulfilment_method: "shipped",
      proof_url: "https://tracking.example/abc",
      queue: "manual",
      cost: { amount: "40", unit: "stamps" },
      paid_cents: 1800,
    });
    expect(body.data[0]?.fulfilled_by).not.toHaveProperty("pii");
  });

  test("filters by item, category, region, queue and age", async () => {
    rowOf("shop1").createdAt = new Date(Date.now() - 2 * day);
    const ids = async (query: string) =>
      (
        (await (await send({ path: `${base}/orders`, query })).json()) as {
          data: Row[];
        }
      ).data.map((entry) => entry.id);
    expect(await ids("min_age_days=7&status=pending")).toEqual([
      "grant1",
      "grant2",
    ]);
    expect(await ids("category=digital")).toEqual(["grant1", "grant2"]);
    expect(await ids("item=item1&status=pending")).toEqual(["shop1"]);
    expect(await ids("queue=grants")).toEqual(["grant1", "grant2"]);
    expect(await ids("region=eu")).toEqual([]);
    expect(
      (await send({ path: `${base}/orders`, query: "min_age_days=-1" })).status,
    ).toBe(400);
  });
});

describe("fulfilment window", () => {
  test("validates against the contract", async () => {
    const response = await send({
      path: `${base}/orders/window`,
      query: "target_days=14&weeks=4",
      role: "superadmin",
      pii: true,
    });
    const body = (await response.json()) as Row;
    expect(validate("admin-api-v1#/$defs/orderWindow", body)).toEqual([]);
    expect(body).toMatchObject({
      open: {
        count: 3,
        past_target: 3,
        units: 3,
        cost: { amount: "120", unit: "stamps" },
      },
      fulfillers: [{ user: { id: "staff1" }, fulfilled: 1 }],
    });
    expect(
      (await send({ path: `${base}/orders/window`, role: "reviewer" })).status,
    ).toBe(403);
    expect(
      (await send({ path: `${base}/orders/window`, query: "weeks=2" })).status,
    ).toBe(400);
  });
});

describe("shipping address", () => {
  test("only a superadmin with pii reads it, and every read is audited", async () => {
    expect(
      (await send({ path: `${base}/orders/shop1/fulfilment` })).status,
    ).toBe(403);
    expect(
      (
        await send({
          path: `${base}/orders/shop1/fulfilment`,
          role: "superadmin",
        })
      ).status,
    ).toBe(403);
    for (const attempt of [1, 2]) {
      const response = await send({
        path: `${base}/orders/shop1/fulfilment`,
        role: "superadmin",
        pii: true,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        order_id: "shop1",
        recipient: { email: "maker-shop1@example.org" },
      });
      expect(
        store.audits.filter(
          (entry) => entry.action === "THESIS_ORDER_FULFILMENT_READ",
        ),
      ).toHaveLength(attempt);
    }
    const list = await (
      await send({ path: `${base}/orders`, role: "admin" })
    ).text();
    expect(list).not.toContain("maker-shop1@example.org");
  });
});

describe("send as grant and back", () => {
  test("a manual order becomes a grant within the stamp cap and moves back, audited both ways", async () => {
    expect(
      (
        await post("/orders/shop1/grant", {
          grant_cents: 100000,
          reason: "sourcing failed",
        })
      ).status,
    ).toBe(400);
    const queued = await post("/orders/shop1/grant", {
      grant_cents: 1500,
      reason: "digital item",
    });
    expect(queued.status).toBe(200);
    expect(((await queued.json()) as { order: Row }).order).toMatchObject({
      queue: "grants",
    });
    expect(rowOf("shop1")).toMatchObject({
      fulfillmentMethod: "GRANT",
      fallbackGrantCents: 1500,
      status: "PENDING",
    });
    const exported = (await (
      await post(
        "/grants/export",
        { mark_fulfilled: false, ids: ["shop1"] },
        { role: "superadmin", pii: true },
      )
    ).json()) as {
      csv: string;
    };
    expect(exported.csv.split("\r\n")[1]).toStartWith(
      "maker-shop1@example.org,1500,Soldering kit,",
    );
    const back = await send({
      method: "DELETE",
      path: `${base}/orders/shop1/grant`,
      idempotencyKey: key(),
    });
    expect(back.status).toBe(200);
    expect(rowOf("shop1")).toMatchObject({
      fulfillmentMethod: null,
      fallbackGrantCents: null,
    });
    expect(store.audits.map((entry) => entry.action)).toEqual(
      expect.arrayContaining([
        "SHOP_ORDER_GRANT_QUEUED",
        "SHOP_ORDER_GRANT_UNQUEUED",
      ]),
    );
    expect(
      (
        await send({
          method: "DELETE",
          path: `${base}/orders/shop1/grant`,
          idempotencyKey: key(),
        })
      ).status,
    ).toBe(409);
  });
});

describe("mark shipped", () => {
  test("records the cost, the note and the proof link once", async () => {
    const options = {
      actual_cost_cents: 450,
      note: "posted first class",
      proof_url: "https://tracking.example/xyz",
    };
    const idem = { idempotencyKey: "ship-key-1" };
    const shipped = await post("/orders/shop1/ship", options, idem);
    expect(shipped.status).toBe(200);
    expect(await shipped.json()).toMatchObject({ over_internal_cost: true });
    expect(rowOf("shop1")).toMatchObject({
      status: "FULFILLED",
      fulfillmentMethod: "SHIPPED",
      actualCostCents: 450,
      fulfillmentNote: "posted first class",
      proofUrl: "https://tracking.example/xyz",
    });
    const replay = await post("/orders/shop1/ship", options, idem);
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(
      store.audits.filter((entry) => entry.action === "SHOP_ORDER_SHIPPED"),
    ).toHaveLength(1);
    expect(notified).toEqual(["shop1"]);
    expect((await post("/orders/shop1/ship", options)).status).toBe(409);
    expect(
      (
        await post("/orders/shop1/ship", {
          actual_cost_cents: 1,
          proof_url: "http://x.example",
        })
      ).status,
    ).toBe(400);
  });
});

describe("proof links", () => {
  test("only https links are stored and null clears them", async () => {
    const put = (body: Row) =>
      send({
        method: "PUT",
        path: `${base}/orders/shop1/proof`,
        body,
        idempotencyKey: key(),
      });
    expect((await put({ proof_url: "javascript:alert(1)" })).status).toBe(400);
    expect(
      (await put({ proof_url: "https://tracking.example/abc" })).status,
    ).toBe(200);
    expect(rowOf("shop1").proofUrl).toBe("https://tracking.example/abc");
    expect((await put({ proof_url: null })).status).toBe(200);
    expect(rowOf("shop1").proofUrl).toBeNull();
  });
});

describe("HCB grant csv", () => {
  test("is exactly what buildGrantCsv makes, and mark fulfilled fulfils those orders once", async () => {
    expect(
      (
        await post(
          "/grants/export",
          { mark_fulfilled: false },
          { role: "admin" },
        )
      ).status,
    ).toBe(403);
    const golden = await buildGrantCsv(["grant1", "grant2"]);
    const response = await post(
      "/grants/export",
      { mark_fulfilled: false, ids: ["grant1", "grant2", "shop1"] },
      { role: "superadmin", pii: true },
    );
    const body = (await response.json()) as { csv: string; orders: string[] };
    expect(validate("admin-api-v1#/$defs/grantExport", body)).toEqual([]);
    expect(body.csv).toBe(golden.csv);
    expect(body.orders).toEqual(["grant1", "grant2"]);
    expect(body.csv.split("\r\n")[0]).toBe(
      "email,amount_cents,purpose,instructions,one_time_use,pre_authorization_required,invite_message,merchant_lock,category_lock,keyword_lock,banned_merchants,banned_categories",
    );

    const once = {
      role: "superadmin" as const,
      pii: true,
      idempotencyKey: "export-mark-1",
    };
    expect(
      (
        await post(
          "/grants/export",
          { mark_fulfilled: true, ids: ["grant1"] },
          once,
        )
      ).status,
    ).toBe(200);
    expect(rowOf("grant1").status).toBe("FULFILLED");
    expect(rowOf("grant2").status).toBe("PENDING");
    const replay = await post(
      "/grants/export",
      { mark_fulfilled: true, ids: ["grant1"] },
      once,
    );
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(
      (
        await post(
          "/grants/export",
          { mark_fulfilled: false, ids: [] },
          { role: "superadmin", pii: true },
        )
      ).status,
    ).toBe(400);
  });
});
