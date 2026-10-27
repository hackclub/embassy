import { prisma } from "@/lib/prisma";
import { hasRole } from "@/lib/org";
import {
  isAllowedResource,
  mcpScopes,
  protectedResourceMetadataUrl,
  scopeString,
} from "./oauth/config";
import {
  findTokenByPrefix,
  isMcpTokenShaped,
  normaliseScopes,
  tokenPrefix,
  verifyMcpTokenHash,
} from "./tokens";
import type { McpActor } from "./shared";

const lastUsedThrottleMs = 5 * 60 * 1000;

export interface McpAuthSuccess {
  actor: McpActor;
  token: string;
}

function challenge(message: string, status: 401 | 403): Response {
  const parts = [
    'realm="embassy-mcp"',
    `resource_metadata="${protectedResourceMetadataUrl()}"`,
  ];
  if (status === 403) {
    parts.push(
      'error="insufficient_scope"',
      `scope="${scopeString(mcpScopes)}"`,
    );
  }
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer ${parts.join(", ")}`,
    },
  });
}

export interface McpAuthDeps {
  findTokenByPrefix: (prefix: string) => Promise<McpTokenLookup | null>;
  verifyMcpTokenHash: (token: string, digest: string) => Promise<boolean>;
  touchToken: (args: {
    where: { id: string };
    data: { lastUsedAt: Date };
  }) => Promise<unknown>;
}

type McpTokenLookup = NonNullable<
  Awaited<ReturnType<typeof findTokenByPrefix>>
>;

const defaultDeps: McpAuthDeps = {
  findTokenByPrefix,
  verifyMcpTokenHash,
  touchToken: (args) => prisma.mcpToken.update(args),
};

async function touchLastUsed(
  deps: McpAuthDeps,
  id: string,
  lastUsedAt: Date | null,
): Promise<void> {
  if (lastUsedAt && Date.now() - lastUsedAt.getTime() < lastUsedThrottleMs)
    return;
  try {
    await deps.touchToken({ where: { id }, data: { lastUsedAt: new Date() } });
  } catch {}
}

export async function authenticateMcpRequest(
  request: Request,
  deps: McpAuthDeps = defaultDeps,
): Promise<McpAuthSuccess | Response> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim() ?? "";

  if (!token) return challenge("Missing bearer token.", 401);
  if (!isMcpTokenShaped(token)) return challenge("Invalid bearer token.", 401);

  const record = await deps.findTokenByPrefix(tokenPrefix(token));
  if (!record) return challenge("Invalid bearer token.", 401);
  if (!(await deps.verifyMcpTokenHash(token, record.tokenHash))) {
    return challenge("Invalid bearer token.", 401);
  }
  if (record.revokedAt) return challenge("This token has been revoked.", 401);
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
    return challenge("This token has expired.", 401);
  }
  if (record.audience && !isAllowedResource(record.audience)) {
    return challenge("This token was issued for another resource.", 401);
  }
  if (!hasRole(record.user.role, "ADMIN")) {
    return challenge("This token does not belong to an admin.", 403);
  }

  await touchLastUsed(deps, record.id, record.lastUsedAt);

  return {
    token,
    actor: {
      userId: record.userId,
      role: record.user.role,
      scopes: normaliseScopes(record.scopes),
      tokenId: record.id,
      tokenName: record.name,
      expiresAt: record.expiresAt,
    },
  };
}
