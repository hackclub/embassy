import { beforeEach, describe, expect, test } from "bun:test";
import { validate } from "../../../../tests/contracts/validate.mjs";
import {
  keyId,
  resetWorld,
  secret,
  signedRequest,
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

const ada = {
  id: "cm4user0001",
  slackId: "U0NAMED01",
  name: "Ada Real Name",
  displayName: "Countess",
  email: "ada@example.com",
  firstName: null,
  lastName: null,
  phoneNumber: null,
  birthdate: null,
  addressLine1: null,
  addressLine2: null,
  addressCity: null,
  addressState: null,
  addressPostal: null,
  addressCountry: null,
  createdAt: new Date("2026-11-02T09:00:00Z"),
  bannedAt: null,
  role: "PARTICIPANT",
  creditsBalance: 60,
  referralCode: null,
  _count: { projects: 2 },
};

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  resetStore();
  resetWorld();
  resetPruneForTests();
  world.users = [{ ...ada }];
});

async function json(response: Response) {
  return (await response.json()) as JsonBody;
}

describe("GET /users", () => {
  test("sorting by approved_hours refuses an unbounded match set", async () => {
    world.users = Array.from({ length: 20_001 }, (_, index) => ({
      ...ada,
      id: `cm4bulk${index}`,
    }));
    const response = await call(
      signedRequest({ path: `${base}/users`, query: "sort=approved_hours" }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { field: string } };
    expect(body.error.field).toBe("sort");
  });

  test("an admin gets no personal data and the columns are not selected", async () => {
    const response = await call(
      signedRequest({ path: `${base}/users`, query: "limit=5" }),
    );
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(validate("admin-api-v1#/$defs/userList", body)).toEqual([]);
    const text = JSON.stringify(body);
    expect(text).not.toContain("Ada Real Name");
    expect(text).not.toContain("ada@example.com");
    expect(text).not.toContain("Countess");
    expect(body.data[0]).toMatchObject({
      id: "cm4user0001",
      display_name: "ada",
      banned: false,
      projects: 2,
      balance: { amount: "60", unit: "stamps" },
      roles: ["participant"],
    });
    for (const select of world.userSelects) {
      expect(select).not.toHaveProperty("email");
      expect(select).not.toHaveProperty("name");
    }
  });

  test("a superadmin with pii gets the person pii and can search by email", async () => {
    const response = await call(
      signedRequest({
        path: `${base}/users`,
        query: "q=ada%40example.com",
        role: "superadmin",
        pii: true,
      }),
    );
    const body = await json(response);
    expect(validate("admin-api-v1#/$defs/userList", body)).toEqual([]);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.pii).toMatchObject({
      name: "Ada Real Name",
      email: "ada@example.com",
    });
  });

  test("searching by email finds nothing without pii", async () => {
    const response = await call(
      signedRequest({ path: `${base}/users`, query: "q=ada%40example.com" }),
    );
    expect((await json(response)).data).toEqual([]);
  });

  test("filters banned users, and flagged is not a status here", async () => {
    world.users = [
      { ...ada },
      { ...ada, id: "cm4banned1", bannedAt: new Date() },
    ];
    const banned = await json(
      await call(
        signedRequest({ path: `${base}/users`, query: "status=banned" }),
      ),
    );
    expect(banned.data.map((row) => row.id)).toEqual(["cm4banned1"]);
    const flagged = await call(
      signedRequest({ path: `${base}/users`, query: "status=flagged" }),
    );
    expect(flagged.status).toBe(400);
  });

  test("reviewers are refused and system may read", async () => {
    expect(
      (await call(signedRequest({ path: `${base}/users`, role: "reviewer" })))
        .status,
    ).toBe(403);
    expect(
      (
        await call(
          signedRequest({
            path: `${base}/users`,
            role: "system",
            actor: "system",
          }),
        )
      ).status,
    ).toBe(200);
  });
});

describe("GET /users/:id", () => {
  test("returns balance, ban history and the revert shortfall", async () => {
    world.creditTransactions = [
      {
        id: "t1",
        userId: ada.id,
        type: "EARNED",
        amount: 120,
        description: null,
      },
      {
        id: "t2",
        userId: ada.id,
        type: "ADJUSTED",
        amount: -20,
        description: null,
      },
      {
        id: "t3",
        userId: ada.id,
        type: "SPENT",
        amount: -40,
        description: null,
      },
    ];
    world.submissions = [
      { id: "s1", userId: ada.id, status: "ACCEPTED", creditsAwarded: 100 },
    ];
    world.auditRows = [
      {
        id: "a1",
        entityType: "User",
        entityId: ada.id,
        action: "USER_BANNED",
        actor: "cm4staff01",
        actorType: "ADMIN",
        beforeValue: null,
        afterValue: { reason: "fraud" },
        description: "Banned user: fraud",
        createdAt: new Date("2026-12-01T00:00:00Z"),
      },
      {
        id: "a2",
        entityType: "User",
        entityId: ada.id,
        action: "USER_UNBANNED",
        actor: "cm4staff01",
        actorType: "ADMIN",
        beforeValue: null,
        afterValue: null,
        description: "Lifted ban for ada@example.com",
        createdAt: new Date("2026-12-02T00:00:00Z"),
      },
    ];
    const response = await call(
      signedRequest({ path: `${base}/users/${ada.id}` }),
    );
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(validate("admin-api-v1#/$defs/userDetail", body)).toEqual([]);
    expect(body.balance).toEqual({
      earned: { amount: "120", unit: "stamps" },
      adjustments: { amount: "-20", unit: "stamps" },
      spent: { amount: "40", unit: "stamps" },
      reserved: { amount: "0", unit: "stamps" },
      available: { amount: "60", unit: "stamps" },
    });
    expect(body.revert_shortfall).toEqual({ amount: "40", unit: "stamps" });
    expect(body.bans).toHaveLength(1);
    expect(body.bans[0]).toMatchObject({
      reason: "fraud",
      lifted_at: "2026-12-02T00:00:00.000Z",
    });
    const text = JSON.stringify(body);
    expect(text).not.toContain("ada@example.com");
    expect(text).not.toContain("Ada Real Name");
  });

  test("an unknown user is 404", async () => {
    const response = await call(signedRequest({ path: `${base}/users/nope` }));
    expect(response.status).toBe(404);
  });
});

describe("GET /users/:id/ledger", () => {
  test("lists entries and attributes adjustments to the user in the note", async () => {
    world.creditTransactions = [
      {
        id: "t9",
        userId: ada.id,
        type: "ADJUSTED",
        amount: -20,
        description: "cm4staff0100000000000000: double-counted ship",
        submissionId: null,
        shopOrderId: null,
        createdAt: new Date("2026-12-12T18:00:00Z"),
      },
    ];
    world.users.push({ id: "cm4staff0100000000000000", slackId: "U0STAFF01" });
    const response = await call(
      signedRequest({ path: `${base}/users/${ada.id}/ledger` }),
    );
    const body = await json(response);
    expect(response.status).toBe(200);
    expect(body.data[0]).toMatchObject({
      kind: "adjusted",
      reason: "double-counted ship",
      by: { id: "cm4staff0100000000000000" },
    });
    expect(validate("admin-api-v1#/$defs/ledgerEntry", body.data[0])).toEqual(
      [],
    );
  });
});
