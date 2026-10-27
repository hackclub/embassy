import { beforeEach, describe, expect, it, mock } from "bun:test";

const authenticate = mock<() => Promise<unknown>>(async () => {
  throw new Error("authenticate not configured");
});
const limit = mock<
  (_identifier: string, _config: unknown) => Promise<{
    allowed: boolean;
    remaining: number;
    resetTime: number;
    totalRequests: number;
  }>
>(async () => ({
  allowed: true,
  remaining: 119,
  resetTime: Date.now() + 60_000,
  totalRequests: 1,
}));
const handle = mock<(_request: Request) => Promise<Response>>(
  async () => new Response("mcp", { status: 200 }),
);

const realAuth = await import("@/lib/mcp/auth");
mock.module("@/lib/mcp/auth", () => ({ ...realAuth, authenticateMcpRequest: authenticate }));
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({ ...realRateLimit, rateLimitIdentifier: limit }));
const realServer = await import("@/lib/mcp/server");
mock.module("@/lib/mcp/server", () => ({ ...realServer, buildMcpServer: () => ({}) }));
mock.module("@modelcontextprotocol/server", () => ({
  createMcpHandler: () => ({ fetch: handle }),
}));

const { DELETE, GET, POST } = await import("./route");

const actor = {
  userId: "user-1",
  role: "ADMIN",
  scopes: ["admin:read"],
  tokenId: "token-1",
  tokenName: "test",
  expiresAt: null,
};

function request(): Request {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: { Authorization: "Bearer mcp_test" },
  });
}

beforeEach(() => {
  authenticate.mockReset();
  limit.mockClear();
  handle.mockClear();
  limit.mockImplementation(async () => ({
    allowed: true,
    remaining: 119,
    resetTime: Date.now() + 60_000,
    totalRequests: 1,
  }));
});

describe("MCP route", () => {
  it("answers GET and DELETE with 405", async () => {
    for (const response of [GET(), DELETE()]) {
      expect(response.status).toBe(405);
      expect(response.headers.get("Allow")).toBe("POST");
    }
  });

  it("returns the authentication response without reaching the handler", async () => {
    authenticate.mockImplementation(async () => new Response("no", { status: 401 }));

    const response = await POST(request());

    expect(response.status).toBe(401);
    expect(handle).not.toHaveBeenCalled();
  });

  it("returns 429 when the token is over its rate limit", async () => {
    authenticate.mockImplementation(async () => ({ actor, token: "mcp_test" }));
    limit.mockImplementation(async () => ({
      allowed: false,
      remaining: 0,
      resetTime: Date.now() + 30_000,
      totalRequests: 121,
    }));

    const response = await POST(request());

    expect(response.status).toBe(429);
    expect(handle).not.toHaveBeenCalled();
  });

  it("hands valid requests to the MCP handler", async () => {
    authenticate.mockImplementation(async () => ({ actor, token: "mcp_test" }));
    const inbound = request();

    const response = await POST(inbound);

    expect(response.status).toBe(200);
    expect(handle).toHaveBeenCalledTimes(1);
    expect(handle.mock.calls[0]?.[0]).toBe(inbound);
    expect(limit.mock.calls[0]?.[0]).toBe("token:token-1");
  });
});
