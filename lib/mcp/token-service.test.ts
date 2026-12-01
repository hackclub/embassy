import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpScope } from "./shared";

type Row = Record<string, unknown>;

const ranks: Record<string, number> = {
  PARTICIPANT: 0,
  ORGANIZER: 1,
  ADMIN: 2,
  SUPERADMIN: 3,
};
mock.module("@/lib/org", () => ({
  hasRole: (role: string, minRole: string) => (ranks[role] ?? -1) >= (ranks[minRole] ?? 0),
  hasPIIAccess: (role: string) => role === "SUPERADMIN",
}));

const auditLog = mock<(params: unknown) => Promise<undefined>>(
  async () => undefined,
);
mock.module("@/lib/audit", () => ({ auditLog, auditLogSafe: auditLog }));

let tokenRecord: Row | null = null;

const createToken = mock(async (args: { data: Row }) => ({ id: "token-1", ...args.data }));
const findToken = mock(async (): Promise<Row | null> => tokenRecord);
const updateToken = mock<(args: unknown) => Promise<Row>>(async () => ({}));
const listTokens = mock<(args: unknown) => Promise<Row[]>>(async () => []);

mock.module("@/lib/prisma", () => ({
  prisma: {
    mcpToken: {
      create: createToken,
      findUnique: findToken,
      update: updateToken,
      findMany: listTokens,
    },
  },
}));

const tokens = await import("./tokens");
const service = await import("./token-service");

const admin = { id: "admin-1", role: "ADMIN" as const };
const superadmin = { id: "super-1", role: "SUPERADMIN" as const };
const participant = { id: "user-1", role: "PARTICIPANT" as const };

function createData(): Row {
  const args = createToken.mock.calls[0]?.[0] as { data: Row } | undefined;
  if (!args) throw new Error("create was not called");
  return args.data;
}

beforeEach(() => {
  auditLog.mockClear();
  createToken.mockClear();
  findToken.mockClear();
  updateToken.mockClear();
  listTokens.mockClear();
  tokenRecord = {
    id: "token-1",
    userId: "admin-1",
    name: "Cursor",
    revokedAt: null,
  };
});

describe("createMcpToken", () => {
  test("rejects a non-admin before hashing or writing", async () => {
    await expect(
      service.createMcpToken(participant, {
        name: "Cursor",
        scopes: ["admin:read"],
        expiresInDays: 30,
      }),
    ).rejects.toThrow("You need admin access.");

    expect(createToken).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("rejects a name outside 2–60 characters", async () => {
    await expect(
      service.createMcpToken(admin, { name: " x ", scopes: ["admin:read"], expiresInDays: 30 }),
    ).rejects.toThrow(/name must be 2/);

    expect(createToken).not.toHaveBeenCalled();
  });

  test("rejects an expiry outside 7–365 days", async () => {
    for (const expiresInDays of [6, 366, 30.5]) {
      await expect(
        service.createMcpToken(admin, { name: "Cursor", scopes: ["admin:read"], expiresInDays }),
      ).rejects.toThrow(/between 7 and 365/);
    }

    expect(createToken).not.toHaveBeenCalled();
  });

  test("adds admin:read to a write-only scope list and drops unknown scopes", async () => {
    const created = await service.createMcpToken(admin, {
      name: "Cursor",
      scopes: ["admin:write", "shop:write"] as unknown as McpScope[],
      expiresInDays: 30,
    });

    expect(created.scopes).toEqual(["admin:read", "admin:write"]);
    expect(createData().scopes).toEqual(["admin:read", "admin:write"]);
  });

  test("creates the token, returns the plaintext once and audits", async () => {
    const created = await service.createMcpToken(admin, {
      name: "  Cursor  ",
      scopes: ["admin:read"],
      expiresInDays: 30,
    });

    expect(created.name).toBe("Cursor");
    expect(created.id).toBe("token-1");
    expect(created.token.startsWith("mcp_")).toBe(true);

    const data = createData();
    expect(data.userId).toBe("admin-1");
    expect(data.name).toBe("Cursor");
    expect(data.tokenHash).not.toBe(created.token);
    expect(data.tokenPrefix).toBe(created.token.slice(0, 12));
    expect(data.tokenDisplay).toBe(created.token.slice(-4));
    expect(await tokens.verifyMcpTokenHash(created.token, data.tokenHash as string)).toBe(true);

    const days = (created.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThan(31);

    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "McpToken",
        entityId: "token-1",
        action: "MCP_TOKEN_CREATED",
        actor: "admin-1",
        actorType: "ADMIN",
        afterValue: expect.objectContaining({
          name: "Cursor",
          scopes: ["admin:read"],
          display: created.token.slice(-4),
        }),
      }),
    );
  });
});

describe("revokeMcpToken", () => {
  test("rejects a non-admin", async () => {
    await expect(service.revokeMcpToken(participant, "token-1")).rejects.toThrow(
      "You need admin access.",
    );

    expect(findToken).not.toHaveBeenCalled();
    expect(updateToken).not.toHaveBeenCalled();
  });

  test("rejects a missing token", async () => {
    tokenRecord = null;

    await expect(service.revokeMcpToken(admin, "token-1")).rejects.toThrow(/no longer exists/);

    expect(updateToken).not.toHaveBeenCalled();
  });

  test("rejects revoking another admin's token", async () => {
    tokenRecord = { id: "token-1", userId: "other-admin", name: "Cursor", revokedAt: null };

    await expect(service.revokeMcpToken(admin, "token-1")).rejects.toThrow(
      /only revoke your own/,
    );

    expect(updateToken).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("lets a superadmin revoke another admin's token and audits", async () => {
    tokenRecord = { id: "token-1", userId: "other-admin", name: "Cursor", revokedAt: null };

    await service.revokeMcpToken(superadmin, "token-1");

    expect(updateToken).toHaveBeenCalledTimes(1);
    const args = updateToken.mock.calls[0]?.[0] as {
      where: { id: string };
      data: { revokedAt: Date };
    };
    expect(args.where).toEqual({ id: "token-1" });
    expect(args.data.revokedAt).toBeInstanceOf(Date);

    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "McpToken",
        entityId: "token-1",
        action: "MCP_TOKEN_REVOKED",
        actor: "super-1",
        actorType: "ADMIN",
      }),
    );
  });

  test("rejects an already revoked token", async () => {
    tokenRecord = {
      id: "token-1",
      userId: "admin-1",
      name: "Cursor",
      revokedAt: new Date("2026-10-01T00:00:00.000Z"),
    };

    await expect(service.revokeMcpToken(admin, "token-1")).rejects.toThrow(/already revoked/);

    expect(updateToken).not.toHaveBeenCalled();
  });
});

describe("listMcpTokens", () => {
  test("scopes an admin to their own tokens", async () => {
    await service.listMcpTokens(admin);

    expect(listTokens).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "admin-1" } }),
    );
  });

  test("shows every token to a superadmin", async () => {
    await service.listMcpTokens(superadmin);

    expect(listTokens).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
  });

  test("rejects a non-admin", async () => {
    await expect(service.listMcpTokens(participant)).rejects.toThrow("You need admin access.");

    expect(listTokens).not.toHaveBeenCalled();
  });
});
