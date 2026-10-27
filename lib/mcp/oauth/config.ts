import type { McpScope } from "@/lib/mcp/shared";

const fallbackIssuer = "http://localhost:3000";
const defaultScopes: McpScope[] = ["admin:read"];

export const mcpScopes: McpScope[] = ["admin:read", "admin:write"];

export function issuerUrl(): string {
  const configured = (process.env.AUTH_URL ?? "").trim();
  if (!configured) return fallbackIssuer;
  try {
    return new URL(configured).origin;
  } catch {
    return fallbackIssuer;
  }
}

export function mcpResourceUrl(): string {
  return `${issuerUrl()}/api/mcp`;
}

export function protectedResourceMetadataUrl(): string {
  return `${issuerUrl()}/.well-known/oauth-protected-resource/api/mcp`;
}

export function authorizationEndpoint(): string {
  return `${issuerUrl()}/oauth/authorize`;
}

export function tokenEndpoint(): string {
  return `${issuerUrl()}/api/oauth/token`;
}

export function registrationEndpoint(): string {
  return `${issuerUrl()}/api/oauth/register`;
}

export function revocationEndpoint(): string {
  return `${issuerUrl()}/api/oauth/revoke`;
}

export function canonicalResource(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password || url.hash || url.search) return null;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return `${url.origin}${path === "/" ? "" : path}`;
}

export function isAllowedResource(value: string): boolean {
  const canonical = canonicalResource(value);
  if (!canonical) return false;
  return (
    canonical === canonicalResource(issuerUrl()) ||
    canonical === canonicalResource(mcpResourceUrl())
  );
}

export function parseScopes(value: string | null | undefined): McpScope[] {
  const requested = (value ?? "")
    .split(/\s+/)
    .map((scope) => scope.trim())
    .filter(
      (scope): scope is McpScope =>
        scope === "admin:read" || scope === "admin:write",
    );
  const unique = [...new Set(requested)];
  if (unique.length === 0) return [...defaultScopes];
  if (unique.includes("admin:write") && !unique.includes("admin:read")) {
    unique.unshift("admin:read");
  }
  return unique;
}

export function scopeString(scopes: string[]): string {
  return scopes.join(" ");
}

export function authorizationServerMetadata() {
  const issuer = issuerUrl();
  return {
    issuer,
    authorization_endpoint: authorizationEndpoint(),
    token_endpoint: tokenEndpoint(),
    registration_endpoint: registrationEndpoint(),
    revocation_endpoint: revocationEndpoint(),
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: mcpScopes,
    service_documentation: `${issuer}/admin/mcp`,
    resource_indicators_supported: true,
  };
}

export function protectedResourceMetadata() {
  const issuer = issuerUrl();
  return {
    resource: mcpResourceUrl(),
    authorization_servers: [issuer],
    scopes_supported: mcpScopes,
    bearer_methods_supported: ["header"],
    resource_name: "Embassy Admin MCP",
    resource_documentation: `${issuer}/admin/mcp`,
  };
}
