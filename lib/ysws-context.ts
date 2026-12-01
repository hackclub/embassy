import { cache } from "react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole, verifyApiKeyHash, API_KEY_PREFIX_LEN } from "@/lib/org";
import { isBypassUser, isAuthBypassEnabled } from "@/lib/bypass";
import { auditLog } from "@/lib/audit";
import { getClientInfo } from "@/lib/request-id";
import { createLogger } from "@/lib/logger";
import type { Role, OrgRole } from "../generated/prisma/client";

const authzLogger = createLogger({ component: "api-auth" });

export interface YSWSContext {
  userId: string;
  role: Role;
  orgId: string | null;
  accessibleYSWSes: AccessibleYSWS[];
  activeYSWSId: string | null;
  activeYSWS: AccessibleYSWS | null;
}

export interface AccessibleYSWS {
  yswsId: string;
  yswsName: string;
  yswsSlug: string;
  yswsApiKeyDisplay: string | null;
  orgId: string;
  orgName: string;
  orgSlug: string;
  role: OrgRole;
  orderCount?: number;
  isActive: boolean;
}

export interface APIKeyContext {
  orgId: string;
  yswsId: string | null;
  actorId: string;
  actorType: "api" | "organizer" | "admin";
}

export type ApiScope = "orders:read" | "orders:write";

export const getYSWSContext = cache(async (): Promise<YSWSContext | null> => {
  const user = await getCurrentUserWithRole();
  if (!user) return null;
  if (!hasRole(user.role, "ORGANIZER") && !isBypassUser(user.id)) return null;

  if (hasRole(user.role, "ADMIN")) {
    const orgs = await prisma.org.findMany({
      where: isBypassUser(user.id)
        ? {}
        : { members: { some: { userId: user.id } } },
      include: {
        ysws: {
          where: { isActive: true },
          include: {
            _count: { select: { orders: true } },
            organizerMemberships: {
              where: { userId: user.id },
              select: { role: true },
            },
          },
        },
      },
    });

    const accessibleYSWSes: AccessibleYSWS[] = [];
    for (const org of orgs) {
      for (const ysws of org.ysws) {
        const membership = ysws.organizerMemberships[0];
        accessibleYSWSes.push({
          yswsId: ysws.id,
          yswsName: ysws.name,
          yswsSlug: ysws.slug,
          yswsApiKeyDisplay: ysws.apiKeyDisplay,
          orgId: org.id,
          orgName: org.name,
          orgSlug: org.slug,
          role: membership?.role ?? "ORGANIZER",
          orderCount: ysws._count.orders,
          isActive: ysws.isActive,
        });
      }
    }

    return {
      userId: user.id,
      role: user.role,
      orgId: orgs[0]?.id ?? null,
      accessibleYSWSes,
      activeYSWSId: accessibleYSWSes[0]?.yswsId ?? null,
      activeYSWS: accessibleYSWSes[0] ?? null,
    };
  }

  const memberships = await prisma.organizerYSWSMembership.findMany({
    where: { userId: user.id },
    include: {
      ysws: {
        include: {
          org: true,
          _count: { select: { orders: true } },
        },
      },
      org: true,
    },
  });

  const accessibleYSWSes: AccessibleYSWS[] = memberships
    .filter((m) => m.ysws?.isActive)
    .map((m) => ({
      yswsId: m.yswsId,
      yswsName: m.ysws!.name,
      yswsSlug: m.ysws!.slug,
      yswsApiKeyDisplay: m.ysws!.apiKeyDisplay,
      orgId: m.orgId,
      orgName: m.org!.name,
      orgSlug: m.org!.slug,
      role: m.role,
      orderCount: m.ysws!._count.orders,
      isActive: m.ysws!.isActive,
    }));

  return {
    userId: user.id,
    role: user.role,
    orgId: memberships[0]?.orgId ?? null,
    accessibleYSWSes,
    activeYSWSId: accessibleYSWSes[0]?.yswsId ?? null,
    activeYSWS: accessibleYSWSes[0] ?? null,
  };
});

export const verifyYSWSAccess = cache(async (
  userId: string,
  yswsId: string
): Promise<AccessibleYSWS | null> => {
  const user = await getCurrentUserWithRole();
  if (!user || user.id !== userId) return null;

  if (hasRole(user.role, "ADMIN")) {
    const ysws = await prisma.ySWS.findUnique({
      where: { id: yswsId },
      include: {
        org: true,
        organizerMemberships: {
          where: { userId },
          select: { role: true },
        },
      },
    });

    if (!ysws || !ysws.isActive || !ysws.orgId) return null;

    if (!isBypassUser(userId)) {
      const orgMember = await prisma.orgMember.findUnique({
        where: { orgId_userId: { orgId: ysws.orgId, userId } },
      });
      if (!orgMember) return null;
    }

    return {
      yswsId: ysws.id,
      yswsName: ysws.name,
      yswsSlug: ysws.slug,
      yswsApiKeyDisplay: ysws.apiKeyDisplay,
      orgId: ysws.orgId,
      orgName: ysws.org!.name,
      orgSlug: ysws.org!.slug,
      role: ysws.organizerMemberships[0]?.role ?? "ORGANIZER",
      isActive: ysws.isActive,
    };
  }

  if (!hasRole(user.role, "ORGANIZER")) return null;

  const membership = await prisma.organizerYSWSMembership.findFirst({
    where: { userId, yswsId },
    include: {
      ysws: { include: { org: true } },
      org: true,
    },
  });

  if (!membership || !membership.ysws?.isActive ||
      !membership.ysws.orgId || membership.orgId !== membership.ysws.orgId) return null;

  return {
    yswsId: membership.ysws.id,
    yswsName: membership.ysws.name,
    yswsSlug: membership.ysws.slug,
    yswsApiKeyDisplay: membership.ysws.apiKeyDisplay,
    orgId: membership.orgId,
    orgName: membership.org!.name,
    orgSlug: membership.org!.slug,
    role: membership.role,
    isActive: membership.ysws.isActive,
  };
});

const LAST_USED_THROTTLE_MS = 5 * 60 * 1000;

async function denied(
  req: Request,
  reason: string,
  yswsId: string | null = null,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const { ip, userAgent } = await getClientInfo(req);
  authzLogger.warn(
    { reason, yswsId: yswsId ?? undefined, ip, userAgent, ...extra },
    "request_auth_denied",
  );
  if (!yswsId) return;
  try {
    await auditLog({
      entityType: "ApiKey",
      entityId: yswsId,
      action: "API_KEY_AUTH_FAILED",
      actor: "api",
      actorType: "API",
      afterValue: { reason, ...extra },
      description: `API key rejected (${reason})`,
    });
  } catch {
  }
}

async function touchApiKeyLastUsed(yswsId: string, lastUsed: Date | null): Promise<void> {
  if (lastUsed && Date.now() - lastUsed.getTime() < LAST_USED_THROTTLE_MS) return;
  try {
    await prisma.ySWS.update({
      where: { id: yswsId },
      data: { apiKeyLastUsed: new Date() },
    });
  } catch (err) {
    authzLogger.warn(
      { err: err instanceof Error ? err.message : String(err), yswsId },
      "api_key_last_used_write_failed",
    );
  }
}

export async function resolveAPIKeyContext(
  req: Request,
  requiredScope?: ApiScope
): Promise<APIKeyContext | null> {
  const authHeader = req.headers.get("authorization");
  const apiKey = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : req.headers.get("x-api-key")?.trim() ?? null;

  if (apiKey) {
    if (!apiKey.startsWith("wom_") || apiKey.length < API_KEY_PREFIX_LEN + 8) {
      await denied(req, "malformed_key");
      return null;
    }

    const prefix = apiKey.slice(0, API_KEY_PREFIX_LEN);
    const candidates = await prisma.ySWS.findMany({
      where: { isActive: true, apiKeyPrefix: prefix },
      include: { org: true },
    });

    for (const ysws of candidates) {
      if (!ysws.apiKeyHash || !ysws.orgId) continue;
      if (!(await verifyApiKeyHash(apiKey, ysws.apiKeyHash))) continue;
      if (ysws.apiKeyExpiresAt && ysws.apiKeyExpiresAt.getTime() < Date.now()) {
        await denied(req, "expired_key", ysws.id);
        return null;
      }
      if (requiredScope && !ysws.apiKeyScopes.includes(requiredScope)) {
        await denied(req, "insufficient_scope", ysws.id, {
          requiredScope,
          grantedScopes: ysws.apiKeyScopes,
        });
        return null;
      }
      await touchApiKeyLastUsed(ysws.id, ysws.apiKeyLastUsed);
      return { orgId: ysws.orgId, yswsId: ysws.id, actorId: "api", actorType: "api" };
    }
    await denied(req, "unknown_key");
    return null;
  }

  const session = await auth();
  if (!session?.user?.id && !isAuthBypassEnabled()) {
    await denied(req, "no_credentials");
    return null;
  }

  const user = await getCurrentUserWithRole();
  if (!user) {
    await denied(req, "no_credentials");
    return null;
  }
  if (!hasRole(user.role, "ORGANIZER") && !isBypassUser(user.id)) {
    await denied(req, "insufficient_role", null, { role: user.role });
    return null;
  }

  const membership = await prisma.orgMember.findFirst({
    where: { userId: user.id },
    orderBy: { id: "asc" },
    include: { org: true },
  });

  if (!membership) {
    if (isBypassUser(user.id)) {
      const org = await prisma.org.findFirst({ orderBy: { createdAt: "asc" } });
      if (!org) return null;
      const ysws = await prisma.ySWS.findFirst({
        where: { orgId: org.id, isActive: true },
      });
      return {
        orgId: org.id,
        yswsId: ysws?.id ?? null,
        actorId: user.id,
        actorType: "admin",
      };
    }
    await denied(req, "no_org_membership", null, { userId: user.id });
    return null;
  }

  const ysws = await prisma.ySWS.findFirst({
    where: { orgId: membership.orgId, isActive: true },
  });

  return {
    orgId: membership.orgId,
    yswsId: ysws?.id ?? null,
    actorId: user.id,
    actorType: hasRole(user.role, "ADMIN") ? "admin" : "organizer",
  };
}
