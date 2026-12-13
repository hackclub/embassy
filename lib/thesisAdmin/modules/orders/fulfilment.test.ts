import { beforeEach, describe, expect, test } from "bun:test";
import { validate } from "../../../../tests/contracts/validate.mjs";
import {
  db,
  keyId,
  resetStore,
  secret,
  signedRequest,
  store,
} from "../../../../tests/thesisAdminKit";

const { handleThesisRequest } = await import("../../dispatch");
const { ordersModule } = await import(".");

const base = "/api/thesis/v1";
const call = (request: Request) => handleThesisRequest(request, [ordersModule]);

type Row = Record<string, unknown>;
const calls: { name: string; args: unknown }[] = [];
const state = { order: null as Row | null, claimCount: 1, grants: [] as Row[] };

const record = (name: string, result: unknown) => async (args?: unknown) => {
  calls.push({ name, args });
  return typeof result === "function"
    ? (result as (input: unknown) => unknown)(args)
    : result;
};
const argsOf = (name: string) =>
  calls.filter((entry) => entry.name === name).map((entry) => entry.args);

const now = new Date("2026-12-01T00:00:00Z");
const staff = { id: "staff1", slackId: "U0STAFF01" };
const orderRow = (): Row => ({
  id: "order1",
  quantity: 1,
  creditsSpent: 10,
  status: "FULFILLED",
  note: null,
  fulfillmentNote: null,
  fulfillmentMethod: "SHIPPED",
  actualCostCents: 500,
  fallbackGrantCents: null,
  region: "us",
  proofUrl: "https://tracking.example/abc",
  fulfilledAt: new Date("2026-12-03T00:00:00Z"),
  createdAt: now,
  updatedAt: now,
  item: {
    id: "item1",
    name: "Soldering kit",
    category: "Hardware",
    costCents: 300,
    grantAmountCents: null,
    separateQueue: false,
  },
  user: { id: "user1", slackId: "U0NAMED01" },
  fulfilledBy: staff,
});
const grantRow = (id: string, email: string): Row => ({
  id,
  quantity: 1,
  fulfillmentMethod: null,
  fallbackGrantCents: null,
  item: { name: "$20 Domain credit", grantAmountCents: 2000 },
  user: { email, grantEmail: null },
});

Object.assign(db, {
  shopOrder: {
    findUnique: record("shopOrder.findUnique", () => state.order),
    findMany: record("shopOrder.findMany", (args: unknown) => {
      const where = (args as { where?: Row; include?: Row })?.where ?? {};
      if ((args as { include?: Row }).include) {
        const ids = (where.id as { in?: string[] } | undefined)?.in;
        return ids
          ? state.grants.filter((row) => ids.includes(row.id as string))
          : state.grants;
      }
      if (where.status === "PENDING")
        return [{ createdAt: new Date(Date.now() - 20 * 86_400_000) }];
      if (where.status === "FULFILLED")
        return [
          {
            createdAt: new Date(Date.now() - 3 * 86_400_000),
            fulfilledAt: new Date(Date.now() - 86_400_000),
          },
        ];
      if (where.createdAt) return [{ createdAt: new Date() }];
      return state.order ? [state.order] : [];
    }),
    groupBy: record("shopOrder.groupBy", () => [
      { fulfilledById: "staff1", _count: { _all: 4 } },
    ]),
    count: record("shopOrder.count", () => 1),
    update: record("shopOrder.update", () => state.order),
    updateMany: record("shopOrder.updateMany", () => ({
      count: state.claimCount,
    })),
  },
  $transaction: async (run: (tx: unknown) => unknown) => run(db),
});

Object.assign(db.user, { findMany: record("user.findMany", () => [staff]) });

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  calls.length = 0;
  state.order = orderRow();
  state.claimCount = 1;
  state.grants = [
    grantRow("grant1", "maker@example.com"),
    grantRow("grant2", "other@example.com"),
  ];
});

const send = (options: Parameters<typeof signedRequest>[0]) =>
  call(signedRequest(options));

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
      fulfilled_at: "2026-12-03T00:00:00.000Z",
      fulfilled_by: { id: "staff1", slack_id: "U0STAFF01" },
      category: "Hardware",
      fulfilment_method: "shipped",
      proof_url: "https://tracking.example/abc",
    });
    expect(body.data[0]?.fulfilled_by).not.toHaveProperty("pii");
    expect(JSON.stringify(argsOf("shopOrder.findMany")[0])).toContain(
      '"fulfilledBy":{"select":{"id":true,"slackId":true}}',
    );
  });

  test("a pending order has no fulfilled_at or fulfilled_by", async () => {
    state.order = { ...orderRow(), status: "PENDING" };
    const body = (await (await send({ path: `${base}/orders` })).json()) as {
      data: Row[];
    };
    expect(body.data[0]).toMatchObject({
      fulfilled_at: null,
      fulfilled_by: null,
    });
  });

  test("item, category, region and age filters reach the query", async () => {
    await send({
      path: `${base}/orders`,
      query:
        "category=Hardware&item=item1&min_age_days=7&region=us&status=pending",
    });
    const where = JSON.stringify(
      (argsOf("shopOrder.findMany")[0] as { where: unknown }).where,
    );
    expect(where).toContain('{"itemId":"item1"}');
    expect(where).toContain('{"item":{"category":"Hardware"}}');
    expect(where).toContain('{"region":"us"}');
    expect(where).toContain('"createdAt":{"lte"');
  });

  test("a negative age is refused", async () => {
    const response = await send({
      path: `${base}/orders`,
      query: "min_age_days=-1",
    });
    expect(response.status).toBe(400);
  });
});

describe("fulfilment window", () => {
  test("validates against the contract and names fulfillers without personal data", async () => {
    const response = await send({
      path: `${base}/orders/window`,
      query: "target_days=14&weeks=4",
      role: "superadmin",
      pii: true,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Row;
    expect(validate("admin-api-v1#/$defs/orderWindow", body)).toEqual([]);
    expect(body).toMatchObject({
      weeks: 4,
      target_days: 14,
      open: { count: 1, past_target: 1 },
      fulfilled: { count: 1, median_hours: 48 },
      fulfillers: [{ user: { id: "staff1" }, fulfilled: 4 }],
    });
    expect(JSON.stringify(argsOf("user.findMany")[0])).toContain(
      '"select":{"id":true,"slackId":true}',
    );
  });

  test("reviewers are refused and bad ranges are invalid", async () => {
    expect(
      (await send({ path: `${base}/orders/window`, role: "reviewer" })).status,
    ).toBe(403);
    expect(
      (await send({ path: `${base}/orders/window`, query: "weeks=2" })).status,
    ).toBe(400);
  });
});

describe("proof links", () => {
  const put = (body: Row, idempotencyKey: string) =>
    send({
      method: "PUT",
      path: `${base}/orders/order1/proof`,
      body,
      idempotencyKey,
    });

  test("only https links are stored, and a replay changes nothing twice", async () => {
    expect(
      (await put({ proof_url: "http://tracking.example/abc" }, "proof-key-1"))
        .status,
    ).toBe(400);
    expect(
      (await put({ proof_url: "javascript:alert(1)" }, "proof-key-2")).status,
    ).toBe(400);
    expect(argsOf("shopOrder.update")).toHaveLength(0);

    const first = await put(
      { proof_url: "https://tracking.example/abc" },
      "proof-key-3",
    );
    expect(first.status).toBe(200);
    const replay = await put(
      { proof_url: "https://tracking.example/abc" },
      "proof-key-3",
    );
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(argsOf("shopOrder.update")).toEqual([
      {
        where: { id: "order1" },
        data: { proofUrl: "https://tracking.example/abc" },
      },
    ]);
    expect(
      store.audits.some((entry) => entry.action === "THESIS_ORDER_PROOF_SET"),
    ).toBe(true);
  });

  test("null clears it and a missing order is 404", async () => {
    expect((await put({ proof_url: null }, "proof-key-4")).status).toBe(200);
    expect(argsOf("shopOrder.update")[0]).toEqual({
      where: { id: "order1" },
      data: { proofUrl: null },
    });
    state.order = null;
    expect((await put({ proof_url: null }, "proof-key-5")).status).toBe(404);
  });

  test("fulfil stores the proof only when the order was still pending", async () => {
    state.order = { ...orderRow(), status: "PENDING" };
    const options = {
      method: "POST",
      path: `${base}/orders/order1/fulfil`,
      body: { proof_url: "https://tracking.example/xyz" },
    };
    expect(
      (await send({ ...options, idempotencyKey: "fulfil-proof-1" })).status,
    ).toBe(200);
    expect(argsOf("shopOrder.update")).toHaveLength(1);
    state.claimCount = 0;
    expect(
      (await send({ ...options, idempotencyKey: "fulfil-proof-2" })).status,
    ).toBe(409);
    expect(argsOf("shopOrder.update")).toHaveLength(1);
  });
});

describe("grant export of selected orders", () => {
  let exportCount = 0;
  const exportGrants = (
    body: Row,
    extra: Partial<Parameters<typeof signedRequest>[0]> = {},
  ) =>
    send({
      method: "POST",
      path: `${base}/grants/export`,
      body,
      role: "superadmin",
      pii: true,
      idempotencyKey: `export-key-${(exportCount += 1)}`,
      ...extra,
    });

  test("admins and superadmins without pii are refused", async () => {
    expect(
      (
        await exportGrants(
          { mark_fulfilled: false },
          { role: "admin", pii: false },
        )
      ).status,
    ).toBe(403);
    expect(
      (await exportGrants({ mark_fulfilled: false }, { pii: false })).status,
    ).toBe(403);
  });

  test("only the selected ids are exported, in the HCB csv shape", async () => {
    const response = await exportGrants({
      mark_fulfilled: false,
      ids: ["grant2"],
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { csv: string; orders: string[] };
    expect(validate("admin-api-v1#/$defs/grantExport", body)).toEqual([]);
    expect(body.orders).toEqual(["grant2"]);
    const lines = body.csv.split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]?.split(",")).toHaveLength(12);
    expect(lines[1]).toStartWith("other@example.com,2000,Domain credit,");
    expect(argsOf("shopOrder.updateMany")).toHaveLength(0);
  });

  test("mark fulfilled fulfils exactly the exported orders once", async () => {
    const body = { mark_fulfilled: true, ids: ["grant1", "grant2"] };
    const once = { idempotencyKey: "export-mark-1" };
    expect((await exportGrants(body, once)).status).toBe(200);
    const fulfilled = argsOf("shopOrder.updateMany").map(
      (args) => (args as { where: { id: string } }).where.id,
    );
    expect(fulfilled).toEqual(["grant1", "grant2"]);
    const replay = await exportGrants(body, once);
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(argsOf("shopOrder.updateMany")).toHaveLength(2);
  });

  test("an empty or oversized id list is invalid", async () => {
    expect(
      (await exportGrants({ mark_fulfilled: false, ids: [] })).status,
    ).toBe(400);
    const many = Array.from({ length: 101 }, (_, index) => `o${index}`);
    expect(
      (await exportGrants({ mark_fulfilled: false, ids: many })).status,
    ).toBe(400);
  });
});
