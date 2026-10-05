import { mock } from "bun:test";
import assert from "node:assert/strict";
import type { Role } from "../../generated/prisma/enums";

const ORG_A = "org-alpha";
const ORG_B = "org-beta";
const ORDER_ID = "order-1";

type Call = { model: string; op: string; args: Record<string, unknown> };

let role: Role;
let memberships: string[];
let calls: Call[];

function reset(nextRole: Role, nextMemberships: string[]) {
  role = nextRole;
  memberships = nextMemberships;
  calls = [];
}

const prisma = {
  orgMember: {
    findMany: async () => memberships.map((orgId) => ({ orgId })),
  },
  ySWS: { findMany: async () => [] },
  passportOrder: {
    findMany: async (args: Record<string, unknown>) => {
      calls.push({ model: "passportOrder", op: "findMany", args });
      return [];
    },
    findFirst: async (args: Record<string, unknown>) => {
      calls.push({ model: "passportOrder", op: "findFirst", args });
      return null;
    },
  },
};

mock.module("../../lib/prisma", () => ({ prisma }));
mock.module("../../lib/guards", () => ({
  requireAdminPage: async () => ({ id: "actor-1", role }),
  requireSuperadminPage: async () => ({ id: "actor-1", role }),
}));
mock.module("next/navigation", () => ({
  redirect: () => {
    throw new Error("REDIRECT");
  },
  notFound: () => {
    throw new Error("NOTFOUND");
  },
}));
mock.module("../../lib/recipient-token", () => ({
  revealRecipientToken: async () => null,
}));
mock.module("@/auth", () => ({ auth: async () => null }));
mock.module("../../app/(admin)/admin/orders/[id]/actions", () => ({
  createShipmentAction: async () => undefined,
  updateOrderDetailsAction: async () => undefined,
  updateOrderStateAction: async () => undefined,
}));

const listPage = await import("../../app/(admin)/admin/orders/page");
const detailPage = await import("../../app/(admin)/admin/orders/[id]/page");

async function renderListPage() {
  try {
    await listPage.default();
  } catch (error) {
    assert.ok(error instanceof Error);
  }
}

async function renderDetailPage() {
  try {
    await detailPage.default({ params: Promise.resolve({ id: ORDER_ID }) } as never);
  } catch (error) {
    assert.ok(error instanceof Error);
  }
}

function orderRead(op: "findMany" | "findFirst") {
  const read = calls.find((c) => c.model === "passportOrder" && c.op === op);
  assert.ok(read, `expected a passportOrder.${op} call`);
  return read.args;
}

async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

await check("an ADMIN lists only their own org's orders", async () => {
  reset("ADMIN", [ORG_A]);
  await renderListPage();
  const read = orderRead("findMany");
  assert.deepEqual(read.where, { orgId: { in: [ORG_A] } });
});

await check("an ADMIN in two orgs sees both and nothing else", async () => {
  reset("ADMIN", [ORG_A, ORG_B]);
  await renderListPage();
  assert.deepEqual(orderRead("findMany").where, { orgId: { in: [ORG_A, ORG_B] } });
});

await check("an ADMIN in no org sees no orders rather than every order", async () => {
  reset("ADMIN", []);
  await renderListPage();
  const read = orderRead("findMany");
  assert.deepEqual(read.where, { orgId: { in: [] } });
  assert.notDeepEqual(read.where, undefined);
});

await check("a SUPERADMIN is not restricted by org", async () => {
  reset("SUPERADMIN", []);
  await renderListPage();
  assert.deepEqual(orderRead("findMany").where, {});
});

await check("the order detail read is scoped to the actor's orgs and keeps the id", async () => {
  reset("ADMIN", [ORG_A]);
  await renderDetailPage();
  assert.deepEqual(orderRead("findFirst").where, { id: ORDER_ID, orgId: { in: [ORG_A] } });
});

await check("a SUPERADMIN detail read keeps the id and adds no org filter", async () => {
  reset("SUPERADMIN", []);
  await renderDetailPage();
  assert.deepEqual(orderRead("findFirst").where, { id: ORDER_ID });
});

await check("an ADMIN detail read never selects the recipient name", async () => {
  reset("ADMIN", [ORG_A]);
  await renderDetailPage();
  const include = orderRead("findFirst").include as Record<string, { select: Record<string, unknown> }>;
  assert.equal(include.user?.select.name, false);
  assert.equal(include.recipient?.select.name, false);
  assert.equal(include.recipients?.select.name, false);
});

await check("a SUPERADMIN detail read selects the recipient name", async () => {
  reset("SUPERADMIN", []);
  await renderDetailPage();
  const include = orderRead("findFirst").include as Record<string, { select: Record<string, unknown> }>;
  assert.equal(include.user?.select.name, true);
  assert.equal(include.recipient?.select.name, true);
  assert.equal(include.recipients?.select.name, true);
});

await check("an ADMIN list read never selects the recipient name", async () => {
  reset("ADMIN", [ORG_A]);
  await renderListPage();
  const select = orderRead("findMany").select as Record<string, unknown>;
  assert.equal(select.recipientName, false);
  assert.equal(select.recipientEmail, true);
});

await check("a SUPERADMIN list read selects the recipient name", async () => {
  reset("SUPERADMIN", []);
  await renderListPage();
  const select = orderRead("findMany").select as Record<string, unknown>;
  assert.equal(select.recipientName, true);
});

console.log("Admin surface checks passed");