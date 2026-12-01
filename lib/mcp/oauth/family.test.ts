import { mock } from "bun:test";
import { describe, expect, test } from "bun:test";
import { exchangeRefreshToken, refreshTokenFamilyTtlDays } from "./tokens";
import { hashOpaqueToken } from "./opaque";

process.env.AUTH_URL = "https://issuer";

const FAMILY = "family-1";

const REUSED_HASH = hashOpaqueToken("mcp_rt_used_padding");
const ACTIVE_HASH = hashOpaqueToken("mcp_rt_active_padding");
const EXPIRED_HASH = hashOpaqueToken("mcp_rt_expired_padding");

type Row = {
  id: string;
  tokenHash: string;
  clientId: string;
  userId: string;
  scopes: string[];
  resource: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  familyId: string;
};

const rows = new Map<string, Row>();
let accessTokenRevocations: Record<string, unknown>[] = [];

function resetRows() {
  rows.clear();
  accessTokenRevocations = [];
  rows.set(REUSED_HASH, {
    id: "row-used",
    tokenHash: REUSED_HASH,
    clientId: "client-1",
    userId: "admin-1",
    scopes: ["admin:read"],
    resource: "https://issuer",
    expiresAt: new Date(Date.now() + 3_600_000),
    revokedAt: new Date(Date.now() - 60_000),
    createdAt: new Date(Date.now() - 86_400_000),
    familyId: FAMILY,
  });
  rows.set(ACTIVE_HASH, {
    id: "row-active",
    tokenHash: ACTIVE_HASH,
    clientId: "client-1",
    userId: "admin-1",
    scopes: ["admin:read"],
    resource: "https://issuer",
    expiresAt: new Date(Date.now() + 3_600_000),
    revokedAt: null,
    createdAt: new Date(Date.now() - 86_400_000),
    familyId: FAMILY,
  });
  rows.set(EXPIRED_HASH, {
    id: "row-expired",
    tokenHash: EXPIRED_HASH,
    clientId: "client-1",
    userId: "admin-1",
    scopes: ["admin:read"],
    resource: "https://issuer",
    expiresAt: new Date(Date.now() - 1),
    revokedAt: null,
    createdAt: new Date(Date.now() - 86_400_000),
    familyId: FAMILY,
  });
}

const prismaMock = {
  user: {
    findUnique: async () => ({ id: "admin-1", role: "ADMIN" }),
  },
  mcpOAuthClient: {
    findUnique: async ({ where }: { where: { clientId: string } }) => ({
      clientId: where.clientId,
      name: "test client",
      redirectUris: ["https://client.invalid/cb"],
      createdAt: new Date(),
    }),
    update: async () => ({}),
  },
  $transaction: async (fn: (tx: Record<string, unknown>) => Promise<unknown>) =>
    fn({
      mcpOAuthRefreshToken: prismaMock.mcpOAuthRefreshToken,
      mcpToken: prismaMock.mcpToken,
    }),
  mcpOAuthRefreshToken: {
    findUnique: async ({ where }: { where: { tokenHash: string } }) =>
      rows.get(where.tokenHash) ?? null,
    aggregate: async () => ({
      _min: { createdAt: new Date(Date.now() - 86_400_000) },
    }),
    updateMany: async ({
      where,
      data,
    }: {
      where: { familyId?: string; id?: string; revokedAt?: Date | null };
      data: { revokedAt: Date };
    }) => {
      let count = 0;
      for (const row of rows.values()) {
        const idMatch = !where.id || row.id === where.id;
        const familyMatch = !where.familyId || row.familyId === where.familyId;
        const revokedMatch =
          !("revokedAt" in where) ||
          (where.revokedAt === null && row.revokedAt === null);
        if (idMatch && familyMatch && revokedMatch) {
          row.revokedAt = data.revokedAt;
          count += 1;
        }
      }
      return { count };
    },
    create: async ({ data }: { data: Row }) => {
      rows.set(data.tokenHash, { ...data, id: "new-row" });
      return { id: "new-row" };
    },
  },
  mcpToken: {
    create: async () => ({ id: "access-1" }),
    updateMany: async ({ where }: { where: Record<string, unknown> }) => {
      accessTokenRevocations.push(where);
      return { count: 1 };
    },
  },
};

mock.module("../../../lib/prisma", () => ({ prisma: prismaMock }));
mock.module("../../../lib/org", () => ({
  hasRole: (actual: string, required: string) =>
    ["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"].indexOf(actual) >=
    ["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"].indexOf(required),
}));

function input(tokenHash: string) {
  return {
    refreshToken: `mcp_rt_${tokenHash}_padding`,
    clientId: "client-1",
    resource: "https://issuer",
    scope: null,
  };
}

describe("OAuth refresh token family", () => {
  test("a reused (already revoked) token revokes the whole family", async () => {
    resetRows();
    await expect(exchangeRefreshToken(input("used"))).rejects.toThrow(
      "The refresh token was already used.",
    );
    expect(rows.get(ACTIVE_HASH)!.revokedAt).not.toBeNull();
    expect(rows.get(REUSED_HASH)!.revokedAt).not.toBeNull();
    expect(accessTokenRevocations).toEqual([
      { userId: "admin-1", oauthClientId: "client-1", revokedAt: null },
    ]);
  });

  test("an active token rotates within its family", async () => {
    resetRows();
    const response = await exchangeRefreshToken(input("active"));
    expect(response.access_token).toBeTruthy();
    expect(response.refresh_token).toBeTruthy();
    expect(rows.get(ACTIVE_HASH)!.revokedAt).not.toBeNull();
    const created = [...rows.values()].filter(
      (row) => row.id === "new-row" && row.familyId === FAMILY,
    );
    expect(created.length).toBe(1);
  });

  test("an expired token is refused without touching the family", async () => {
    resetRows();
    await expect(exchangeRefreshToken(input("expired"))).rejects.toThrow(
      "The refresh token is invalid or expired.",
    );
    expect(rows.get(ACTIVE_HASH)!.revokedAt).toBeNull();
  });

  test("the family lifetime cap is exported for ops to check", () => {
    expect(refreshTokenFamilyTtlDays).toBe(90);
  });
});