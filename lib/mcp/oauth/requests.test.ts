import { describe, expect, test } from "bun:test";
import { mcpResourceUrl } from "./config";
import type { RegisteredClient } from "./clients";
import {
  redirectWithCode,
  redirectWithError,
  validateAuthorizeParams,
} from "./requests";

const client: RegisteredClient = {
  clientId: "mcp_client_test",
  name: "Test client",
  redirectUris: ["https://example.com/callback"],
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

const lookup = async (clientId: string) =>
  clientId === client.clientId ? client : null;

const challenge = "A".repeat(43);

function validParams(
  overrides: Record<string, string> = {},
): Record<string, string> {
  return {
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: client.redirectUris[0]!,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: "admin:read",
    state: "state-1",
    resource: mcpResourceUrl(),
    ...overrides,
  };
}

describe("authorization request validation", () => {
  test("accepts a valid request", async () => {
    const result = await validateAuthorizeParams(validParams(), lookup);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.client).toBe(client);
    expect(result.request).toEqual({
      clientId: client.clientId,
      redirectUri: client.redirectUris[0]!,
      codeChallenge: challenge,
      scopes: ["admin:read"],
      resource: mcpResourceUrl(),
      state: "state-1",
    });
  });

  test("defaults the resource to the MCP endpoint", async () => {
    const params = validParams();
    delete params.resource;
    const result = await validateAuthorizeParams(params, lookup);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.request.resource).toBe(mcpResourceUrl());
  });

  test("rejects unsupported response types", async () => {
    const result = await validateAuthorizeParams(
      validParams({ response_type: "token" }),
      lookup,
    );
    expect(result).toMatchObject({
      ok: false,
      error: "unsupported_response_type",
    });
  });

  test("rejects unknown clients", async () => {
    const result = await validateAuthorizeParams(
      validParams({ client_id: "missing" }),
      lookup,
    );
    expect(result).toMatchObject({
      ok: false,
      error: "invalid_client",
      status: 401,
    });
  });

  test("requires an exact redirect URI", async () => {
    const result = await validateAuthorizeParams(
      validParams({ redirect_uri: "https://example.com/other" }),
      lookup,
    );
    expect(result).toMatchObject({ ok: false, error: "invalid_request" });
  });

  test("requires a PKCE S256 challenge", async () => {
    const missing = await validateAuthorizeParams(
      validParams({ code_challenge: "" }),
      lookup,
    );
    expect(missing).toMatchObject({ ok: false, error: "invalid_request" });

    const plain = await validateAuthorizeParams(
      validParams({ code_challenge_method: "plain" }),
      lookup,
    );
    expect(plain).toMatchObject({ ok: false, error: "invalid_request" });
  });

  test("rejects an overlong state", async () => {
    const result = await validateAuthorizeParams(
      validParams({ state: "a".repeat(513) }),
      lookup,
    );
    expect(result).toMatchObject({ ok: false, error: "invalid_request" });
  });

  test("rejects a resource outside the MCP endpoint", async () => {
    const result = await validateAuthorizeParams(
      validParams({ resource: "https://evil.example/api/mcp" }),
      lookup,
    );
    expect(result).toMatchObject({ ok: false, error: "invalid_target" });
  });
});

describe("authorization redirects", () => {
  test("adds a code and state", () => {
    const url = new URL(
      redirectWithCode(
        "https://example.com/cb?existing=1",
        "code-1",
        "state-1",
      ),
    );
    expect(url.searchParams.get("existing")).toBe("1");
    expect(url.searchParams.get("code")).toBe("code-1");
    expect(url.searchParams.get("state")).toBe("state-1");
  });

  test("adds an error and state", () => {
    const url = new URL(
      redirectWithError(
        "https://example.com/cb",
        "access_denied",
        "Cancelled.",
        "state-1",
      ),
    );
    expect(url.searchParams.get("error")).toBe("access_denied");
    expect(url.searchParams.get("error_description")).toBe("Cancelled.");
    expect(url.searchParams.get("state")).toBe("state-1");
  });
});
