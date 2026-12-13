import { prisma } from "@/lib/prisma";
import { stampAmount, stampsToCents } from "../../currency";
import { notFound } from "../../errors";
import {
  personSelect,
  serializePerson,
  serializePeople,
  type PersonRow,
} from "../../person";
import { auditSelect, serializeActivity } from "../activity/serialize";
import { scrubText } from "../activity/scrub";
import { peopleById } from "../shared/people";
import { shopOrderWhere } from "../orders/serialize";
import { balanceSummary, revertShortfall } from "./balance";
import {
  serializeUserHeader,
  userSummarySelect,
  type UserSummaryRow,
} from "./serialize";

const listLimit = 20;

async function loadBans(userId: string, pii: boolean) {
  const entries = await prisma.auditLog.findMany({
    where: {
      entityType: "User",
      entityId: userId,
      action: { in: ["USER_BANNED", "USER_UNBANNED"] },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: auditSelect,
  });
  const people = await peopleById(
    entries.map((entry) => entry.actor),
    pii,
  );
  const bans: {
    id: string;
    reason: string;
    by: unknown;
    at: string;
    lifted_at: string | null;
    lifted_by: unknown;
  }[] = [];
  for (const entry of entries) {
    const actor = people.get(entry.actor) ?? null;
    if (entry.action === "USER_BANNED") {
      const after = entry.afterValue as { reason?: unknown } | null;
      bans.push({
        id: entry.id,
        reason:
          typeof after?.reason === "string" ? scrubText(after.reason) : "",
        by: actor,
        at: entry.createdAt.toISOString(),
        lifted_at: null,
        lifted_by: null,
      });
    } else {
      const open = [...bans].reverse().find((ban) => ban.lifted_at === null);
      if (open) {
        open.lifted_at = entry.createdAt.toISOString();
        open.lifted_by = actor;
      }
    }
  }
  return bans.reverse();
}

async function loadProjects(userId: string) {
  const projects = await prisma.project.findMany({
    where: { userId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: listLimit,
    select: {
      id: true,
      title: true,
      flaggedAt: true,
      permanentlyRejectedAt: true,
      createdAt: true,
      updatedAt: true,
      submissions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true },
      },
    },
  });
  return projects.map((project) => ({
    id: project.id,
    title: project.title,
    status: project.submissions[0]?.status.toLowerCase() ?? "draft",
    flagged: project.flaggedAt !== null,
    permanently_rejected: project.permanentlyRejectedAt !== null,
    created_at: project.createdAt.toISOString(),
    updated_at: project.updatedAt.toISOString(),
  }));
}

const orderStatus = {
  PENDING: "pending",
  FULFILLED: "fulfilled",
  CANCELLED: "cancelled",
} as const;

async function loadOrders(userId: string, owner: unknown) {
  const [orders, withNote] = await Promise.all([
    prisma.shopOrder.findMany({
      where: { userId, ...shopOrderWhere },
      orderBy: { createdAt: "desc" },
      take: listLimit,
      select: {
        id: true,
        quantity: true,
        creditsSpent: true,
        region: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        item: { select: { id: true, name: true } },
      },
    }),
    // only whether a note exists is needed, never its text
    prisma.shopOrder.findMany({
      where: { userId, fulfillmentNote: { not: null } },
      select: { id: true },
    }),
  ]);
  const noted = new Set(withNote.map((order) => order.id));
  return orders.map((order) => ({
    id: order.id,
    item: { id: order.item.id, name: order.item.name },
    quantity: order.quantity,
    cost: stampAmount(order.creditsSpent),
    value_cents: stampsToCents(order.creditsSpent),
    region: order.region,
    status: orderStatus[order.status],
    status_note: "",
    user: owner,
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
    has_fulfilment_note: noted.has(order.id),
  }));
}

async function loadReferrals(
  user: { referralCode: string | null; id: string },
  pii: boolean,
) {
  const [referredBy, referredCount] = await Promise.all([
    prisma.referral.findUnique({
      where: { referredUserId: user.id },
      select: { referrer: { select: personSelect(pii) } },
    }),
    prisma.referral.count({ where: { referrerId: user.id } }),
  ]);
  if (!user.referralCode && !referredBy && referredCount === 0) return null;
  return {
    code: user.referralCode,
    referred_by: referredBy
      ? await serializePerson(referredBy.referrer as PersonRow, { pii })
      : null,
    referred_count: referredCount,
  };
}

export async function loadUserSummaryRow(
  userId: string,
  pii: boolean,
): Promise<UserSummaryRow> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: userSummarySelect(pii),
  });
  if (!row) throw notFound("No such user.");
  return row;
}

export async function userDetail(
  userId: string,
  pii: boolean,
  includeActivity: boolean,
) {
  const row = await loadUserSummaryRow(userId, pii);
  const extra = await prisma.user.findUnique({
    where: { id: userId },
    select: { referralCode: true },
  });
  const user = await serializeUserHeader(row, pii);
  const [balance, bans, projects, orders, referrals, audit, shortfall] =
    await Promise.all([
      balanceSummary(userId, row.creditsBalance),
      loadBans(userId, pii),
      loadProjects(userId),
      loadOrders(userId, {
        id: user.id,
        slack_id: user.slack_id,
        display_name: user.display_name,
        avatar_url: user.avatar_url,
      }),
      loadReferrals(
        { id: userId, referralCode: extra?.referralCode ?? null },
        pii,
      ),
      prisma.auditLog.findMany({
        where: includeActivity
          ? { entityType: "User", entityId: userId }
          : { id: "none" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: listLimit,
        select: auditSelect,
      }),
      revertShortfall(userId, row.creditsBalance),
    ]);
  return {
    user,
    balance,
    bans,
    flags: [],
    projects,
    orders,
    referrals,
    activity: await serializeActivity(audit, pii),
    revert_shortfall: shortfall,
  };
}
