import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { OAuthError } from "./http";

const maxRedirectUris = 10;
const maxRedirectUriLength = 2048;
const maxClientNameLength = 100;
const clientIdBytes = 24;
const forbiddenSchemes = new Set([
  "javascript:",
  "data:",
  "file:",
  "vbscript:",
  "blob:",
]);

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface RegisteredClient {
  clientId: string;
  name: string;
  redirectUris: string[];
  createdAt: Date;
}

function validRedirectUri(raw: string): boolean {
  if (raw.length === 0 || raw.length > maxRedirectUriLength) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (forbiddenSchemes.has(url.protocol)) return false;
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "http:" || url.protocol === "https:") {
    if (!url.hostname) return false;
    if (url.protocol === "http:" && !localHosts.has(url.hostname)) {
      return false;
    }
    return true;
  }
  return /^[a-z][a-z0-9+.-]*:$/i.test(url.protocol);
}

function validateRedirectUris(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new OAuthError(
      "invalid_redirect_uri",
      "At least one redirect URI is required.",
    );
  }
  if (value.length > maxRedirectUris) {
    throw new OAuthError(
      "invalid_redirect_uri",
      `At most ${maxRedirectUris} redirect URIs are allowed.`,
    );
  }
  const uris = value.filter((uri): uri is string => typeof uri === "string");
  if (uris.length !== value.length || !uris.every(validRedirectUri)) {
    throw new OAuthError(
      "invalid_redirect_uri",
      "A redirect URI is invalid. Use HTTPS, a loopback HTTP URL, or a custom app scheme.",
    );
  }
  return [...new Set(uris)];
}

function validateClientName(value: unknown): string {
  if (value === undefined || value === null) return "MCP client";
  if (typeof value !== "string") {
    throw new OAuthError(
      "invalid_client_metadata",
      "client_name must be a string.",
    );
  }
  const name = value.trim();
  if (name.length === 0) return "MCP client";
  if (name.length > maxClientNameLength) {
    throw new OAuthError(
      "invalid_client_metadata",
      `client_name must be at most ${maxClientNameLength} characters.`,
    );
  }
  return name;
}

function validateMetadata(body: Record<string, unknown>): void {
  if (body.token_endpoint_auth_method !== undefined) {
    if (body.token_endpoint_auth_method !== "none") {
      throw new OAuthError(
        "invalid_client_metadata",
        "Only public clients using token_endpoint_auth_method=none are supported.",
      );
    }
  }

  if (body.grant_types !== undefined) {
    if (
      !Array.isArray(body.grant_types) ||
      !body.grant_types.every(
        (grant) => grant === "authorization_code" || grant === "refresh_token",
      )
    ) {
      throw new OAuthError(
        "invalid_client_metadata",
        "Supported grant types are authorization_code and refresh_token.",
      );
    }
  }

  if (body.response_types !== undefined) {
    if (
      !Array.isArray(body.response_types) ||
      body.response_types.length !== 1 ||
      body.response_types[0] !== "code"
    ) {
      throw new OAuthError(
        "invalid_client_metadata",
        "The only supported response type is code.",
      );
    }
  }
}

export interface ClientStore {
  createClient: (data: {
    clientId: string;
    name: string;
    redirectUris: string[];
  }) => Promise<{
    clientId: string;
    name: string;
    redirectUris: string[];
    createdAt: Date;
  }>;
}

const defaultClientStore: ClientStore = {
  createClient: (data) => prisma.mcpOAuthClient.create({ data }),
};

export async function registerClient(
  body: Record<string, unknown>,
  store: ClientStore = defaultClientStore,
) {
  validateMetadata(body);
  const redirectUris = validateRedirectUris(body.redirect_uris);
  const name = validateClientName(body.client_name);
  const clientId = `mcp_client_${randomBytes(clientIdBytes).toString("base64url")}`;

  const created = await store.createClient({ clientId, name, redirectUris });

  return {
    client_id: created.clientId,
    client_id_issued_at: Math.floor(created.createdAt.getTime() / 1000),
    client_name: created.name,
    redirect_uris: created.redirectUris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    scope: "admin:read admin:write",
  };
}

export async function findClient(
  clientId: string,
): Promise<RegisteredClient | null> {
  if (!clientId) return null;
  return prisma.mcpOAuthClient.findUnique({
    where: { clientId },
    select: {
      clientId: true,
      name: true,
      redirectUris: true,
      createdAt: true,
    },
  });
}

export async function touchClient(clientId: string): Promise<void> {
  try {
    await prisma.mcpOAuthClient.update({
      where: { clientId },
      data: { lastUsedAt: new Date() },
    });
  } catch {}
}
