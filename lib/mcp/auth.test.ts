import { beforeEach, describe, expect, mock, test } from "bun:test";
import { authenticateMcpRequest, type McpAuthDeps } from "./auth";
import { mcpResourceUrl, protectedResourceMetadataUrl } from "./oauth/config";

type Row = Record<string, unknown>;
type TokenRecord = Awaited<ReturnType<McpAuthDeps["findTokenByPrefix"]>>;

let record: Row | null = null;
let verifyOk = true;

const findTokenByPrefix = mock<McpAuthDeps["findTokenByPrefix"]>(
  async () => record as TokenRecord | null,
);
const verifyMcpTokenHash = mock<McpAuthDeps["verifyMcpTokenHash"]>(
  async () => verifyOk,
);
const touchToken = mock<McpAuthDeps["touchToken"]>(async () => undefined);

const deps: McpAuthDeps = {
  findTokenByPrefix,
  verifyMcpTokenHash,
  touchToken,
};

const validToken = `mcp_${"a".repeat(64)}`;

function requestWith(header?: string): Request {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: header === undefined ? undefined : { authorization: header },
  });
}

function baseRecord(overrides: Row = {}): Row {
  return {
    id: "token-1",
    userId: "admin-1",
    name: "Cursor",
    tokenHash: "digest",
    tokenPrefix: validToken.slice(0, 12),
    scopes: ["admin:read", "admin:write"],
    audience: null,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    lastUsedAt: null,
    revokedAt: null,
    user: { id: "admin-1", role: "ADMIN" },
    ...overrides,
  };
}

function expectChallenge(result: unknown, status: 401 | 403): Response {
  expect(result).toBeInstanceOf(Response);
  const response = result as Response;
  expect(response.status).toBe(status);
  const challenge = `Bearer realm="embassy-mcp", resource_metadata="${protectedResourceMetadataUrl()}"`;
  expect(response.headers.get("WWW-Authenticate")).toBe(
    status === 403
      ? `${challenge}, error="insufficient_scope", scope="admin:read admin:write"`
      : challenge,
  );
  return response;
}

beforeEach(() => {
  record = baseRecord();
  verifyOk = true;
  touchToken.mockClear();
  findTokenByPrefix.mockClear();
  verifyMcpTokenHash.mockClear();
});

describe("authenticateMcpRequest", () => {
  test("returns a 401 challenge when the header is missing", async () => {
    const result = await authenticateMcpRequest(requestWith(), deps);

    expectChallenge(result, 401);
    expect(findTokenByPrefix).not.toHaveBeenCalled();
  });

  test("returns a 401 challenge when the scheme is not Bearer", async () => {
    const result = await authenticateMcpRequest(
      requestWith(`Basic ${validToken}`),
      deps,
    );

    expectChallenge(result, 401);
    expect(findTokenByPrefix).not.toHaveBeenCalled();
  });

  test("rejects a malformed token without a lookup", async () => {
    const result = await authenticateMcpRequest(
      requestWith("Bearer mcp_short"),
      deps,
    );

    expectChallenge(result, 401);
    expect(findTokenByPrefix).not.toHaveBeenCalled();
    expect(verifyMcpTokenHash).not.toHaveBeenCalled();
  });

  test("rejects an unknown prefix", async () => {
    record = null;

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    expectChallenge(result, 401);
    expect(findTokenByPrefix).toHaveBeenCalledWith(validToken.slice(0, 12));
    expect(verifyMcpTokenHash).not.toHaveBeenCalled();
    expect(touchToken).not.toHaveBeenCalled();
  });

  test("rejects a token whose hash does not match", async () => {
    verifyOk = false;

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    expectChallenge(result, 401);
    expect(touchToken).not.toHaveBeenCalled();
  });

  test("rejects a revoked token", async () => {
    record = baseRecord({ revokedAt: new Date("2026-10-01T00:00:00.000Z") });

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    const response = expectChallenge(result, 401);
    expect(await response.json()).toEqual({
      error: "This token has been revoked.",
    });
    expect(touchToken).not.toHaveBeenCalled();
  });

  test("rejects an expired token", async () => {
    record = baseRecord({ expiresAt: new Date(Date.now() - 1000) });

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    const response = expectChallenge(result, 401);
    expect(await response.json()).toEqual({
      error: "This token has expired.",
    });
    expect(touchToken).not.toHaveBeenCalled();
  });

  test("rejects a token issued for another resource", async () => {
    record = baseRecord({ audience: "https://evil.example/api" });

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    const response = expectChallenge(result, 401);
    expect(await response.json()).toEqual({
      error: "This token was issued for another resource.",
    });
    expect(touchToken).not.toHaveBeenCalled();
  });

  test("accepts a token issued for the MCP resource", async () => {
    record = baseRecord({ audience: mcpResourceUrl() });

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    expect(result).not.toBeInstanceOf(Response);
  });

  test("rejects a participant token with 403", async () => {
    record = baseRecord({ user: { id: "user-1", role: "PARTICIPANT" } });

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    const response = expectChallenge(result, 403);
    expect(await response.json()).toEqual({
      error: "This token does not belong to an admin.",
    });
    expect(touchToken).not.toHaveBeenCalled();
  });

  test("returns an actor for a valid admin token and touches lastUsedAt", async () => {
    record = baseRecord({
      scopes: ["admin:read", "admin:write", "shop:write"],
    });

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    expect(result).not.toBeInstanceOf(Response);
    const success = result as Exclude<typeof result, Response>;
    expect(success.token).toBe(validToken);
    expect(success.actor.userId).toBe("admin-1");
    expect(success.actor.role).toBe("ADMIN");
    expect(success.actor.scopes).toEqual(["admin:read", "admin:write"]);
    expect(success.actor.tokenId).toBe("token-1");
    expect(success.actor.tokenName).toBe("Cursor");

    expect(touchToken).toHaveBeenCalledTimes(1);
    const args = touchToken.mock.calls[0]?.[0];
    expect(args?.where).toEqual({ id: "token-1" });
    expect(args?.data.lastUsedAt).toBeInstanceOf(Date);
  });

  test("skips the lastUsedAt write when it was touched recently", async () => {
    record = baseRecord({ lastUsedAt: new Date(Date.now() - 30 * 1000) });

    const result = await authenticateMcpRequest(
      requestWith(`Bearer ${validToken}`),
      deps,
    );

    expect(result).not.toBeInstanceOf(Response);
    expect(touchToken).not.toHaveBeenCalled();
  });
});
