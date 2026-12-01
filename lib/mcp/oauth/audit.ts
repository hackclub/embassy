import { auditLogSafe } from "@/lib/audit";
import logger from "@/lib/logger";
import type { McpScope } from "@/lib/mcp/shared";

export async function auditTokenIssued(input: {
  tokenId: string;
  userId: string;
  clientId: string;
  scopes: McpScope[];
  resource: string | null;
  grantType: "authorization_code" | "refresh_token";
  familyId: string;
}): Promise<void> {
  await auditLogSafe({
    entityType: "McpToken",
    entityId: input.tokenId,
    action: "MCP_OAUTH_TOKEN_ISSUED",
    actor: input.userId,
    actorType: "ADMIN",
    afterValue: {
      clientId: input.clientId,
      scopes: input.scopes,
      resource: input.resource,
      grantType: input.grantType,
      familyId: input.familyId,
    },
    description: `Issued OAuth access token via ${input.grantType}`,
  });
}

export async function auditTokenRevoked(input: {
  entityType: string;
  entityId: string;
  userId: string;
  clientId: string;
  kind: "refresh_token" | "access_token";
}): Promise<void> {
  await auditLogSafe({
    entityType: input.entityType,
    entityId: input.entityId,
    action: "MCP_OAUTH_TOKEN_REVOKED",
    actor: input.userId,
    actorType: "API",
    beforeValue: { clientId: input.clientId, kind: input.kind },
    description: `Revoked OAuth ${input.kind} via the revocation endpoint`,
  });
}

export async function auditRefreshReplay(input: {
  userId: string;
  clientId: string;
  familyId: string;
  revokedCount: number;
  requestClientId: string;
}): Promise<void> {
  logger.warn(
    {
      clientId: input.clientId,
      userId: input.userId,
      familyId: input.familyId,
      revokedCount: input.revokedCount,
    },
    "mcp oauth refresh token replay detected; family revoked",
  );
  await auditLogSafe({
    entityType: "McpOAuthRefreshToken",
    entityId: input.familyId,
    action: "MCP_OAUTH_FAMILY_REVOKED_REPLAY",
    actor: input.userId,
    actorType: "SYSTEM",
    afterValue: {
      clientId: input.clientId,
      familyId: input.familyId,
      revokedCount: input.revokedCount,
      requestClientId: input.requestClientId,
    },
    description: "Revoked OAuth refresh token family after a rotated token was replayed",
  });
}
