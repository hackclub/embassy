import { beforeEach, describe, expect, test } from "bun:test";
import {
  fakeRedis,
  keyId,
  resetWorld,
  secret,
  signedRequest,
  store,
  world,
} from "../../../tests/thesisAdminPeopleKit";
import { resetStore } from "../../../tests/thesisAdminKit";

const { handleThesisRequest } = await import("../dispatch");
const { adminModules } = await import("./index");
const { resetPruneForTests } = await import("../prune");

const { redis } = await import("@/lib/redis");
Object.assign(redis, {
  get: fakeRedis.get,
  set: fakeRedis.set,
  ttl: fakeRedis.ttl,
});

const base = "/api/thesis/v1";
const call = (request: Request) => handleThesisRequest(request, adminModules);
const staffId = "cm4staff0100000000000000";
const otherId = "cm4other0100000000000000";

const user = (id: string, slackId: string, role = "PARTICIPANT") => ({
  id,
  slackId,
  email: `${id}@example.com`,
  name: "Hidden Name",
  createdAt: new Date("2026-11-02T09:00:00Z"),
  role,
});

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret}`;
  process.env.MASS_SIGNOUT_ALLOWED_EMAIL = "boss@example.com";
  resetStore();
  resetWorld();
  resetPruneForTests();
  fakeRedis.value = null;
  store.users = [
    { id: staffId, slackId: "U0STAFF01", email: "boss@example.com" },
  ];
  world.users = [
    user(staffId, "U0STAFF01", "SUPERADMIN"),
    user(otherId, "U0OTHER01", "ADMIN"),
  ];
});

const actorFields = { actor: "boss@example.com", actorSlackId: "U0STAFF01" };
const send = (
  method: string,
  path: string,
  body?: unknown,
  options: Record<string, unknown> = {},
) =>
  call(
    signedRequest({
      method,
      path: `${base}${path}`,
      body,
      idempotencyKey: `idem-${Math.random().toString(36).slice(2, 12)}`,
      role: "superadmin",
      ...actorFields,
      ...options,
    }),
  );

describe("team", () => {
  test("is superadmin only", async () => {
    expect(
      (await send("GET", "/team", undefined, { role: "admin" })).status,
    ).toBe(403);
    const response = await send("GET", "/team");
    const body = (await response.json()) as {
      members: { id: string; role: string }[];
    };
    expect(body.members.map((member) => member.role).sort()).toEqual([
      "admin",
      "superadmin",
    ]);
    expect(JSON.stringify(body)).not.toContain("Hidden Name");
  });

  test("changes a role and audits it", async () => {
    const response = await send("PUT", `/team/${otherId}`, {
      role: "organizer",
    });
    expect(response.status).toBe(200);
    expect(world.users.find((row) => row.id === otherId)?.role).toBe(
      "ORGANIZER",
    );
    expect(
      store.audits.find((row) => row.action === "ROLE_CHANGED"),
    ).toMatchObject({
      actorType: "API",
    });
  });

  test("keeps the last superadmin", async () => {
    const response = await send("PUT", `/team/${staffId}`, { role: "admin" });
    expect(response.status).toBe(409);
    expect((await send("DELETE", `/team/${staffId}`)).status).toBe(409);
  });

  test("removing a member makes them a participant", async () => {
    expect((await send("DELETE", `/team/${otherId}`)).status).toBe(200);
    expect(world.users.find((row) => row.id === otherId)?.role).toBe(
      "PARTICIPANT",
    );
  });
});

describe("settings", () => {
  test("reads and changes the zine bonus, replaying once", async () => {
    const read = (await (
      await send("GET", "/settings", undefined, { role: "admin" })
    ).json()) as {
      settings: { key: string; value: boolean }[];
    };
    expect(read.settings[0]).toMatchObject({
      key: "zine_bonus_enabled",
      value: true,
    });
    const patch = () =>
      send(
        "PATCH",
        "/settings",
        { zine_bonus_enabled: false },
        { role: "admin", idempotencyKey: "idem-zine-0001" },
      );
    const first = await patch();
    expect(first.status).toBe(200);
    expect(world.appSetting.zineBonusEnabled).toBe(false);
    expect((await patch()).headers.get("idempotent-replayed")).toBe("true");
    expect(
      store.audits.filter((row) => row.action === "ZINE_BONUS_SETTING_CHANGED"),
    ).toHaveLength(1);
    expect(
      (await send("PATCH", "/settings", {}, { role: "admin" })).status,
    ).toBe(400);
    expect(
      (await send("PATCH", "/settings", { secret: "x" }, { role: "admin" }))
        .status,
    ).toBe(400);
  });
});

describe("sessions", () => {
  const phrase = "i am sure about this action";
  test("needs superadmin, the allowed address and the phrase", async () => {
    expect(
      (
        await send(
          "POST",
          "/sessions/revoke_all",
          { confirmation: phrase },
          { role: "admin" },
        )
      ).status,
    ).toBe(403);
    expect(
      (await send("POST", "/sessions/revoke_all", { confirmation: "yes" }))
        .status,
    ).toBe(400);
    const stranger = await send(
      "POST",
      "/sessions/revoke_all",
      { confirmation: phrase },
      { actor: "other@example.com" },
    );
    expect(stranger.status).toBe(403);
    expect(fakeRedis.value).toBeNull();
  });

  test("signs everybody out and audits it", async () => {
    const response = await send("POST", "/sessions/revoke_all", {
      confirmation: phrase,
    });
    expect(response.status).toBe(200);
    expect(fakeRedis.value).not.toBeNull();
    expect(
      store.audits.find((row) => row.action === "ALL_SESSIONS_REVOKED"),
    ).toMatchObject({ actorType: "API" });
  });
});

describe("mcp_tokens", () => {
  const token = (
    id: string,
    userId: string,
    revokedAt: Date | null = null,
  ) => ({
    id,
    userId,
    name: "Cursor",
    tokenDisplay: "emb_abcd…",
    scopes: ["admin:read"],
    createdAt: new Date("2026-12-01T00:00:00Z"),
    expiresAt: null,
    lastUsedAt: null,
    revokedAt,
    oauthClientId: null,
  });

  test("admins see and revoke only their own tokens", async () => {
    world.mcpTokens = [token("t1", staffId), token("t2", otherId)];
    const list = (await (
      await send("GET", "/mcp_tokens", undefined, { role: "admin" })
    ).json()) as {
      data: { id: string }[];
    };
    expect(list.data.map((row) => row.id)).toEqual(["t1"]);
    expect(
      (await send("DELETE", "/mcp_tokens/t2", undefined, { role: "admin" }))
        .status,
    ).toBe(404);
    expect(
      (await send("DELETE", "/mcp_tokens/t1", undefined, { role: "admin" }))
        .status,
    ).toBe(200);
    expect(
      (await send("DELETE", "/mcp_tokens/t1", undefined, { role: "admin" }))
        .status,
    ).toBe(409);
  });

  test("superadmins see every token and can revoke any", async () => {
    world.mcpTokens = [token("t1", staffId), token("t2", otherId)];
    const list = (await (await send("GET", "/mcp_tokens")).json()) as {
      data: unknown[];
    };
    expect(list.data).toHaveLength(2);
    expect((await send("DELETE", "/mcp_tokens/t2")).status).toBe(200);
    expect(world.mcpTokens[1]?.revokedAt).toBeInstanceOf(Date);
  });
});

describe("activity", () => {
  test("is superadmin only and hides descriptions and personal keys without pii", async () => {
    world.auditRows = [
      {
        id: "a1",
        entityType: "User",
        entityId: otherId,
        action: "CREDITS_ADJUSTED",
        actor: staffId,
        actorType: "API",
        beforeValue: null,
        afterValue: {
          amount: 5,
          via: "thesis",
          email: "x@example.com",
          city: "Paris",
        },
        description: "+5 credits to x@example.com",
        createdAt: new Date("2026-12-12T18:00:00Z"),
      },
    ];
    expect(
      (await send("GET", "/activity", undefined, { role: "admin" })).status,
    ).toBe(403);
    const body = (await (
      await send("GET", "/activity", undefined, { actor: "boss@example.com" })
    ).json()) as {
      data: { via: string; details: Record<string, unknown> }[];
    };
    expect(body.data[0]?.via).toBe("thesis");
    const text = JSON.stringify(body);
    expect(text).not.toContain("x@example.com");
    expect(text).not.toContain("Paris");
    expect(body.data[0]?.details).not.toHaveProperty("description");
  });
});
