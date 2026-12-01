import { mock } from "bun:test";
import assert from "node:assert/strict";
import type { OrderStatus, OrderTransition, Role } from "../../generated/prisma/enums";

type Order = {
  id: string;
  orgId: string;
  yswsId: string;
  currentState: OrderTransition;
  status: OrderStatus;
  recipientName: string;
  recipientEmail: string;
};
type Query = { where: Partial<Order>; data: Partial<Order> };
let order: Order;
let events: unknown[];
let created: unknown[];
let access: { yswsId: string; orgId: string } | null;
let role: Role;
let accessCalls: string[][];
let emails: number;
let tokens: number;
let transactions: number;
let failEvent: boolean;
let raceState: OrderTransition | undefined;

function reset() {
  order = { id: "order-1", orgId: "org-verified", yswsId: "ysws-1", currentState: "AWAITING_RECIPIENT_DETAILS", status: "PENDING", recipientName: "Old Name", recipientEmail: "old@example.test" };
  events = [];
  created = [];
  access = { yswsId: "ysws-1", orgId: "org-verified" };
  role = "ORGANIZER";
  accessCalls = [];
  emails = tokens = transactions = 0;
  failEvent = false;
  raceState = undefined;
}
const passportOrder = {
  findUnique: async () => ({ ...order }),
  create: async ({ data }: { data: unknown }) => { created.push(data); return { id: "new-order" }; },
  update: async ({ data }: Query) => { Object.assign(order, data); return { ...order }; },
  updateMany: async ({ where, data }: Query) => {
    if (raceState) { order.currentState = raceState; raceState = undefined; }
    const matches = Object.entries(where).every(([key, value]) => order[key as keyof Order] === value);
    if (!matches) return { count: 0 };
    Object.assign(order, data);
    return { count: 1 };
  },
};
const orderEvent = {
  create: async ({ data }: { data: unknown }) => {
    if (failEvent) throw new Error("event unavailable");
    events.push(data);
    return data;
  },
};
const prisma = {
  orgMember: { findFirst: async () => ({ orgId: "org-membership" }) },
  ySWS: { findFirst: async () => ({ id: "ysws-1" }) },
  user: { findUnique: async () => null },
  organizerYSWSMembership: { findFirst: async () => ({ id: "legacy-membership" }) },
  passportOrder,
  orderEvent,
  $transaction: async <T>(fn: (tx: { passportOrder: typeof passportOrder; orderEvent: typeof orderEvent }) => Promise<T>) => {
    transactions++;
    const snapshot = { ...order };
    const oldEvents = [...events];
    try { return await fn({ passportOrder, orderEvent }); }
    catch (error) { order = snapshot; events = oldEvents; throw error; }
  },
};

mock.module("../../lib/prisma", () => ({ prisma }));
mock.module("../../lib/org", () => ({
  getCurrentUser: async () => ({ id: "actor-1" }),
  getCurrentUserWithRole: async () => ({ id: "actor-1", role }),
  hasRole: (actual: Role, required: Role) => ["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"].indexOf(actual) >= ["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"].indexOf(required),
  hasPIIAccess: (actual: Role) => actual === "SUPERADMIN",
  generateApiKeyWithExpiry: async () => { throw new Error("Not used"); },
}));
mock.module("../../lib/ysws-context", () => ({ verifyYSWSAccess: async (...args: string[]) => { accessCalls.push(args); return access; } }));
mock.module("../../lib/audit", () => ({ auditLog: async () => {} }));
mock.module("../../lib/rate-limit", () => ({
  rateLimitIdentifier: async () => ({ allowed: true, remaining: 99, resetTime: Date.now(), totalRequests: 0 }),
  rateLimit: async () => ({ allowed: true, remaining: 99, resetTime: Date.now(), totalRequests: 0 }),
  getRateLimitHeaders: () => ({}),
  createRateLimitResponse: () => new Response("Rate limit exceeded", { status: 429 }),
  RATE_LIMITS: { submit: {}, journal: {}, shopBuy: {}, adminWrite: {}, keyRotation: {} },
}));
mock.module("../../lib/services/email.service", () => ({ deliverOrderEmail: async () => { emails++; } }));
mock.module("../../lib/recipient-token", () => ({
  newRecipientToken: async () => ({ raw: "test-token" }),
  storeRecipientToken: async () => { tokens++; },
}));
mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: <T,>(fn: T) => fn,
  unstable_noStore: () => {},
}));
mock.module("next/navigation", () => ({ redirect: () => { throw new Error("redirect"); } }));

const { createOrderAction, issuePassportAction, submitRecipientDetailsAction, regenerateTrackingTokenAction } = await import("../../app/actions/org");
const { updateOrderState, InvalidOrderTransitionError } = await import("../../lib/services/order.service");
function form(yswsId?: string) {
  const data = new FormData();
  data.set("recipientName", "New Name");
  data.set("recipientEmail", "new@example.test");
  data.set("orderId", "order-1");
  if (yswsId) data.set("yswsId", yswsId);
  return data;
}
const failures: string[] = [];
async function check(name: string, run: () => Promise<void>) {
  reset();
  try { await run(); }
  catch (error) { failures.push(`${name}: ${error}`); }
}

for (const [name, action] of [["create", createOrderAction], ["issue", issuePassportAction]] as const) {
  await check(`${name} rejects inaccessible fallback YSWS`, async () => {
    access = null;
    assert.ok((await action(undefined, form()))?.error);
    assert.equal(created.length, 0);
    assert.equal(tokens, 0);
    assert.equal(emails, 0);
    assert.deepEqual(accessCalls, [["actor-1", "ysws-1"]]);
  });
  await check(`${name} uses verified org for fallback`, async () => {
    assert.ok((await action(undefined, form()))?.ok);
    assert.deepEqual(accessCalls, [["actor-1", "ysws-1"]]);
    assert.equal((created[0] as { orgId: string }).orgId, "org-verified");
    assert.equal((created[0] as { yswsId: string }).yswsId, "ysws-1");
  });
}
await check("create rejects inaccessible explicit YSWS", async () => {
  access = null;
  assert.ok((await createOrderAction(undefined, form("ysws-explicit")))?.error);
  assert.equal(created.length, 0);
  assert.deepEqual(accessCalls, [["actor-1", "ysws-explicit"]]);
});
await check("create uses verified explicit org", async () => {
  access = { yswsId: "ysws-explicit", orgId: "org-explicit" };
  assert.ok((await createOrderAction(undefined, form("ysws-explicit")))?.ok);
  assert.equal((created[0] as { orgId: string }).orgId, "org-explicit");
});
for (const [name, action] of [["details", submitRecipientDetailsAction], ["token", regenerateTrackingTokenAction]] as const) {
  for (const deniedRole of ["ORGANIZER", "ADMIN", "SUPERADMIN"] as const) {
    await check(`${name} obeys access denial for ${deniedRole}`, async () => {
      access = null;
      role = deniedRole;
      assert.ok((await action(undefined, form()))?.error);
      assert.equal(order.recipientName, "Old Name");
      assert.equal(events.length, 0);
      assert.equal(emails, 0);
      assert.equal(tokens, 0);
      assert.deepEqual(accessCalls, [["actor-1", "ysws-1"]]);
    });
  }
  await check(`${name} rejects participants before any access lookup`, async () => {
    access = { yswsId: "ysws-1", orgId: order.orgId };
    role = "PARTICIPANT";
    accessCalls.length = 0;
    assert.ok((await action(undefined, form()))?.error);
    assert.equal(accessCalls.length, 0);
    assert.equal(tokens, 0);
    role = "ORGANIZER";
  });
  await check(`${name} rejects an inconsistent order org`, async () => {
    order.orgId = "other-org";
    assert.ok((await action(undefined, form()))?.error);
    assert.equal(tokens, 0);
    assert.equal(events.length, 0);
  });
  await check(`${name} rejects a non-string order ID`, async () => {
    const data = form();
    data.set("orderId", new Blob(["order-1"]), "order.txt");
    assert.ok((await action(undefined, data))?.error);
    assert.equal(tokens, 0);
    assert.equal(events.length, 0);
  });
}
for (const state of ["RECIPIENT_DETAILS_RECEIVED", "DRAFTING", "DELIVERED", "CANCELLED", "ERROR"] as const) {
  await check(`details cannot reset ${state}`, async () => {
    order.currentState = state;
    assert.ok((await submitRecipientDetailsAction(undefined, form()))?.error);
    assert.equal(order.currentState, state);
    assert.equal(order.recipientName, "Old Name");
    assert.equal(events.length, 0);
    assert.equal(emails, 0);
  });
}
await check("details atomically commits matching state and event", async () => {
  assert.ok((await submitRecipientDetailsAction(undefined, form()))?.ok);
  assert.equal(transactions, 1);
  assert.equal(order.currentState, "RECIPIENT_DETAILS_RECEIVED");
  assert.equal(order.status, "CONFIRMED");
  assert.equal(order.recipientName, "New Name");
  assert.equal(events.length, 1);
  assert.equal((events[0] as { status: string }).status, "CONFIRMED");
  assert.equal(emails, 1);
});
await check("details does not overwrite a concurrent transition", async () => {
  raceState = "CANCELLED";
  assert.ok((await submitRecipientDetailsAction(undefined, form()))?.error);
  assert.equal(order.recipientName, "Old Name");
  assert.equal(events.length, 0);
  assert.equal(emails, 0);
});
await check("details rolls back on event failure", async () => {
  failEvent = true;
  await assert.rejects(submitRecipientDetailsAction(undefined, form()), /event unavailable/);
  assert.equal(order.currentState, "AWAITING_RECIPIENT_DETAILS");
  assert.equal(order.recipientName, "Old Name");
  assert.equal(emails, 0);
});
await check("tracking rotation accepts verified access", async () => {
  assert.ok((await regenerateTrackingTokenAction(undefined, form()))?.ok);
  assert.equal(tokens, 1);
  assert.deepEqual(accessCalls, [["actor-1", "ysws-1"]]);
});
const transition = { orderId: "order-1", newState: "RECIPIENT_DETAILS_RECEIVED", status: "CONFIRMED", actor: "actor-1", actorType: "ADMIN" } as const;
await check("shared transition commits state and event together", async () => {
  assert.deepEqual(await updateOrderState(transition), { previousState: "AWAITING_RECIPIENT_DETAILS", newState: "RECIPIENT_DETAILS_RECEIVED" });
  assert.equal(transactions, 1);
  assert.equal(order.status, "CONFIRMED");
  assert.equal(events.length, 1);
  assert.equal((events[0] as { previousState: string }).previousState, "AWAITING_RECIPIENT_DETAILS");
});
await check("shared transition rejects stale state", async () => {
  raceState = "DELIVERED";
  await assert.rejects(updateOrderState(transition));
  assert.equal(events.length, 0);
});
await check("shared transition rolls back on event failure", async () => {
  failEvent = true;
  await assert.rejects(updateOrderState(transition), /event unavailable/);
  assert.equal(order.currentState, "AWAITING_RECIPIENT_DETAILS");
  assert.equal(order.status, "PENDING");
});
await check("shared transition still rejects invalid transitions", async () => {
  order.currentState = "DELIVERED";
  await assert.rejects(updateOrderState(transition), InvalidOrderTransitionError);
  assert.equal(events.length, 0);
});
if (failures.length) throw new Error(failures.join("\n"));
console.log("Security checks passed");
