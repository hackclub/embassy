import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { randomBytes } from "node:crypto";

process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.AUTH_HCA_CLIENT_ID = "client";
process.env.AUTH_HCA_CLIENT_SECRET = "secret";

const session = { user: { id: "user-1" } as { id: string } | null };
const limitState = { allowed: true };
const accountRow = { current: null as Record<string, unknown> | null };
const accountUpdates: Record<string, unknown>[] = [];
const userUpdates: Record<string, unknown>[] = [];

mock.module("@/lib/active-user", () => ({
  getActiveUser: async () => session.user,
}));
const shopOrders = { current: [] as unknown[] };
mock.module("@/lib/prisma", () => ({
  prisma: {
    $transaction(run: (tx: unknown) => unknown) {
      return run(this);
    },
    $executeRaw: async () => 0,
    shopOrder: { findMany: async () => shopOrders.current },
    account: {
      findFirst: async () => accountRow.current,
      update: async (args: { data: Record<string, unknown> }) => {
        accountUpdates.push(args.data);
        return {};
      },
      updateMany: async () => ({ count: 1 }),
    },
    user: {
      findUnique: async () => null,
      update: async (args: { data: Record<string, unknown> }) => {
        userUpdates.push(args.data);
        return {};
      },
    },
  },
}));
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({
    allowed: limitState.allowed,
    remaining: 0,
    resetTime: Date.now() + 60_000,
    totalRequests: 6,
  }),
}));

const { encryptPII, decryptPII } = await import("@/lib/encryption");
const { POST } = await import("./route");

const realFetch = globalThis.fetch;
const fetchCalls: { url: string; init?: RequestInit }[] = [];
let fetchHandler: (
  url: string,
  init?: RequestInit,
) => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function call(): Promise<Response> {
  return POST(
    new Request("http://localhost/api/me/address/refresh", { method: "POST" }),
  );
}

const freshAddress = {
  address: {
    street_address: "5 New Rd",
    locality: "Leeds",
    region: "WYK",
    postal_code: "LS2",
    country: "GB",
  },
  phone_number: "+441234",
};

async function storeAccount(overrides: Record<string, unknown> = {}) {
  accountRow.current = {
    id: "account-1",
    access_token: await encryptPII("access-old"),
    refresh_token: await encryptPII("refresh-old"),
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    scope: "openid address phone",
    ...overrides,
  };
}

beforeEach(() => {
  session.user = { id: "user-1" };
  limitState.allowed = true;
  accountRow.current = null;
  accountUpdates.length = 0;
  userUpdates.length = 0;
  fetchCalls.length = 0;
  fetchHandler = () => json({}, 500);
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    fetchCalls.push({ url, init });
    return fetchHandler(url, init);
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("POST /api/me/address/refresh", () => {
  it("rejects cross-site requests", async () => {
    const response = await POST(
      new Request("http://localhost/api/me/address/refresh", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
    expect(response.status).toBe(403);
  });

  it("requires a session", async () => {
    session.user = null;
    expect((await call()).status).toBe(401);
    expect(fetchCalls).toHaveLength(0);
  });

  it("returns 429 when rate limited", async () => {
    limitState.allowed = false;
    await storeAccount();
    expect((await call()).status).toBe(429);
    expect(fetchCalls).toHaveLength(0);
  });

  it("asks to sign in again when there is no stored token", async () => {
    expect(await (await call()).json()).toEqual({ status: "needs_reauth" });
    await storeAccount({ access_token: null });
    expect(await (await call()).json()).toEqual({ status: "needs_reauth" });
    await storeAccount({ scope: "openid profile" });
    expect(await (await call()).json()).toEqual({ status: "needs_reauth" });
    expect(fetchCalls).toHaveLength(0);
  });

  it("writes the fresh address and phone encrypted and returns only the address", async () => {
    await storeAccount();
    fetchHandler = () => json(freshAddress);
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      address: {
        line1: "5 New Rd",
        line2: null,
        city: "Leeds",
        state: "WYK",
        postal: "LS2",
        country: "GB",
      },
    });
    expect(fetchCalls[0]?.url).toBe("https://auth.hackclub.com/oauth/userinfo");
    expect(userUpdates).toHaveLength(1);
    const written = userUpdates[0] as Record<string, string | null>;
    expect(written.addressLine1).not.toBe("5 New Rd");
    expect(await decryptPII(written.addressLine1 as string)).toBe("5 New Rd");
    expect(await decryptPII(written.phoneNumber as string)).toBe("+441234");
    expect(written.addressLine2).toBeNull();
  });

  it("refreshes an expired token before calling userinfo and stores the new one encrypted", async () => {
    await storeAccount({ expires_at: Math.floor(Date.now() / 1000) - 10 });
    fetchHandler = (url) =>
      url.endsWith("/oauth/token")
        ? json({
            access_token: "access-new",
            refresh_token: "refresh-new",
            expires_in: 7200,
            scope: "openid address phone",
          })
        : json(freshAddress);
    const response = await call();
    expect((await response.json()).status).toBe("ok");
    expect(fetchCalls.map((fetchCall) => fetchCall.url)).toEqual([
      "https://auth.hackclub.com/oauth/token",
      "https://auth.hackclub.com/oauth/userinfo",
    ]);
    expect(String(fetchCalls[0]?.init?.body)).toContain(
      "grant_type=refresh_token",
    );
    expect(
      (fetchCalls[1]?.init?.headers as Record<string, string>).Authorization,
    ).toBe("Bearer access-new");
    const saved = accountUpdates[0] as Record<string, string>;
    expect(saved.access_token).not.toBe("access-new");
    expect(await decryptPII(saved.access_token ?? "")).toBe("access-new");
    expect(await decryptPII(saved.refresh_token ?? "")).toBe("refresh-new");
  });

  it("refreshes and retries once when userinfo answers 401", async () => {
    await storeAccount();
    let userinfoCalls = 0;
    fetchHandler = (url) => {
      if (url.endsWith("/oauth/token")) {
        return json({ access_token: "access-new", expires_in: 7200 });
      }
      userinfoCalls += 1;
      return userinfoCalls === 1 ? json({}, 401) : json(freshAddress);
    };
    expect((await (await call()).json()).status).toBe("ok");
    expect(userinfoCalls).toBe(2);
  });

  it("drops the token and asks to sign in again when the refresh token is rejected", async () => {
    await storeAccount({ expires_at: Math.floor(Date.now() / 1000) - 10 });
    fetchHandler = () => json({ error: "invalid_grant" }, 400);
    expect(await (await call()).json()).toEqual({ status: "needs_reauth" });
    expect(accountUpdates[0]).toMatchObject({
      access_token: null,
      refresh_token: null,
    });
    expect(userUpdates).toHaveLength(0);
  });

  it("keeps the stored address when Hack Club Auth fails", async () => {
    await storeAccount();
    fetchHandler = () => json({}, 503);
    expect((await call()).status).toBe(502);
    fetchHandler = () => {
      throw new Error("network down");
    };
    expect((await call()).status).toBe(502);
    expect(userUpdates).toHaveLength(0);
  });

  it("clears the stored address only on a successful answer without one", async () => {
    await storeAccount();
    fetchHandler = () => json({ sub: "x" });
    expect(await (await call()).json()).toEqual({
      status: "ok",
      address: null,
    });
    expect(userUpdates).toHaveLength(1);
    expect(userUpdates[0]).toMatchObject({
      addressLine1: null,
      addressCountry: null,
    });
    expect(userUpdates[0]).not.toHaveProperty("phoneNumber");
  });
});
