import { beforeEach, describe, expect, it, mock } from "bun:test";

const session = { user: { id: "user-1" } as { id: string } | null };
const limitState = { allowed: true };
const refreshState = { result: { status: "ok" } as unknown, throws: false };
const signInCalls: unknown[][] = [];

class RedirectSignal extends Error {
  constructor(public location: string) {
    super(location);
  }
}

mock.module("next/navigation", () => ({
  redirect: (location: string) => {
    throw new RedirectSignal(location);
  },
}));
mock.module("@/auth", () => ({
  hcaExtendedScopes: () => "openid address phone",
  signIn: async (...args: unknown[]) => {
    signInCalls.push(args);
    throw new RedirectSignal("https://auth.hackclub.com/oauth/authorize");
  },
}));
mock.module("@/lib/active-user", () => ({
  getActiveUser: async () => session.user,
}));
mock.module("@/lib/hcaAddressRefresh", () => ({
  refreshHcaAddress: async () => {
    if (refreshState.throws) throw new Error("boom");
    return refreshState.result;
  },
}));
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({ allowed: limitState.allowed }),
}));

const { GET } = await import("./route");

async function locationOf(): Promise<string> {
  try {
    await GET();
  } catch (error) {
    if (error instanceof RedirectSignal) return error.location;
    throw error;
  }
  throw new Error("expected a redirect");
}

beforeEach(() => {
  session.user = { id: "user-1" };
  limitState.allowed = true;
  refreshState.result = { status: "ok" };
  refreshState.throws = false;
  signInCalls.length = 0;
});

describe("GET /me/address/refresh", () => {
  it("sends a logged out visitor to sign in and back here", async () => {
    session.user = null;
    expect(await locationOf()).toBe(
      "/auth/signin?callbackUrl=%2Fme%2Faddress%2Frefresh",
    );
    expect(signInCalls).toHaveLength(0);
  });

  it("goes to the shop after a quiet refetch", async () => {
    expect(await locationOf()).toBe("/me/shop?hca=fetched");
    expect(signInCalls).toHaveLength(0);
  });

  it("falls back to hca consent with the address scope when no token works", async () => {
    refreshState.result = { status: "needs_reauth" };
    await locationOf();
    expect(signInCalls).toEqual([
      [
        "hackclub",
        { redirectTo: "/me/shop?hca=fetched" },
        { scope: "openid address phone" },
      ],
    ]);
  });

  it("falls back to hca consent when the refetch fails", async () => {
    refreshState.throws = true;
    await locationOf();
    expect(signInCalls).toHaveLength(1);
  });

  it("skips the quiet refetch when rate limited", async () => {
    limitState.allowed = false;
    await locationOf();
    expect(signInCalls).toHaveLength(1);
  });
});
