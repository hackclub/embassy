import { hasRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import {
  findTokenByPrefix,
  generateMcpToken,
  isMcpTokenShaped,
  tokenPrefix,
  verifyMcpTokenHash,
} from "@/lib/mcp/tokens";
import type { McpScope } from "@/lib/mcp/shared";
import {
  auditRefreshReplay,
  auditTokenIssued,
  auditTokenRevoked,
} from "./audit";
import { findClient, touchClient, type RegisteredClient } from "./clients";
import { canonicalResource, isAllowedResource } from "./config";
import { OAuthError } from "./http";
import { hashOpaqueToken, randomOpaqueToken } from "./opaque";
import { verifyPkce } from "./pkce";

export const accessTokenTtlSeconds = 60 * 60;
export const refreshTokenTtlDays = 30;
// A family of rotated refresh tokens dies 90 days after its first issuance, so
// an old stolen token cannot keep the chain alive forever.
export const refreshTokenFamilyTtlDays = 90;

const accessTokenTtlMs = accessTokenTtlSeconds * 1000;
const refreshTokenTtlMs = refreshTokenTtlDays * 24 * 60 * 60 * 1000;
const refreshTokenFamilyTtlMs = refreshTokenFamilyTtlDays * 24 * 60 * 60 * 1000;

export interface TokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

interface PreparedTokens {
  accessToken: string;
  accessHash: string;
  accessPrefix: string;
  accessDisplay: string;
  refreshToken: string;
  refreshHash: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

function tokenName(clientName: string): string {
  return `OAuth: ${clientName}`.slice(0, 60);
}

async function prepareTokens(): Promise<PreparedTokens> {
  const access = await generateMcpToken();
  const refreshToken = randomOpaqueToken("mcp_rt_");
  return {
    accessToken: access.token,
    accessHash: access.hash,
    accessPrefix: access.prefix,
    accessDisplay: access.display,
    refreshToken,
    refreshHash: hashOpaqueToken(refreshToken),
    accessExpiresAt: new Date(Date.now() + accessTokenTtlMs),
    refreshExpiresAt: new Date(Date.now() + refreshTokenTtlMs),
  };
}

function tokenResponse(
  tokens: PreparedTokens,
  scopes: McpScope[],
): TokenResponse {
  return {
    access_token: tokens.accessToken,
    token_type: "Bearer",
    expires_in: accessTokenTtlSeconds,
    refresh_token: tokens.refreshToken,
    scope: scopes.join(" "),
  };
}

async function assertAdmin(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (!user || !hasRole(user.role, "ADMIN")) {
    throw new OAuthError(
      "invalid_grant",
      "This account no longer has admin access.",
    );
  }
}

async function requireClientAndResource(
  clientId: string,
  resource: string | null,
): Promise<{ client: RegisteredClient; resource: string }> {
  const client = await findClient(clientId);
  if (!client) {
    throw new OAuthError("invalid_client", "Unknown OAuth client.", 401);
  }
  if (resource === null) {
    throw new OAuthError(
      "invalid_target",
      "The requested resource is not supported.",
    );
  }
  return { client, resource };
}

async function familyRefreshExpiry(
  familyId: string,
  fallback: Date,
): Promise<Date> {
  const birth = await prisma.mcpOAuthRefreshToken.aggregate({
    where: { familyId },
    _min: { createdAt: true },
  });
  const familyBirth = birth._min.createdAt ?? fallback;
  const cap = new Date(familyBirth.getTime() + refreshTokenFamilyTtlMs);
  const sliding = new Date(Date.now() + refreshTokenTtlMs);
  return sliding < cap ? sliding : cap;
}

export async function exchangeAuthorizationCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
  resource: string | null;
}): Promise<TokenResponse> {
  const record = await prisma.mcpOAuthCode.findUnique({
    where: { codeHash: hashOpaqueToken(input.code) },
  });
  if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
    throw new OAuthError(
      "invalid_grant",
      "The authorization code is invalid or expired.",
    );
  }
  if (record.clientId !== input.clientId) {
    throw new OAuthError(
      "invalid_grant",
      "The authorization code belongs to another client.",
    );
  }
  if (record.redirectUri !== input.redirectUri) {
    throw new OAuthError(
      "invalid_grant",
      "redirect_uri does not match the authorization request.",
    );
  }
  if (!verifyPkce(input.codeVerifier, record.codeChallenge)) {
    throw new OAuthError("invalid_grant", "PKCE verification failed.");
  }

  let resource = record.resource;
  if (input.resource !== null) {
    const requested = canonicalResource(input.resource);
    if (!requested || !isAllowedResource(input.resource)) {
      throw new OAuthError(
        "invalid_target",
        "The requested resource is not supported.",
      );
    }
    if (requested !== record.resource) {
      throw new OAuthError(
        "invalid_grant",
        "The resource does not match the authorization request.",
      );
    }
    resource = requested;
  }

  await assertAdmin(record.userId);
  const { client } = await requireClientAndResource(input.clientId, resource);
  const scopes = record.scopes.filter(
    (scope): scope is McpScope =>
      scope === "admin:read" || scope === "admin:write",
  );
  const tokens = await prepareTokens();
  const familyId = crypto.randomUUID();

  const accessTokenId = await prisma.$transaction(async (transaction) => {
    const claimed = await transaction.mcpOAuthCode.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new OAuthError(
        "invalid_grant",
        "The authorization code was already used.",
      );
    }
    const accessToken = await transaction.mcpToken.create({
      data: {
        userId: record.userId,
        name: tokenName(client.name),
        tokenHash: tokens.accessHash,
        tokenPrefix: tokens.accessPrefix,
        tokenDisplay: tokens.accessDisplay,
        scopes,
        audience: resource,
        oauthClientId: record.clientId,
        expiresAt: tokens.accessExpiresAt,
      },
      select: { id: true },
    });
    await transaction.mcpOAuthRefreshToken.create({
      data: {
        tokenHash: tokens.refreshHash,
        clientId: record.clientId,
        userId: record.userId,
        scopes,
        resource,
        expiresAt: tokens.refreshExpiresAt,
        familyId,
      },
    });
    return accessToken.id;
  });

  await auditTokenIssued({
    tokenId: accessTokenId,
    userId: record.userId,
    clientId: record.clientId,
    scopes,
    resource,
    grantType: "authorization_code",
    familyId,
  });
  await touchClient(client.clientId);
  return tokenResponse(tokens, scopes);
}

export function narrowScopes(
  storedScopes: McpScope[],
  requested: string | null,
): McpScope[] {
  let scopes = storedScopes;
  if (requested !== null) {
    const requestedScopes = requested.split(/\s+/).filter(Boolean);
    const unknownScope = requestedScopes.some(
      (scope) =>
        (scope !== "admin:read" && scope !== "admin:write") ||
        !storedScopes.includes(scope),
    );
    if (requestedScopes.length === 0 || unknownScope) {
      throw new OAuthError(
        "invalid_scope",
        "The requested scope is not available.",
      );
    }
    scopes = storedScopes.filter((scope) => requestedScopes.includes(scope));
  }
  if (scopes.includes("admin:write") && !scopes.includes("admin:read")) {
    scopes = ["admin:read", ...scopes];
  }
  return scopes;
}

export async function exchangeRefreshToken(input: {
  refreshToken: string;
  clientId: string;
  resource: string | null;
  scope: string | null;
}): Promise<TokenResponse> {
  const record = await prisma.mcpOAuthRefreshToken.findUnique({
    where: { tokenHash: hashOpaqueToken(input.refreshToken) },
  });
  if (!record) {
    throw new OAuthError(
      "invalid_grant",
      "The refresh token is invalid or expired.",
    );
  }
  if (record.revokedAt) {
    // A rotated token presented again means someone else holds a copy; kill
    // every still-active token in the family so the theft cannot be replayed.
    const revoked = await prisma.mcpOAuthRefreshToken.updateMany({
      where: { familyId: record.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await prisma.mcpToken.updateMany({
      where: { userId: record.userId, oauthClientId: record.clientId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await auditRefreshReplay({
      userId: record.userId,
      clientId: record.clientId,
      familyId: record.familyId,
      revokedCount: revoked.count,
      requestClientId: input.clientId,
    });
    throw new OAuthError(
      "invalid_grant",
      "The refresh token was already used.",
    );
  }
  if (record.expiresAt.getTime() <= Date.now()) {
    throw new OAuthError(
      "invalid_grant",
      "The refresh token is invalid or expired.",
    );
  }
  if (record.clientId !== input.clientId) {
    throw new OAuthError(
      "invalid_grant",
      "The refresh token belongs to another client.",
    );
  }

  let resource = record.resource;
  if (input.resource !== null) {
    const requested = canonicalResource(input.resource);
    if (!requested || !isAllowedResource(input.resource)) {
      throw new OAuthError(
        "invalid_target",
        "The requested resource is not supported.",
      );
    }
    if (requested !== record.resource) {
      throw new OAuthError(
        "invalid_grant",
        "The resource does not match the refresh token.",
      );
    }
    resource = requested;
  }

  const storedScopes = record.scopes.filter(
    (scope): scope is McpScope =>
      scope === "admin:read" || scope === "admin:write",
  );
  const scopes = narrowScopes(storedScopes, input.scope);

  await assertAdmin(record.userId);
  const { client } = await requireClientAndResource(input.clientId, resource);
  const tokens = await prepareTokens();
  const refreshExpiresAt = await familyRefreshExpiry(
    record.familyId,
    record.createdAt,
  );

  const accessTokenId = await prisma.$transaction(async (transaction) => {
    const claimed = await transaction.mcpOAuthRefreshToken.updateMany({
      where: { id: record.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new OAuthError(
        "invalid_grant",
        "The refresh token was already used.",
      );
    }
    const accessToken = await transaction.mcpToken.create({
      data: {
        userId: record.userId,
        name: tokenName(client.name),
        tokenHash: tokens.accessHash,
        tokenPrefix: tokens.accessPrefix,
        tokenDisplay: tokens.accessDisplay,
        scopes,
        audience: resource,
        oauthClientId: record.clientId,
        expiresAt: tokens.accessExpiresAt,
      },
      select: { id: true },
    });
    await transaction.mcpOAuthRefreshToken.create({
      data: {
        tokenHash: tokens.refreshHash,
        clientId: record.clientId,
        userId: record.userId,
        scopes,
        resource,
        expiresAt: refreshExpiresAt,
        familyId: record.familyId,
      },
    });
    return accessToken.id;
  });

  await auditTokenIssued({
    tokenId: accessTokenId,
    userId: record.userId,
    clientId: record.clientId,
    scopes,
    resource,
    grantType: "refresh_token",
    familyId: record.familyId,
  });
  await touchClient(client.clientId);
  return tokenResponse(tokens, scopes);
}

export async function revokeOAuthRefreshTokens(
  userId: string,
  clientId: string,
): Promise<void> {
  await prisma.mcpOAuthRefreshToken.updateMany({
    where: { userId, clientId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeOAuthToken(
  token: string,
  clientId: string,
): Promise<void> {
  if (token.startsWith("mcp_rt_")) {
    const hash = hashOpaqueToken(token);
    const row = await prisma.mcpOAuthRefreshToken.findUnique({
      where: { tokenHash: hash },
      select: { id: true, userId: true, clientId: true, revokedAt: true },
    });
    const result = await prisma.mcpOAuthRefreshToken.updateMany({
      where: { tokenHash: hash, clientId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (row && result.count > 0) {
      await auditTokenRevoked({
        entityType: "McpOAuthRefreshToken",
        entityId: row.id,
        userId: row.userId,
        clientId,
        kind: "refresh_token",
      });
    }
    return;
  }
  if (!isMcpTokenShaped(token)) return;
  const record = await findTokenByPrefix(tokenPrefix(token));
  if (!record || record.oauthClientId !== clientId) return;
  if (!(await verifyMcpTokenHash(token, record.tokenHash))) return;
  const result = await prisma.mcpToken.updateMany({
    where: { id: record.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await revokeOAuthRefreshTokens(record.userId, clientId);
  if (result.count > 0) {
    await auditTokenRevoked({
      entityType: "McpToken",
      entityId: record.id,
      userId: record.userId,
      clientId,
      kind: "access_token",
    });
  }
}
