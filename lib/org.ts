import { auth } from "@/auth";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { Role, OrgRole } from "../generated/prisma/client";
import { auditLog } from "./audit";
import { isAuthBypassEnabled, bypassRole, isBypassUser, BYPASS_USER } from "./bypass";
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

declare const piiAccessBrand: unique symbol;

/**
 * Proof that a role sits in the PII tier.
 *
 * It is a branded boolean, so it is assignable everywhere a boolean is, and
 * nothing breaks. What it buys is the other direction: a bare `true` or a
 * `boolean` will not satisfy it. `redactForRole` takes this, so a page cannot
 * render a legal name by writing `redactForRole(name, true)` or by passing
 * `hasRole(role, "ADMIN")` where the PII tier is meant. The only way to hold
 * one is to ask `hasPIIAccess`.
 */
export type PIIAccess = boolean & { readonly [piiAccessBrand]: true };

export function hasPIIAccess(role: Role): PIIAccess {
  return hasRole(role, "SUPERADMIN") as PIIAccess;
}

declare const piiValueBrand: unique symbol;

/**
 * A string that has cleared the PII tier, so a legal name or an address is not
 * interchangeable with a label. `piiValueFor` is the only thing that mints one,
 * and it mints `null` for any role outside the tier.
 */
export type PIIValue = string & { readonly [piiValueBrand]: true };

export function piiValueFor(
  role: Role,
  value: string | null | undefined,
): PIIValue | null {
  if (!hasPIIAccess(role)) return null;
  return value == null ? null : (value as PIIValue);
}

/**
 * Which orgs an actor may see rows for.
 *
 * `null` means every org, and only SUPERADMIN and the local bypass identity get
 * it. An array means exactly those orgs, and an empty array means none, which is
 * the correct answer for an admin who belongs to no org.
 *
 * This exists because the read and write paths disagreed. Every order write went
 * through `requireOrderAccess`, which checks org membership, while the order list
 * and the order detail page queried with no `where` clause at all. An ADMIN could
 * therefore read every order in every program while being unable to change any of
 * them. Reads need the same scoping writes have always had.
 *
 * `lib/order-batches.ts` and `app/actions/passport-batches.ts` each had their own
 * copy of this logic before it moved here. They still have them; point them at
 * this one.
 */
export async function orgScopeForActor(actor: {
  id: string;
  role: Role;
}): Promise<string[] | null> {
  if (hasRole(actor.role, "SUPERADMIN") || isBypassUser(actor.id)) return null;
  const memberships = await prisma.orgMember.findMany({
    where: { userId: actor.id },
    select: { orgId: true },
  });
  return memberships.map((m) => m.orgId);
}

/** A Prisma `where` fragment restricting a query to the actor's orgs. */
export function orgScopeWhere(
  scope: string[] | null,
  column = "orgId",
): Record<string, unknown> {
  if (scope === null) return {};
  return { [column]: { in: scope } };
}

export const REDACTED = "withheld";

export function redactForRole(
  value: PIIValue | string | null | undefined,
  canView: PIIAccess,
): string | null {
  if (canView) return value ?? null;
  return value === null || value === undefined ? null : REDACTED;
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

export const getCurrentUser = cache(getCurrentUserImpl);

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
    if (!superadminEscalationAudited.has(user.id)) {
      superadminEscalationAudited.add(user.id);
      logger.warn(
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

