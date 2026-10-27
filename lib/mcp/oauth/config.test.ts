import { describe, expect, test } from "bun:test";
import {
  authorizationEndpoint,
  authorizationServerMetadata,
  canonicalResource,
  isAllowedResource,
  issuerUrl,
  mcpResourceUrl,
  mcpScopes,
  parseScopes,
  protectedResourceMetadata,
  protectedResourceMetadataUrl,
  registrationEndpoint,
  revocationEndpoint,
  tokenEndpoint,
} from "./config";

describe("oauth config", () => {
  test("derives endpoints from the issuer", () => {
    const issuer = issuerUrl();
    expect(mcpResourceUrl()).toBe(`${issuer}/api/mcp`);
    expect(protectedResourceMetadataUrl()).toBe(
      `${issuer}/.well-known/oauth-protected-resource/api/mcp`,
    );
    expect(authorizationEndpoint()).toBe(`${issuer}/oauth/authorize`);
    expect(tokenEndpoint()).toBe(`${issuer}/api/oauth/token`);
    expect(registrationEndpoint()).toBe(`${issuer}/api/oauth/register`);
    expect(revocationEndpoint()).toBe(`${issuer}/api/oauth/revoke`);
  });

  test("canonicalizes resources", () => {
    expect(canonicalResource("https://example.com/api/mcp/")).toBe(
      "https://example.com/api/mcp",
    );
    expect(canonicalResource("https://example.com/")).toBe(
      "https://example.com",
    );
    expect(canonicalResource("not a url")).toBeNull();
    expect(canonicalResource("ftp://example.com/api")).toBeNull();
    expect(canonicalResource("https://user:pass@example.com/api")).toBeNull();
    expect(canonicalResource("https://example.com/api#fragment")).toBeNull();
    expect(canonicalResource("https://example.com/api?query=1")).toBeNull();
  });

  test("accepts only the issuer and MCP resource", () => {
    expect(isAllowedResource(issuerUrl())).toBe(true);
    expect(isAllowedResource(`${mcpResourceUrl()}/`)).toBe(true);
    expect(isAllowedResource("https://evil.example/api/mcp")).toBe(false);
  });

  test("parses scopes safely", () => {
    expect(parseScopes("admin:write")).toEqual(["admin:read", "admin:write"]);
    expect(parseScopes("admin:read admin:read")).toEqual(["admin:read"]);
    expect(parseScopes("unknown")).toEqual(["admin:read"]);
    expect(parseScopes(null)).toEqual(["admin:read"]);
  });

  test("publishes authorization server metadata", () => {
    const metadata = authorizationServerMetadata();
    expect(metadata.issuer).toBe(issuerUrl());
    expect(metadata.response_types_supported).toEqual(["code"]);
    expect(metadata.grant_types_supported).toEqual([
      "authorization_code",
      "refresh_token",
    ]);
    expect(metadata.token_endpoint_auth_methods_supported).toEqual(["none"]);
    expect(metadata.code_challenge_methods_supported).toEqual(["S256"]);
    expect(metadata.scopes_supported).toEqual(mcpScopes);
  });

  test("publishes protected resource metadata", () => {
    const metadata = protectedResourceMetadata();
    expect(metadata.resource).toBe(mcpResourceUrl());
    expect(metadata.authorization_servers).toEqual([issuerUrl()]);
    expect(metadata.scopes_supported).toEqual(mcpScopes);
    expect(metadata.bearer_methods_supported).toEqual(["header"]);
  });
});
