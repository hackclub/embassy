import type { Role } from "@/generated/prisma/client";
import { hasRole } from "@/lib/org";

export type McpScope = "admin:read" | "admin:write";

export interface McpActor {
  userId: string;
  role: Role;
  scopes: McpScope[];
  tokenId: string;
  tokenName: string;
  expiresAt: Date | null;
}

export function hasMcpScope(actor: McpActor, scope: McpScope): boolean {
  return actor.scopes.includes(scope);
}

export function requireMcpScope(actor: McpActor, scope: McpScope): void {
  if (!hasMcpScope(actor, scope)) {
    throw new Error(`This token is missing the ${scope} scope.`);
  }
}

export function isAdminActor(actor: McpActor): boolean {
  return hasRole(actor.role, "ADMIN");
}

export function isSuperadminActor(actor: McpActor): boolean {
  return hasRole(actor.role, "SUPERADMIN");
}

export function toolResult<T extends Record<string, unknown>>(value: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: value,
  };
}

export function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function excerpt(value: string, length = 280): string {
  if (value.length <= length) return value;
  return `${value.slice(0, length).trimEnd()}…`;
}

export function pageArgs(limit?: number, offset?: number) {
  const take = Math.min(Math.max(limit ?? 20, 1), 100);
  const skip = Math.max(offset ?? 0, 0);
  return { take, skip, limit: take, offset: skip };
}

export function page<T>(
  items: T[],
  total: number,
  limit: number,
  offset: number,
) {
  return {
    items,
    total,
    hasMore: offset + items.length < total,
    limit,
    offset,
  };
}
