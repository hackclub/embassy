import { auth } from "@/auth";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import type { Role, OrgRole } from "../generated/prisma/client";
import { auditLog } from "./audit";
import { isAuthBypassEnabled, bypassRole, BYPASS_USER } from "./bypass";
import { setSentryUserContext } from "./sentry";
import { hash, verify } from "@node-rs/argon2";

export type { Role, OrgRole };

export const ROLE_RANK: Record<Role, number> = {
  PARTICIPANT: 0,
  ORGANIZER: 1,
  ADMIN: 2,
  SUPERADMIN: 3,
};

export const ROLE_LABEL: Record<Role, string> = {
  PARTICIPANT: "Participant",
  ORGANIZER: "Organizer",
  ADMIN: "Admin",
  SUPERADMIN: "Superadmin",
};

export function hasRole(role: Role, minRole: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

const SUPERADMIN_EMAILS = (process.env.SUPERADMIN_EMAILS ?? "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

export function isSuperadminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return SUPERADMIN_EMAILS.includes(email.toLowerCase().trim());
}

// Defense-in-depth for ADMIN_BYPASS: the synthetic superadmin identity is only
// honored for requests that actually arrive on the local interface. A dev
// server that (mis)binds to a LAN address, or a preview deploy with the flag
// left on, then can't be driven as SUPERADMIN by remote clients — the request
// Host has to be loopback.
async function isLocalRequest(): Promise<boolean> {
  try {
    const h = await headers();
    const host = (h.get("host") ?? "").trim().toLowerCase();
    const hostname = host.replace(/^\[|\]$/g, "").split(":")[0];
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]" ||
      hostname === ""
    );
  } catch {
    return false;
  }
}

export async function getCurrentUser() {
  // A stale or un-decryptable session cookie makes auth() throw
  // (JWTSessionError). Treat that the same as "signed out" instead of 500ing
  // the whole page — layout and Header both call this.
  let session;
  try {
    session = await auth();
  } catch {
    session = null;
  }
  if (session?.user?.id) return session.user;

  // upsert the synthetic bypass user so FKs keep working
  if (isAuthBypassEnabled() && (await isLocalRequest())) {
    await prisma.user.upsert({
      where: { id: BYPASS_USER.id },
      update: { role: bypassRole() },
      create: {
        id: BYPASS_USER.id,
        name: BYPASS_USER.name,
        email: BYPASS_USER.email,
        role: bypassRole(),
      },
    });
    return BYPASS_USER;
  }

  return null;
}

export async function getCurrentUserWithRole(): Promise<
  (NonNullable<Awaited<ReturnType<typeof getCurrentUser>>> & { role: Role }) | null
> {
  const user = await getCurrentUser();
  if (!user) return null;

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { role: true },
  });
  if (!dbUser) return null;

  let role = dbUser.role;

  setSentryUserContext({ id: user.id, email: user.email ?? undefined, role });

  const email = user.email?.toLowerCase().trim();
  if (email && SUPERADMIN_EMAILS.includes(email) && role === "PARTICIPANT") {
    console.warn(
      `[SUPERADMIN_EMAILS] Granting SUPERADMIN via env var for ${email} (DB role: ${role})`
    );
    await auditLog({
      entityType: "User",
      entityId: user.id,
      action: "ROLE_ESCALATED_VIA_ENV",
      actor: user.id,
      actorType: "SYSTEM",
      beforeValue: { role },
      afterValue: { role: "SUPERADMIN", source: "SUPERADMIN_EMAILS" },
      description: `SUPERADMIN granted via SUPERADMIN_EMAILS env var for ${email}`,
    });
    role = "SUPERADMIN";
  }

  return { ...user, role };
}

export async function getOrgForUser(userId: string) {
  const membership = await prisma.orgMember.findFirst({
    where: { userId },
    orderBy: { id: "asc" },
    include: {
      org: {
        include: {
          orders: {
            orderBy: { createdAt: "desc" },
            include: {
              user: { select: { name: true, email: true } },
              ysws: { select: { name: true } },
            },
          },
          ysws: {
            select: { apiKeyDisplay: true, name: true, slug: true },
          },
        },
      },
    },
  });
  return membership?.org ?? null;
}

export async function isOrgMember(userId: string, orgId: string): Promise<boolean> {
  const membership = await prisma.orgMember.findUnique({
    where: { orgId_userId: { orgId, userId } },
  });
  return membership !== null;
}

export const API_KEY_PREFIX_LEN = 8;

function randomApiKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return (
    "wom_" +
    Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
  );
}

export async function generateApiKeyHash(key: string): Promise<string> {
  return hash(key, {
    memoryCost: 19456,
    timeCost: 2,
    outputLen: 32,
    parallelism: 1,
  });
}

export async function verifyApiKeyHash(plainKey: string, keyHash: string): Promise<boolean> {
  return verify(keyHash, plainKey);
}

export interface GeneratedApiKey {
  key: string;
  hash: string;
  prefix: string;
  display: string;
  expiresAt: Date | null;
  scopes: string[];
}

export async function generateApiKeyWithExpiry(
  scopes: string[] = ["orders:read", "orders:write"],
  expiresInDays: number = 365
): Promise<GeneratedApiKey> {
  const key = randomApiKey();
  return {
    key,
    hash: await generateApiKeyHash(key),
    // indexed for fast key lookup; first 8 of 48 random chars
    prefix: key.slice(0, API_KEY_PREFIX_LEN),
    display: key.slice(-4),
    expiresAt: new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000),
    scopes,
  };
}

export async function generateApiKeyWithHash(): Promise<GeneratedApiKey> {
  return generateApiKeyWithExpiry();
}
