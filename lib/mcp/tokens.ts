import { hash, verify } from "@node-rs/argon2";
import { prisma } from "@/lib/prisma";
import type { McpScope } from "./shared";

const tokenScheme = "mcp_";
const lookupPrefixLength = 12;
const tokenBytes = 32;

const hashOptions = {
  memoryCost: 19456,
  timeCost: 2,
  outputLen: 32,
  parallelism: 1,
} as const;

export interface GeneratedMcpToken {
  token: string;
  hash: string;
  prefix: string;
  display: string;
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(tokenBytes));
  return `${tokenScheme}${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function generateMcpToken(): Promise<GeneratedMcpToken> {
  const token = randomToken();
  return {
    token,
    hash: await hash(token, hashOptions),
    prefix: token.slice(0, lookupPrefixLength),
    display: token.slice(-4),
  };
}

export async function verifyMcpTokenHash(
  token: string,
  digest: string,
): Promise<boolean> {
  try {
    return await verify(digest, token);
  } catch {
    return false;
  }
}

export function isMcpTokenShaped(token: string): boolean {
  return new RegExp(`^${tokenScheme}[0-9a-f]{${tokenBytes * 2}}$`).test(token);
}

export function tokenPrefix(token: string): string {
  return token.slice(0, lookupPrefixLength);
}

export function normaliseScopes(value: string[]): McpScope[] {
  return value.filter(
    (scope): scope is McpScope =>
      scope === "admin:read" || scope === "admin:write",
  );
}

export async function findTokenByPrefix(prefix: string) {
  return prisma.mcpToken.findUnique({
    where: { tokenPrefix: prefix },
    include: { user: { select: { id: true, role: true } } },
  });
}
