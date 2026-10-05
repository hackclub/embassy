import { beforeEach, describe, expect, mock, test } from "bun:test";
import { Prisma } from "../generated/prisma/client";
import { BYPASS_USER_ID } from "./bypass";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

type Query = { kind: "query" | "execute"; sql: Prisma.Sql };

const queries: Query[] = [];
let batches: Row[];
let members: Row[];
let executed: string[];
let created: number;

const orgOf: Row = { "order-a": "org-1", "order-b": "org-2", "order-c": "org-1" };

function flatten(sql: Prisma.Sql | string): string {
  return (typeof sql === "string" ? sql : sql.text).replace(/\s+/g, " ").trim();
}

function lastQuery(): Prisma.Sql {
  const found = [...queries].reverse().find((q) => q.kind === "query");
  if (!found) throw new Error("no query was run");
  return found.sql;
}

function allowedOrgs(): { unrestricted: boolean; orgs: string[] } {
  const values = lastQuery().values;
  const arrays = values.filter((v): v is string[] => Array.isArray(v));
  return { unrestricted: values.includes(true), orgs: arrays.at(-1) ?? [] };
}

function visibleOrders(candidates: string[]): string[] {
  const { unrestricted, orgs } = allowedOrgs();
  if (unrestricted) return candidates;
  return candidates.filter((id) => orgs.includes(orgOf[id] ?? ""));
}

function ordersIn(batchId: string): string[] {
  return members.filter((m) => m.batchId === batchId).map((m) => m.orderId);
}

const db = {
  $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = Prisma.sql(strings, ...(values as never[]));
    queries.push({ kind: "query", sql });
    const text = sql.text;

    if (/FROM "PassportOrder"\s*\n\s*WHERE "id" = ANY/.test(text)) {
      return Promise.resolve(visibleOrders(sql.values[0] as string[]).map((id) => ({ id })));
    }
    if (/SELECT b\."id"/.test(text)) {
      const visible = visibleOrders(members.map((m) => m.orderId));
      const countFor = (batchId: string) =>
        visible.filter((id) => ordersIn(batchId).includes(id)).length;
      return Promise.resolve(
        [...batches]
          .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
          .filter((b) => countFor(b.id as string) > 0)
          .map((b) => ({ ...b, orderCount: BigInt(countFor(b.id as string)) })),
      );
    }
    if (/SELECT p\."id", p\."recipientName"/.test(text)) {
      return Promise.resolve(
        visibleOrders(ordersIn(sql.values[0] as string)).map((id) => ({
          id,
          recipientName: `name-${id}`,
          recipientEmail: `${id}@example.test`,
          currentState: "AWAITING_RECIPIENT_DETAILS",
        })),
      );
    }
    if (/SELECT p\."id" FROM "OrderBatchPassport"/.test(text)) {
      const inBatch = ordersIn(sql.values[0] as string);
      const outside = inBatch.filter((id) => !visibleOrders(inBatch).includes(id));
      return Promise.resolve(outside.map((id) => ({ id })));
    }
    if (/SELECT "name" FROM "OrderBatch" WHERE "name" =/.test(text)) {
      const taken = batches.find((b) => b.name === sql.values[0]);
      return Promise.resolve(taken ? [{ name: taken.name }] : []);
    }
    if (/SELECT "name" FROM "OrderBatch" WHERE "id" =/.test(text)) {
      const found = batches.find((b) => b.id === sql.values[0]);
      return Promise.resolve(found ? [{ name: found.name }] : []);
    }
    if (/INSERT INTO "OrderBatch"/.test(text)) {
      const row = {
        id: `new-batch-${++created}`,
        name: sql.values[0],
        createdAt: new Date("2026-10-05T00:00:00Z"),
        updatedAt: new Date("2026-10-05T00:00:00Z"),
      };
      batches.push(row);
      return Promise.resolve([{ id: row.id, name: row.name }]);
    }
    throw new Error(`unexpected query: ${flatten(sql)}`);
  },
  $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = Prisma.sql(strings, ...(values as never[]));
    queries.push({ kind: "execute", sql });
    const text = flatten(sql);
    executed.push(text);
    if (text.startsWith('DELETE FROM "OrderBatchPassport" WHERE "orderId"')) {
      const ids = sql.values[0] as string[];
      const removed = members.filter((m) => ids.includes(m.orderId)).length;
      members = members.filter((m) => !ids.includes(m.orderId));
      return Promise.resolve(removed);
    }
    if (text.startsWith('DELETE FROM "OrderBatchPassport" WHERE "batchId"')) {
      const batchId = sql.values[0] as string;
      const removed = members.filter((m) => m.batchId === batchId).length;
      members = members.filter((m) => m.batchId !== batchId);
      return Promise.resolve(removed);
    }
    if (text.startsWith('DELETE FROM "OrderBatch" WHERE "id"')) {
      const batchId = sql.values[0] as string;
      const before = batches.length;
      batches = batches.filter((b) => b.id !== batchId);
      return Promise.resolve(before - batches.length);
    }
    if (text.startsWith('INSERT INTO "OrderBatchPassport"')) {
      const batchId = sql.values[0] as string;
      const ids = sql.values[1] as string[];
      members.push(...ids.map((orderId) => ({ batchId, orderId })));
      return Promise.resolve(ids.length);
    }
    throw new Error(`unexpected execute: ${flatten(sql)}`);
  },
  orgMember: {
    findMany: (() => Promise.resolve([])) as (args: Row) => Promise<Row[]>,
  },
};
mock.module("@/lib/prisma", () => ({ prisma: db }));

const {
  createPassportBatch,
  deletePassportBatch,
  generateBatchName,
  listPassportBatches,
  orgScopeFor,
  passportOrdersInBatch,
} = await import("./order-batches");

function assertParses(sql: string) {
  const withoutParams = sql.replace(/\$[0-9]+/g, "?");
  let depth = 0;
  for (const ch of withoutParams) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    expect(depth).toBeGreaterThanOrEqual(0);
  }
  expect(depth).toBe(0);
  const onCount = (withoutParams.match(/\bON\b/gi) ?? []).length;
  const joinCount = (withoutParams.match(/\bJOIN\b/gi) ?? []).length;
  expect(onCount).toBe(joinCount);
}

beforeEach(() => {
  queries.length = 0;
  executed = [];
  created = 0;
  batches = [
    { id: "batch-1", name: "glider-amber", createdAt: new Date("2026-10-01T00:00:00Z") },
    { id: "batch-2", name: "river-otter", createdAt: new Date("2026-10-02T00:00:00Z") },
  ];
  members = [
    { batchId: "batch-1", orderId: "order-a" },
    { batchId: "batch-1", orderId: "order-b" },
    { batchId: "batch-2", orderId: "order-c" },
  ];
});

describe("the org predicate is a complete boolean expression", () => {
  test("no statement carries an orphan ON or an unbalanced paren", async () => {
    await createPassportBatch(["order-a"], ["org-1"], "apple-pear");
    await listPassportBatches(["org-1"]);
    await passportOrdersInBatch("batch-1", ["org-1"]);
    await deletePassportBatch("batch-2", ["org-1"]);
    for (const q of queries) assertParses(flatten(q.sql));
  });

  test("each statement qualifies the org column inside the predicate", async () => {
    await createPassportBatch(["order-a"], ["org-1"], "apple-pear");
    const create = flatten(queries[0]!.sql);
    expect(create).toContain(
      'AND ($2::boolean OR COALESCE("PassportOrder"."orgId" = ANY($3::text[]), false))',
    );

    await listPassportBatches(["org-1"]);
    const list = flatten(lastQuery());
    expect(list).toContain(
      'WHERE ($1::boolean OR COALESCE("po"."orgId" = ANY($2::text[]), false)) GROUP BY',
    );

    await passportOrdersInBatch("batch-1", ["org-1"]);
    const inBatch = flatten(lastQuery());
    expect(inBatch).toContain(
      'AND ($2::boolean OR COALESCE("p"."orgId" = ANY($3::text[]), false)) ORDER BY',
    );

    queries.length = 0;
    await deletePassportBatch("batch-2", ["org-1"]);
    expect(flatten(queries[0]!.sql)).toContain(
      'AND NOT (($2::boolean OR COALESCE("p"."orgId" = ANY($3::text[]), false)))',
    );
  });

  test("a NULL orgId cannot slip past the foreign-order check", async () => {
    // `orgId = ANY(...)` is NULL, not false, when orgId is NULL. So the predicate
    // was NULL, and NOT NULL is NULL, which no WHERE clause treats as true. A row
    // with a NULL orgId was therefore invisible to the one guard in this file
    // written to fail closed, and deletePassportBatch would have released it.
    // orgId is NOT NULL in the schema today, so this could not fire, but the guard
    // has to be right rather than accidentally right.
    await createPassportBatch(["order-a"], ["org-1"], "apple-pear");
    await listPassportBatches(["org-1"]);
    await passportOrdersInBatch("batch-1", ["org-1"]);
    queries.length = 0;
    await deletePassportBatch("batch-2", ["org-1"]);
    const sql = flatten(queries[0]!.sql);
    expect(sql).toContain("COALESCE(");
    expect(sql).not.toMatch(/OR "[^"]+"\.?"?orgId"? = ANY\(/);
  });

  test("no statement references a bare orgId that a join could resolve elsewhere", async () => {
    await createPassportBatch(["order-a"], ["org-1"], "apple-pear");
    await listPassportBatches(["org-1"]);
    await passportOrdersInBatch("batch-1", ["org-1"]);
    await deletePassportBatch("batch-2", ["org-1"]);
    for (const q of queries) expect(flatten(q.sql)).not.toMatch(/(^|[^."])\s"orgId"/);
  });

  test("org ids stay bound parameters and never reach the SQL text", async () => {
    const hostile = ['org-1\'); DROP TABLE "OrderBatch"; --'];
    await listPassportBatches(hostile);
    const sql = lastQuery();
    expect(flatten(sql)).not.toContain("DROP");
    expect(flatten(sql)).toContain("ANY($2::text[])");
    expect(sql.values[1]).toEqual(hostile);
  });

  test("an unrestricted scope binds true and an empty array", async () => {
    await listPassportBatches(null);
    expect(lastQuery().values).toEqual([true, []]);
  });

  test("a scoped caller binds false and its own org ids", async () => {
    await listPassportBatches(["org-1", "org-2"]);
    expect(lastQuery().values).toEqual([false, ["org-1", "org-2"]]);
  });

  test("an admin with no memberships binds an empty array, not null", async () => {
    await listPassportBatches([]);
    expect(lastQuery().values).toEqual([false, []]);
  });
});

describe("listPassportBatches", () => {
  test("a superadmin sees every batch with its full order count", async () => {
    const rows = await listPassportBatches(null);
    expect(rows.map((r) => [r.name, r.orderCount])).toEqual([
      ["river-otter", 1],
      ["glider-amber", 2],
    ]);
    expect(rows[0]!.createdAt).toBe("2026-10-02T00:00:00.000Z");
  });

  test("a scoped admin sees a mixed batch with a partial count", async () => {
    const rows = await listPassportBatches(["org-1"]);
    expect(rows.map((r) => [r.name, r.orderCount])).toEqual([
      ["river-otter", 1],
      ["glider-amber", 1],
    ]);
  });

  test("a scoped admin does not see a batch holding only other orgs", async () => {
    members = [
      { batchId: "batch-1", orderId: "order-a" },
      { batchId: "batch-2", orderId: "order-b" },
    ];
    expect((await listPassportBatches(["org-1"])).map((r) => r.name)).toEqual(["glider-amber"]);
  });

  test("an admin with no memberships sees no batches at all", async () => {
    expect(await listPassportBatches([])).toEqual([]);
  });
});

describe("passportOrdersInBatch", () => {
  test("a scoped admin cannot read another org's orders in a mixed batch", async () => {
    expect((await passportOrdersInBatch("batch-1", ["org-1"])).map((o) => o.id)).toEqual(["order-a"]);
    expect((await passportOrdersInBatch("batch-1", ["org-2"])).map((o) => o.id)).toEqual(["order-b"]);
  });

  test("a superadmin sees every order in the batch", async () => {
    expect((await passportOrdersInBatch("batch-1", null)).map((o) => o.id)).toEqual(["order-a", "order-b"]);
  });

  test("an empty scope matches nothing even for a batch that exists", async () => {
    expect(await passportOrdersInBatch("batch-1", [])).toEqual([]);
  });

  test("an unknown batch id matches nothing", async () => {
    expect(await passportOrdersInBatch("batch-nope", null)).toEqual([]);
  });
});

describe("createPassportBatch", () => {
  test("refuses a selection that reaches into another org", async () => {
    await expect(createPassportBatch(["order-a", "order-b"], ["org-1"], "apple-pear")).rejects.toThrow(
      "aren't yours to batch",
    );
    expect(batches.some((b) => b.name === "apple-pear")).toBe(false);
    expect(executed).toEqual([]);
  });

  test("refuses everything for an admin with no memberships", async () => {
    await expect(createPassportBatch(["order-a"], [], "apple-pear")).rejects.toThrow(
      "aren't yours to batch",
    );
  });

  test("refuses an empty selection", async () => {
    await expect(createPassportBatch([""], ["org-1"])).rejects.toThrow("Select at least one order");
  });

  test("batches the caller's own orders and moves them out of the old batch", async () => {
    const batch = await createPassportBatch(["order-a", "order-c"], ["org-1"], "apple-pear");
    expect(batch.name).toBe("apple-pear");
    expect(members.filter((m) => m.batchId === batch.id).map((m) => m.orderId)).toEqual([
      "order-a",
      "order-c",
    ]);
    expect(ordersIn("batch-1")).toEqual(["order-b"]);
    expect(ordersIn("batch-2")).toEqual([]);
  });

  test("a superadmin may batch across orgs", async () => {
    const batch = await createPassportBatch(["order-a", "order-b"], null, "apple-pear");
    expect(members.filter((m) => m.batchId === batch.id).map((m) => m.orderId)).toEqual([
      "order-a",
      "order-b",
    ]);
  });

  test("refuses a name already in use", async () => {
    await expect(createPassportBatch(["order-a"], ["org-1"], "glider-amber")).rejects.toThrow(
      "already exists",
    );
  });

  test("generates a name when none is given", async () => {
    const batch = await createPassportBatch(["order-a"], ["org-1"]);
    expect(batch.name).toMatch(/^[a-z]+-[a-z]+$/);
  });
});

describe("deletePassportBatch", () => {
  test("a scoped admin cannot delete a batch holding another org's orders", async () => {
    await expect(deletePassportBatch("batch-1", ["org-1"])).rejects.toThrow(
      "org you don't have access to",
    );
    expect(ordersIn("batch-1")).toEqual(["order-a", "order-b"]);
    expect(batches.some((b) => b.id === "batch-1")).toBe(true);
  });

  test("a scoped admin can delete a batch holding only their own orders", async () => {
    expect(await deletePassportBatch("batch-2", ["org-1"])).toEqual({
      name: "river-otter",
      released: 1,
    });
    expect(batches.some((b) => b.id === "batch-2")).toBe(false);
  });

  test("a superadmin can delete a mixed batch", async () => {
    expect(await deletePassportBatch("batch-1", null)).toEqual({
      name: "glider-amber",
      released: 2,
    });
    expect(batches.some((b) => b.id === "batch-1")).toBe(false);
  });

  test("an admin with no memberships can delete nothing", async () => {
    await expect(deletePassportBatch("batch-2", [])).rejects.toThrow("org you don't have access to");
  });

  test("deleting an unknown batch is a no-op, not a crash", async () => {
    expect(await deletePassportBatch("batch-nope", null)).toEqual({ name: "batch", released: 0 });
  });
});

describe("orgScopeFor", () => {
  test("a superadmin is unrestricted", async () => {
    expect(await orgScopeFor({ id: "who", role: "SUPERADMIN" })).toBeNull();
  });

  test("the local bypass identity is unrestricted", async () => {
    const previous = process.env.ADMIN_BYPASS;
    process.env.ADMIN_BYPASS = "true";
    try {
      expect(await orgScopeFor({ id: BYPASS_USER_ID, role: "ADMIN" })).toBeNull();
    } finally {
      if (previous === undefined) delete process.env.ADMIN_BYPASS;
      else process.env.ADMIN_BYPASS = previous;
    }
  });

  test("anyone else gets the orgs they are a member of", async () => {
    db.orgMember.findMany = async () => [{ orgId: "org-1" }, { orgId: "org-2" }];
    expect(await orgScopeFor({ id: "who", role: "ADMIN" })).toEqual(["org-1", "org-2"]);
  });

  test("an admin with no memberships gets an empty scope rather than null", async () => {
    db.orgMember.findMany = async () => [];
    expect(await orgScopeFor({ id: "who", role: "ADMIN" })).toEqual([]);
  });
});

describe("generateBatchName", () => {
  test("produces a two word name that is not already taken", async () => {
    const name = await generateBatchName();
    expect(name).toMatch(/^[a-z]+-[a-z]+$/);
    expect(batches.some((b) => b.name === name)).toBe(false);
  });

  test("falls back to a timestamp name when every candidate is taken", async () => {
    const realRandom = Math.random;
    Math.random = () => 0;
    try {
      const taken = ["apple-apple"];
      for (let attempt = 2; attempt <= 25; attempt++) taken.push(`apple-apple-${attempt}`);
      batches.push(...taken.map((name) => ({ id: `taken-${name}`, name, createdAt: new Date() })));
      const name = await generateBatchName();
      expect(name.startsWith("batch-")).toBe(true);
      expect(name).not.toBe(taken.at(-1));
    } finally {
      Math.random = realRandom;
    }
  });
});
