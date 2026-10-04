import { auth } from "@/auth";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { Role, OrgRole } from "../generated/prisma/client";
import { auditLog } from "./audit";
import { isAuthBypassEnabled, bypassRole, BYPASS_USER } from "./bypass";
import { setSentryUserContext, captureAPIError } from "./sentry";
import logger from "./logger";
import { hash, verify } from "@node-rs/argon2";

export type { Role, OrgRole };

export const ROLE_RANK: Record<Role, number> = {
  PARTICIPANT: 0,
  ORGANIZER: 1,
  ADMIN: 2,
  SUPERADMIN: 3,
};

/**
 * Personal identity data: legal name, date of birth, home address, recipient
 * photo and emergency contact.
 *
 * Deliberately narrower than `hasRole(role, "ADMIN")`. ADMIN runs the programme
 * and legitimately needs email, role, Slack/HCA/Hackatime ids, credits and
 * timestamps — none of which identify a maker as a person. Anything that does
 * is SUPERADMIN-only, so an admin account (or a compromised one) cannot read the
 * identity of the makers it administers.
 */
export function hasPIIAccess(role: Role): boolean {
  return hasRole(role, "SUPERADMIN");
}

/** Stands in for a PII field the caller may not see. */
export const REDACTED = "withheld";

export function redactForRole<T>(value: T | null | undefined, canView: boolean): T | null {
  if (canView) return value ?? null;
  return value === null || value === undefined ? null : (REDACTED as T);
}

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

/**
 * True when this process is a developer's own machine.
 *
 * Deliberately anchored on the *configured* AUTH_URL rather than the inbound
 * `Host` header, which any client controls. The previous check handed an
 * unauthenticated SUPERADMIN to anyone sending `Host: localhost` on any
 * non-production deployment with ADMIN_BYPASS enabled, and bypassRole()
 * defaulted that role to SUPERADMIN.
 */
function isLocalDeployment(): boolean {
  const configured = (process.env.AUTH_URL ?? "").trim();
  if (!configured) return false;
  try {
    const hostname = new URL(configured).hostname.toLowerCase();
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "0.0.0.0"
    );
  } catch {
    return false;
  }
}

export async function getCurrentUserImpl() {
  let session;
  try {
    session = await auth();
  } catch (err) {
    // Fail closed: a tampered or rotated AUTH_SECRET, or an adapter outage, must
    // not resolve to a usable identity. But never *silently* — swallowing this
    // made a blanket auth failure indistinguishable from a normal anonymous
    // visit: every logged-in user quietly logged out with no 500 and no alert.
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      "auth_session_resolution_failed",
    );
    try {
      captureAPIError(err instanceof Error ? err : new Error(String(err)), {
        endpoint: "auth/session",
        method: "SESSION",
      });
    } catch {
      // Reporting must never be able to break the auth path itself.
    }
    session = null;
  }
  if (session?.user?.id) return session.user;

  if (isAuthBypassEnabled() && isLocalDeployment()) {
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

/**
 * Request-scoped. Layouts and pages both need the caller, and
 * `getCurrentUserWithRole` needs it again for the role lookup, so without this
 * every authenticated render paid two or three identical `auth()` calls.
 * `cache()` is keyed on the React request, so it is safe for reads like this —
 * anything that must observe cross-request state belongs outside it.
 */
export const getCurrentUser = cache(getCurrentUserImpl);

/** Users already audited for env-var superadmin elevation in this process. */
const superadminEscalationAudited = new Set<string>();

async function getCurrentUserWithRoleImpl(): Promise<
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

  setSentryUserContext({ id: user.id, role });

  const email = user.email?.toLowerCase().trim();
  if (email && SUPERADMIN_EMAILS.includes(email) && role === "PARTICIPANT") {
    // The DB row is deliberately left as PARTICIPANT: persisting the elevation
    // would make it impossible to revoke by removing the env var. That means
    // this branch re-evaluates on every call, so the audit write is bounded to
    // once per user per process rather than once per request.
    if (!superadminEscalationAudited.has(user.id)) {
      superadminEscalationAudited.add(user.id);
      logger.warn(
        // No email: pino writes to an unrotated stdout stream, and this file's
        // own policy (see the hashing helpers in lib/audit.ts) is to correlate
        // on a hash rather than store the address. The userId is sufficient to
        // correlate, and auditLog() below hashes the email in its description.
        { userId: user.id },
        "SUPERADMIN_EMAILS granting SUPERADMIN via env var (DB role: PARTICIPANT)",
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
    }
    role = "SUPERADMIN";
  }

  return { ...user, role };
}

export const getCurrentUserWithRole = cache(getCurrentUserWithRoleImpl);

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
    prefix: key.slice(0, API_KEY_PREFIX_LEN),
    display: key.slice(-4),
    expiresAt: new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000),
    scopes,
  };
}

export async function generateApiKeyWithHash(): Promise<GeneratedApiKey> {
  return generateApiKeyWithExpiry();
}

