import { beforeEach, describe, expect, it, mock } from "bun:test";

const session = { user: { id: "user1" } as { id: string } | null };
const stored = { row: { bannedAt: null } as { bannedAt: Date | null } | null };

mock.module("@/lib/org", () => ({ getCurrentUser: async () => session.user }));
mock.module("@/lib/prisma", () => ({
  prisma: { user: { findUnique: async () => stored.row } }
}));

const { getActiveUser } = await import("./active-user");

beforeEach(() => {
  session.user = { id: "user1" };
  stored.row = { bannedAt: null };
});

describe("getActiveUser", () => {
  it("returns the session user when not banned", async () => {
    expect(await getActiveUser()).toEqual({ id: "user1" });
  });

  it("rejects a banned user", async () => {
    stored.row = { bannedAt: new Date() };
    expect(await getActiveUser()).toBeNull();
  });

  it("rejects a user missing from the database", async () => {
    stored.row = null;
    expect(await getActiveUser()).toBeNull();
  });

  it("returns null without a session", async () => {
    session.user = null;
    expect(await getActiveUser()).toBeNull();
  });
});
