import { beforeEach, describe, expect, it, mock } from "bun:test";

const authenticate = mock<() => Promise<unknown>>(async () => {
  throw new Error("authenticate not configured");
});
const feed = mock<() => Promise<unknown>>(async () => ({ orders: [] }));

const realAuth = await import("@/lib/mcp/auth");
mock.module("@/lib/mcp/auth", () => ({ ...realAuth, authenticateMcpRequest: authenticate }));
mock.module("@/lib/services/budgetFeed.service", () => ({ loadBudgetFeed: feed }));

const { GET } = await import("./route");

const actor = (role: string, scopes: string[]) => ({
  token: "mcp_test",
  actor: { userId: "u", role, scopes, tokenId: "t", tokenName: "thesis", expiresAt: null },
});

const request = () => new Request("http://localhost/api/v1/budget", { headers: { Authorization: "Bearer mcp_test" } });

beforeEach(() => {
  authenticate.mockReset();
  feed.mockClear();
});

describe("budget feed route", () => {
  it("passes an auth failure straight through", async () => {
    authenticate.mockImplementation(async () => new Response("no", { status: 401 }));
    expect((await GET(request())).status).toBe(401);
    expect(feed).not.toHaveBeenCalled();
  });

  it("refuses an admin who is not a superadmin", async () => {
    authenticate.mockImplementation(async () => actor("ADMIN", ["admin:read"]));
    expect((await GET(request())).status).toBe(403);
    expect(feed).not.toHaveBeenCalled();
  });

  it("refuses a token without admin:read", async () => {
    authenticate.mockImplementation(async () => actor("SUPERADMIN", []));
    expect((await GET(request())).status).toBe(403);
  });

  it("answers the feed for a superadmin with admin:read", async () => {
    authenticate.mockImplementation(async () => actor("SUPERADMIN", ["admin:read"]));
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ orders: [] });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
