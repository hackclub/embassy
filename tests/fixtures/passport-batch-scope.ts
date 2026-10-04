import { mock } from "bun:test";
import assert from "node:assert/strict";
import type { Role } from "../../generated/prisma/enums";

/**
 * Cross-org checks for the passport batch tools.
 *
 * `batchId` and the order ids are FormData, so every batch query has to carry
 * the org predicate itself. Before this was fixed, the actions gated on role
 * only and the queries joined OrderBatchPassport -> PassportOrder with no
 * `orgId` filter at all, which let an ADMIN who administers one org export any
 * org's recipient emails and drive its orders around the single-order
 * `requireOrderAccess` check.
 *
 * There is no database here, so this fixture emulates the one predicate that
 * matters. It does *not* re-implement the check — it reads the bound parameters
 * out of the SQL that `scopeFragment` produced and applies Postgres' semantics
 * to them, so the assertions below are about the real query text and the real
 * values. What this cannot prove is that Postgres parses the fragment the way
 * the emulation assumes; that needs a live DB and is called out in the report.
 */

const ORG_A = "org-alpha";
const ORG_B = "org-beta";

type Order = {
  id: string;
  orgId: string;
  recipientEmail: string;
  recipientName: string;
  currentState: string;
};

type OrderStateChange = { orderId: string; newState: string; actor: string };

let role: Role;
let memberships: string[];
let bypass: boolean;
let orders: Order[];
let batchMembers: Map<string, string[]>;
let batchNames: Map<string, string>;
let stateChanges: OrderStateChange[];
let audits: { action: string; actor: string; afterValue?: unknown }[];
let statements: string[];

function reset() {
  role = "ADMIN";
  memberships = [ORG_A];
  bypass = false;
  orders = [
    {
      id: "order-a1",
      orgId: ORG_A,
      recipientEmail: "alpha-one@example.test",
      recipientName: "Alpha One",
      currentState: "RECIPIENT_DETAILS_RECEIVED",
    },
    {
      id: "order-a2",
      orgId: ORG_A,
      recipientEmail: "alpha-two@example.test",
      recipientName: "Alpha Two",
      currentState: "RECIPIENT_DETAILS_RECEIVED",
    },
    {
      id: "order-b1",
      orgId: ORG_B,
      recipientEmail: "beta-one@example.test",
      recipientName: "Beta One",
      currentState: "RECIPIENT_DETAILS_RECEIVED",
    },
  ];
  batchNames = new Map([
    ["batch-a", "apple-orange"],
    ["batch-b", "berry-lemon"],
  ]);
  batchMembers = new Map([
    ["batch-a", ["order-a1", "order-a2"]],
    ["batch-b", ["order-b1"]],
  ]);
  stateChanges = [];
  audits = [];
  statements = [];
}

// --- a very small `$queryRaw` -----------------------------------------------

type Sql = { strings: string[]; values: unknown[] };

function isSql(value: unknown): value is Sql {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as Sql).strings) &&
    Array.isArray((value as Sql).values)
  );
}

/** Inline nested `Prisma.sql` fragments, renumbering their placeholders. */
function flatten(
  strings: readonly string[],
  values: readonly unknown[],
): { sql: string; values: unknown[] } {
  let sql = "";
  const bound: unknown[] = [];
  for (let i = 0; i < strings.length; i++) {
    sql += strings[i];
    if (i >= values.length) break;
    const value = values[i];
    if (isSql(value)) {
      const inner = flatten(value.strings, value.values);
      sql += inner.sql.replace(
        /\$(\d+)/g,
        (_, n: string) => `$${bound.length + Number(n)}`,
      );
      bound.push(...inner.values);
    } else {
      sql += `$${bound.length + 1}`;
      bound.push(value);
    }
  }
  return { sql, values: bound };
}

/**
 * Read the org scope back out of the SQL `scopeFragment` produced.
 *
 * Deliberately parses the fragment rather than taking `orgs` from the caller:
 * a test that reuses the same value it fed in proves nothing about whether the
 * query carries it.
 */
function scopeOf(sql: string, values: unknown[]) {
  const flag = sql.match(/\$(\d+)::boolean/);
  assert.ok(flag, `expected a boolean scope flag in: ${sql}`);
  const list = sql
    .slice(flag.index)
    .match(/= ANY\(\$(\d+)::text\[\]\)/);
  assert.ok(list, `expected an org list parameter in: ${sql}`);
  const unrestricted = values[Number(flag[1]) - 1] === true;
  const orgs = (values[Number(list[1]) - 1] as string[]) ?? [];
  return { unrestricted, orgs };
}

/** `NOT (...)` inverts the scope, which is how the delete guard finds foreigners. */
function scopeNegated(sql: string) {
  return /AND NOT \(/.test(sql);
}

function visible(orders: Order[], sql: string, values: unknown[]) {
  const { unrestricted, orgs } = scopeOf(sql, values);
  const pass = (o: Order) => unrestricted || orgs.includes(o.orgId);
  return scopeNegated(sql) ? orders.filter((o) => !pass(o)) : orders.filter(pass);
}

const prisma = {
  orgMember: {
    findMany: async () => memberships.map((orgId) => ({ orgId })),
  },
  $queryRaw: async (
    strings: TemplateStringsArray | readonly string[],
    ...rest: unknown[]
  ) => {
    const { sql, values } = flatten(strings as readonly string[], rest);
    statements.push(sql);

    if (sql.includes('SELECT "id" FROM "PassportOrder"')) {
      // createPassportBatch: the ids being asked about, then the scope.
      const asked = values[0] as string[];
      return visible(
        orders.filter((o) => asked.includes(o.id)),
        sql,
        values,
      ).map((o) => ({ id: o.id }));
    }

    if (sql.includes('INSERT INTO "OrderBatch"')) {
      const name = values[0] as string;
      const id = `batch-new-${batchNames.size}`;
      batchNames.set(id, name);
      batchMembers.set(id, []);
      return [{ id, name }];
    }

    if (sql.includes('SELECT "name" FROM "OrderBatch"')) {
      const byName = sql.includes('WHERE "name" =');
      const key = values[0] as string;
      const hit = byName
        ? [...batchNames].find(([, n]) => n === key)
        : batchNames.has(key)
          ? [key, batchNames.get(key)!]
          : undefined;
      return hit ? [{ name: hit[1] }] : [];
    }

    if (
      sql.includes('SELECT p."id", p."recipientName"') ||
      (sql.includes('FROM "OrderBatchPassport"') &&
        sql.includes('SELECT p."id" FROM'))
    ) {
      const batchId = values[0] as string;
      const ids = batchMembers.get(batchId) ?? [];
      const rows = orders.filter((o) => ids.includes(o.id));
      const scoped = visible(rows, sql, values);
      if (sql.includes('SELECT p."id" FROM')) return scoped.map((o) => ({ id: o.id }));
      return scoped.map((o) => ({
        id: o.id,
        recipientName: o.recipientName,
        recipientEmail: o.recipientEmail,
        currentState: o.currentState,
      }));
    }

    if (sql.includes("INSERT INTO \"OrderBatchPassport\"")) {
      return 1;
    }

    throw new Error(`unhandled query: ${sql}`);
  },
  $executeRaw: async (
    strings: TemplateStringsArray | readonly string[],
    ...rest: unknown[]
  ) => {
    const { sql, values } = flatten(strings as readonly string[], rest);
    statements.push(sql);
    if (/INSERT INTO "OrderBatchPassport"/.test(sql)) {
      batchMembers.set(values[0] as string, values[1] as string[]);
      return (values[1] as string[]).length;
    }
    if (/DELETE FROM "OrderBatchPassport"\s+WHERE "orderId"/.test(sql)) {
      const ids = new Set(values[0] as string[]);
      for (const [batchId, members] of batchMembers) {
        batchMembers.set(
          batchId,
          members.filter((m) => !ids.has(m)),
        );
      }
      return 1;
    }
    if (/DELETE FROM "OrderBatchPassport"\s+WHERE "batchId"/.test(sql)) {
      const released = (batchMembers.get(values[0] as string) ?? []).length;
      batchMembers.delete(values[0] as string);
      return released;
    }
    if (/DELETE FROM "OrderBatch"\s+WHERE "id"/.test(sql)) {
      batchNames.delete(values[0] as string);
      batchMembers.delete(values[0] as string);
      return 1;
    }
    throw new Error(`unhandled statement: ${sql}`);
  },
};

const RANK: Role[] = ["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"];

mock.module("../../lib/prisma", () => ({ prisma }));
mock.module("../../lib/bypass", () => ({
  isBypassUser: () => bypass,
  isAuthBypassEnabled: () => false,
  bypassRole: () => "PARTICIPANT",
  BYPASS_USER: { id: "bypass", name: "Dev Admin", email: "dev@localhost", image: null },
}));
mock.module("../../lib/org", () => ({
  getCurrentUserWithRole: async () => ({ id: "actor-1", role }),
  hasRole: (actual: Role, required: Role) => RANK.indexOf(actual) >= RANK.indexOf(required),
  // Mirrors lib/org.ts: identity data is SUPERADMIN-only, narrower than ADMIN.
  hasPIIAccess: (actual: Role) => RANK.indexOf(actual) >= RANK.indexOf("SUPERADMIN"),
  isOrgMember: async (userId: string, orgId: string) => memberships.includes(orgId),
  ROLE_RANK: { PARTICIPANT: 0, ORGANIZER: 1, ADMIN: 2, SUPERADMIN: 3 },
}));
mock.module("../../lib/audit", () => ({
  auditLog: async (params: { action: string; actor: string; afterValue?: unknown }) => {
    audits.push(params);
  },
  auditLogSafe: async () => {},
}));
mock.module("../../lib/services/order.service", () => ({
  updateOrderState: async (input: { orderId: string; newState: string; actor: string }) => {
    stateChanges.push(input);
    const order = orders.find((o) => o.id === input.orderId);
    if (order) order.currentState = input.newState;
    return { previousState: "x", newState: input.newState };
  },
  InvalidOrderTransitionError: class InvalidOrderTransitionError extends Error {},
}));
mock.module("next/cache", () => ({ revalidatePath: () => {} }));
mock.module("next/navigation", () => ({
  redirect: () => {
    throw new Error("redirect");
  },
}));

const {
  createPassportBatchAction,
  deletePassportBatchAction,
  updateBatchStateAction,
  exportBatchEmailsAction,
} = await import("../../app/actions/passport-batches");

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
    failures.push(`${name}: ${error}`);
  }
}

const batch = { batchId: "batch-b" };

// --- the finding ------------------------------------------------------------

await check("an org-A admin cannot export an org-B batch's emails", async () => {
  const result = await exportBatchEmailsAction(undefined, form(batch));
  assert.ok(result.error, "expected a refusal");
  assert.equal(result.csv, undefined, "a CSV left the app");
  // An out-of-scope batch must be indistinguishable from an empty one.
  assert.ok(!/beta-one@example\.test/.test(JSON.stringify(result)));
  assert.deepEqual(audits, [], "a denied export was logged as if it happened");
});

await check("an org-A admin cannot move an org-B batch's orders", async () => {
  const result = await updateBatchStateAction(
    undefined,
    form({ ...batch, currentState: "SHIPPING" }),
  );
  assert.ok(result?.error);
  assert.deepEqual(stateChanges, [], "a foreign order was transitioned");
  assert.equal(
    orders.find((o) => o.id === "order-b1")!.currentState,
    "RECIPIENT_DETAILS_RECEIVED",
  );
});

await check("an org-A admin cannot delete an org-B batch", async () => {
  const result = await deletePassportBatchAction(undefined, form(batch));
  assert.ok(result?.error);
  assert.ok(batchNames.has("batch-b"), "the batch was deleted anyway");
  assert.deepEqual(batchMembers.get("batch-b"), ["order-b1"]);
});

await check("an org-A admin cannot re-bucket an org-B order", async () => {
  const batchesBefore = batchNames.size;
  const result = await createPassportBatchAction(
    undefined,
    form({ orderId: ["order-a1", "order-b1"], batchName: "stolen" }),
  );
  assert.ok(result?.error);
  assert.equal(batchNames.size, batchesBefore, "a batch was created anyway");
  assert.deepEqual(batchMembers.get("batch-a"), ["order-a1", "order-a2"]);
  assert.deepEqual(batchMembers.get("batch-b"), ["order-b1"]);
});

await check("an admin with no orgs is scoped to nothing", async () => {
  memberships = [];
  const result = await exportBatchEmailsAction(undefined, form({ batchId: "batch-a" }));
  assert.ok(result?.error);
  assert.equal(result.csv, undefined);
  assert.deepEqual(audits, []);
});

// --- the happy path is unchanged -------------------------------------------

await check("an org-A admin still works on their own batch", async () => {
  const exported = await exportBatchEmailsAction(undefined, form({ batchId: "batch-a" }));
  assert.ok(exported.csv, JSON.stringify(exported));
  assert.ok(exported.csv!.includes("alpha-one@example.test"));
  assert.ok(!exported.csv!.includes("alpha-one@example.test,Alpha One"), "ADMIN saw the legal name");
  assert.equal(audits.length, 1);
  assert.equal(audits[0]!.action, "ORDER_BATCH_EMAILS_EXPORTED");
  assert.equal(audits[0]!.actor, "actor-1");
  assert.deepEqual(audits[0]!.afterValue, { rowCount: 2, includedRecipientNames: false });

  const moved = await updateBatchStateAction(
    undefined,
    form({ batchId: "batch-a", currentState: "SHIPPING" }),
  );
  assert.ok(moved?.ok, JSON.stringify(moved));
  assert.deepEqual(
    stateChanges.map((s) => s.orderId).sort(),
    ["order-a1", "order-a2"],
  );

  const created = await createPassportBatchAction(
    undefined,
    form({ orderId: ["order-a1"], batchName: "apple-orange-2" }),
  );
  assert.ok(created?.ok, JSON.stringify(created));
  // A batch is one pile: re-filing moves the order, it does not delete the old
  // batch, and order-a2 is still in it.
  assert.deepEqual(batchMembers.get("batch-a"), ["order-a2"]);
  assert.equal(
    [...batchNames.values()].filter((n) => n === "apple-orange-2").length,
    1,
  );
  const deleted = await deletePassportBatchAction(undefined, form({ batchId: "batch-a" }));
  assert.ok(deleted?.ok, JSON.stringify(deleted));
  assert.ok(!batchNames.has("batch-a"));
});

// --- SUPERADMIN keeps unrestricted reach -----------------------------------

await check("a superadmin still reaches every org", async () => {
  role = "SUPERADMIN";
  const exported = await exportBatchEmailsAction(undefined, form(batch));
  assert.ok(exported.csv, JSON.stringify(exported));
  assert.ok(exported.csv!.includes("beta-one@example.test"));
  // SUPERADMIN is the only tier that sees the legal name column.
  assert.ok(exported.csv!.includes("beta-one@example.test,Beta One"));
  assert.deepEqual(audits[0]!.afterValue, { rowCount: 1, includedRecipientNames: true });

  const moved = await updateBatchStateAction(
    undefined,
    form({ ...batch, currentState: "DELIVERED" }),
  );
  assert.ok(moved?.ok, JSON.stringify(moved));
  assert.deepEqual(stateChanges.map((s) => s.orderId), ["order-b1"]);

  const deleted = await deletePassportBatchAction(undefined, form(batch));
  assert.ok(deleted?.ok, JSON.stringify(deleted));
});

await check("the auth-bypass identity keeps unrestricted reach", async () => {
  bypass = true;
  const exported = await exportBatchEmailsAction(undefined, form(batch));
  assert.ok(exported.csv, JSON.stringify(exported));
  assert.ok(exported.csv!.includes("beta-one@example.test"));
});

await check("only a superadmin may still cancel a batch", async () => {
  const denied = await updateBatchStateAction(
    undefined,
    form({ batchId: "batch-a", currentState: "CANCELLED" }),
  );
  assert.ok(denied?.error);
  assert.deepEqual(stateChanges, []);
  role = "SUPERADMIN";
  const allowed = await updateBatchStateAction(
    undefined,
    form({ batchId: "batch-a", currentState: "CANCELLED" }),
  );
  assert.ok(allowed?.ok, JSON.stringify(allowed));
});

// --- the predicate itself ---------------------------------------------------

await check("every scoped query binds the org ids instead of inlining them", async () => {
  // A string-built fragment would put an org id in the SQL text; this asserts
  // it never does, for either a scoped or an unrestricted caller.
  reset();
  await exportBatchEmailsAction(undefined, form({ batchId: "batch-a" }));
  role = "SUPERADMIN";
  await exportBatchEmailsAction(undefined, form({ batchId: "batch-b" }));
  const scoped = statements.filter((s) => s.includes("::boolean"));
  assert.ok(scoped.length >= 2, "no scoped query was issued");
  for (const sql of scoped) {
    scopeOf(sql, []);
    assert.ok(
      !sql.includes(ORG_A) && !sql.includes(ORG_B),
      `an org id was inlined into SQL: ${sql}`,
    );
  }
});

if (failures.length) throw new Error(failures.join("\n"));
console.log("Passport batch org-scope checks passed");