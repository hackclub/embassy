import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import { hasPIIAccess, hasRole } from "@/lib/org";
import { nameSelectFor } from "@/lib/viewerNames";
import type { Role } from "@/generated/prisma/client";
import { generateMcpToken, normaliseScopes } from "./tokens";
import { revokeOAuthRefreshTokens } from "./oauth/tokens";
import type { McpScope } from "./shared";

export interface McpTokenActor {
  id: string;
  role: Role;
}

export interface CreatedMcpToken {
  id: string;
  name: string;
  token: string;
  scopes: McpScope[];
  expiresAt: Date;
}

const minExpiryDays = 7;
const maxExpiryDays = 365;

function assertAdmin(actor: McpTokenActor): void {
  if (!hasRole(actor.role, "ADMIN")) throw new Error("You need admin access.");
}

export async function createMcpToken(
  actor: McpTokenActor,
  input: { name: string; scopes: McpScope[]; expiresInDays: number },
): Promise<CreatedMcpToken> {
  assertAdmin(actor);

  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) {
    throw new Error("Token name must be 2–60 characters.");
  }
  if (
    !Number.isInteger(input.expiresInDays) ||
    input.expiresInDays < minExpiryDays ||
    input.expiresInDays > maxExpiryDays
  ) {
    throw new Error(
      `Expiry must be between ${minExpiryDays} and ${maxExpiryDays} days.`,
    );
  }

  const scopes = normaliseScopes(input.scopes);
  if (!scopes.includes("admin:read")) scopes.unshift("admin:read");

  const generated = await generateMcpToken();
  const expiresAt = new Date(
    Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000,
  );

  const record = await prisma.mcpToken.create({
    data: {
      userId: actor.id,
      name,
      tokenHash: generated.hash,
      tokenPrefix: generated.prefix,
      tokenDisplay: generated.display,
      scopes,
      expiresAt,
    },
  });

  await auditLog({
    entityType: "McpToken",
    entityId: record.id,
    action: "MCP_TOKEN_CREATED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: {
      name,
      scopes,
      expiresAt: expiresAt.toISOString(),
      display: generated.display,
    },
    description: `Created MCP token "${name}" (${generated.display})`,
  });

  return { id: record.id, name, token: generated.token, scopes, expiresAt };
}

export type McpTokenErrorKind = "notFound" | "conflict";

export class McpTokenError extends Error {
  constructor(
    message: string,
    readonly kind: McpTokenErrorKind,
  ) {
    super(message);
  }
}

export interface McpTokenRevoker {
  userId: string | null;
  auditActor: string;
  actorType: "ADMIN" | "API";
  canRevokeAny: boolean;
  auditExtra?: Record<string, unknown>;
}

export async function revokeMcpToken(
  actor: McpTokenActor,
  tokenId: string,
): Promise<void> {
  assertAdmin(actor);
  await revokeMcpTokenAs(
    {
      userId: actor.id,
      auditActor: actor.id,
      actorType: "ADMIN",
      canRevokeAny: hasRole(actor.role, "SUPERADMIN"),
    },
    tokenId,
  );
}

export async function revokeMcpTokenAs(
  actor: McpTokenRevoker,
  tokenId: string,
): Promise<void> {
  const record = await prisma.mcpToken.findUnique({
    where: { id: tokenId },
    select: {
      id: true,
      userId: true,
      name: true,
      revokedAt: true,
      oauthClientId: true,
    },
  });
  if (!record) throw new McpTokenError("That token no longer exists.", "notFound");
  if (record.userId !== actor.userId && !actor.canRevokeAny) {
    throw new McpTokenError("You can only revoke your own tokens.", "notFound");
  }
  if (record.revokedAt) {
    throw new McpTokenError("That token is already revoked.", "conflict");
  }

  await prisma.mcpToken.update({
    where: { id: tokenId },
    data: { revokedAt: new Date() },
  });

  if (record.oauthClientId) {
    await revokeOAuthRefreshTokens(record.userId, record.oauthClientId);
  }

  await auditLog({
    entityType: "McpToken",
    entityId: tokenId,
    action: "MCP_TOKEN_REVOKED",
    actor: actor.auditActor,
    actorType: actor.actorType,
    beforeValue: {
      name: record.name,
      userId: record.userId,
      oauthClientId: record.oauthClientId,
    },
    ...(actor.auditExtra ? { afterValue: actor.auditExtra } : {}),
    description: `Revoked MCP token "${record.name}"`,
  });
}

export async function listMcpTokens(actor: McpTokenActor) {
  assertAdmin(actor);
  return prisma.mcpToken.findMany({
    where: hasRole(actor.role, "SUPERADMIN") ? {} : { userId: actor.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      name: true,
      tokenDisplay: true,
      scopes: true,
      audience: true,
      oauthClientId: true,
      expiresAt: true,
      lastUsedAt: true,
      revokedAt: true,
      createdAt: true,
      user: {
        select: { ...nameSelectFor(hasPIIAccess(actor.role)), email: true },
      },
    },
  });
}
