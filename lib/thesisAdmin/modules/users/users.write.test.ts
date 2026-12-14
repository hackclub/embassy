import { beforeEach, describe, expect, test } from "bun:test";
import { validate } from "../../../../tests/contracts/validate.mjs";
import {
  keyId,
  resetWorld,
  secret,
  signedRequest,
  store,
  world,
} from "../../../../tests/thesisAdminPeopleKit";
import { resetStore } from "../../../../tests/thesisAdminKit";

const { handleThesisRequest } = await import("../../dispatch");
const { adminModules } = await import("../index");
const { resetPruneForTests } = await import("../../prune");

type Row = Record<string, unknown>;
type JsonBody = Row & {
  data: Row[];
  bans: Row[];
  adjustment: Row;
  balance: Row;
};

const base = "/api/thesis/v1";
const call = (request: Request) => handleThesisRequest(request, adminModules);
const staffId = "cm4staff0100000000000000";
const targetId = "cm4user000100000000000000";

const person = (id: string, slackId: string, extra: object = {}) => ({
  id,
  slackId,
  name: "Hidden Name",
  displayName: "Hidden",
  email: `${id}@example.com`,
  createdAt: new Date("2026-11-02T09:00:00Z"),
  bannedAt: null,
  role: "PARTICIPANT",
  creditsBalance: 80,
  referralCode: null,
  _count: { projects: 0 },
  ...extra,
});

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  resetWorld();
  resetPruneForTests();
  store.users = [
    { id: staffId, slackId: "U0STAFF01", email: "boss@example.com" },
  ];
  world.users = [
    person(staffId, "U0STAFF01", { role: "ADMIN" }),
    person(targetId, "U0TARGET01"),
  ];
});

const actorFields = { actor: "boss@example.com", actorSlackId: "U0STAFF01" };
const mutate = (
  path: string,
  body: unknown,
  options: Record<string, unknown> = {},
) =>
  call(
    signedRequest({
      method: "POST",
      path: `${base}${path}`,
      body,
      idempotencyKey: `idem-${Math.random().toString(36).slice(2, 12)}`,
      ...actorFields,
      ...options,
    }),
  );
const errorCode = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code;

describe("POST /users/:id/ban", () => {
  test("is superadmin only", async () => {
    const response = await mutate(`/users/${targetId}/ban`, {
      reason: "fraud",
    });
    expect(response.status).toBe(403);
  });

  test("bans, zeroes the balance and is attributed to the thesis actor", async () => {
    const response = await mutate(
      `/users/${targetId}/ban`,
      { reason: "fraud ring" },
      { role: "superadmin" },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: { banned: boolean } };
    expect(body.user.banned).toBe(true);
    expect(JSON.stringify(body)).not.toContain("Hidden Name");
    const target = world.users.find((row) => row.id === targetId);
    expect(target?.bannedById).toBe(staffId);
    expect(target?.creditsBalance).toBe(0);
    const audit = store.audits.find((row) => row.action === "USER_BANNED");
    expect(audit).toMatchObject({ actorType: "API", actor: staffId });
    expect(audit?.afterValue).toMatchObject({
      via: "thesis",
      reason: "fraud ring",
    });
  });

  test("refuses self, repeat, superadmin targets, expiry and unknown users", async () => {
    const asSuper = { role: "superadmin" };
    const own = await mutate(
      `/users/${staffId}/ban`,
      { reason: "oops" },
      asSuper,
    );
    expect([own.status, await errorCode(own)]).toEqual([409, "conflict"]);

    world.users.push(
      person("cm4other0000000000000000", "U0OTHER01", { role: "SUPERADMIN" }),
    );
    const owner = await mutate(
      "/users/cm4other0000000000000000/ban",
      { reason: "not allowed" },
      asSuper,
    );
    expect(owner.status).toBe(409);

    const expiring = await mutate(
      `/users/${targetId}/ban`,
      { reason: "fraud", expires_at: "2027-01-01T00:00:00Z" },
      asSuper,
    );
    expect(expiring.status).toBe(400);

    const missing = await mutate(
      "/users/nobody/ban",
      { reason: "fraud" },
      asSuper,
    );
    expect(missing.status).toBe(404);

    await mutate(`/users/${targetId}/ban`, { reason: "first" }, asSuper);
    const again = await mutate(
      `/users/${targetId}/ban`,
      { reason: "again" },
      asSuper,
    );
    expect(again.status).toBe(409);
  });
});

describe("POST /users/:id/unban", () => {
  test("lifts a ban and refuses a user who is not banned", async () => {
    const asSuper = { role: "superadmin" };
    const notBanned = await mutate(`/users/${targetId}/unban`, {}, asSuper);
    expect(notBanned.status).toBe(409);
    await mutate(`/users/${targetId}/ban`, { reason: "fraud" }, asSuper);
    const lifted = await mutate(`/users/${targetId}/unban`, {}, asSuper);
    expect(lifted.status).toBe(200);
    expect(
      ((await lifted.json()) as { user: { banned: boolean } }).user.banned,
    ).toBe(false);
    expect(store.audits.some((row) => row.action === "USER_UNBANNED")).toBe(
      true,
    );
    expect((await mutate(`/users/${targetId}/unban`, {})).status).toBe(403);
  });
});

describe("POST /users/:id/balance", () => {
  const adjust = (
    amount: string,
    options: Record<string, unknown> = {},
    id = targetId,
  ) =>
    mutate(
      `/users/${id}/balance`,
      { amount, reason: "double-counted ship", kind: "correction" },
      options,
    );

  test("adjusts, records who did it and matches the contract", async () => {
    const response = await adjust("-20");
    expect(response.status).toBe(201);
    const body = (await response.json()) as JsonBody;
    expect(validate("admin-api-v1#/$defs/balanceAdjusted", body)).toEqual([]);
    expect(body.adjustment).toMatchObject({
      amount: { amount: "-20", unit: "stamps" },
      kind: "adjusted",
      reason: "double-counted ship",
      by: { id: staffId },
    });
    expect(body.balance.available).toEqual({ amount: "60", unit: "stamps" });
    const audit = store.audits.find((row) => row.action === "CREDITS_ADJUSTED");
    expect(audit?.afterValue).toMatchObject({
      amount: -20,
      kind: "correction",
      via: "thesis",
    });
  });

  test("may take a balance negative", async () => {
    const response = await adjust("-500");
    expect(response.status).toBe(201);
    expect(world.users.find((row) => row.id === targetId)?.creditsBalance).toBe(
      -420,
    );
  });

  test("rejects zero, over the cap, decimals and unknown users", async () => {
    expect((await adjust("0")).status).toBe(400);
    expect((await adjust("100001")).status).toBe(400);
    expect((await adjust("1.5")).status).toBe(400);
    expect((await adjust("5", {}, "nobody")).status).toBe(404);
  });

  test("an admin cannot adjust their own balance, a superadmin can", async () => {
    const refused = await adjust("5", {}, staffId);
    expect([refused.status, await errorCode(refused)]).toEqual([
      409,
      "conflict",
    ]);
    expect((await adjust("5", { role: "superadmin" }, staffId)).status).toBe(
      201,
    );
  });

  test("a failing balance read after the commit still answers and a retry adjusts once", async () => {
    world.ledgerSummaryDown = true;
    const send = () =>
      call(
        signedRequest({
          method: "POST",
          path: `${base}/users/${targetId}/balance`,
          body: { amount: "500", reason: "bonus for help", kind: "manual" },
          idempotencyKey: "idem-balance-blip",
          ...actorFields,
        }),
      );
    const first = await send();
    expect(first.status).toBe(201);
    const body = (await first.json()) as JsonBody;
    expect(body.adjustment).toMatchObject({
      id: "tx1",
      amount: { amount: "500", unit: "stamps" },
    });
    expect(body.balance.available).toEqual({ amount: "580", unit: "stamps" });
    world.ledgerSummaryDown = false;
    const retry = await send();
    expect(retry.headers.get("idempotent-replayed")).toBe("true");
    expect(world.creditTransactions).toHaveLength(1);
    expect(world.users.find((row) => row.id === targetId)?.creditsBalance).toBe(
      580,
    );
  });

  test("a replay with the same key adjusts once", async () => {
    const send = () =>
      call(
        signedRequest({
          method: "POST",
          path: `${base}/users/${targetId}/balance`,
          body: { amount: "10", reason: "bonus for help", kind: "manual" },
          idempotencyKey: "idem-balance-replay",
          ...actorFields,
        }),
      );
    const first = await send();
    const second = await send();
    expect(first.status).toBe(201);
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    expect(world.creditTransactions).toHaveLength(1);
    expect(world.users.find((row) => row.id === targetId)?.creditsBalance).toBe(
      90,
    );
  });
});
