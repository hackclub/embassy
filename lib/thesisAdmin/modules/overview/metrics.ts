import { dailyCounts, lastDayKeys } from "@/lib/analytics";
import {
  isJournalReviewEnabled,
  journalReviewTabWhere,
} from "@/lib/journalReview";
import { prisma } from "@/lib/prisma";
import { PENDING_UNIFIED_WHERE } from "@/lib/unified";
import { shopOrderWhere } from "../orders/serialize";

const dayMs = 86_400_000;

type Unit = "count" | "hours" | "currency";

interface Window {
  start: Date;
  end: Date;
}

export function changeOf(value: number, previous: number | null) {
  if (previous === null || previous === 0) {
    return value === 0
      ? { kind: "flat" as const, pct: 0 }
      : { kind: "new" as const, pct: null };
  }
  if (value === previous) return { kind: "flat" as const, pct: 0 };
  const pct = Math.round(((value - previous) / previous) * 1000) / 10;
  return { kind: value > previous ? ("up" as const) : ("down" as const), pct };
}

async function measure(window: Window) {
  const created = { gte: window.start, lt: window.end };
  const [
    signups,
    projects,
    submissions,
    approvals,
    hours,
    earned,
    spent,
    orders,
  ] = await Promise.all([
    prisma.user.count({ where: { createdAt: created } }),
    prisma.project.count({ where: { createdAt: created } }),
    prisma.submission.count({
      where: { createdAt: created, status: { not: "DRAFT" } },
    }),
    prisma.submission.count({
      where: { status: "ACCEPTED", reviewedAt: created },
    }),
    prisma.submission.aggregate({
      where: { status: "ACCEPTED", reviewedAt: created },
      _sum: { ariApprovedHours: true },
    }),
    prisma.creditTransaction.aggregate({
      where: { type: "EARNED", createdAt: created },
      _sum: { amount: true },
    }),
    prisma.creditTransaction.aggregate({
      where: { type: "SPENT", createdAt: created },
      _sum: { amount: true },
    }),
    prisma.shopOrder.count({ where: { createdAt: created } }),
  ]);
  return {
    signups,
    projects,
    submissions,
    approvals,
    approved_hours: Math.round((hours._sum.ariApprovedHours ?? 0) * 10) / 10,
    stamps_earned: earned._sum.amount ?? 0,
    stamps_spent: -(spent._sum.amount ?? 0),
    shop_orders: orders,
  };
}

const metricDefinitions: {
  key: keyof Awaited<ReturnType<typeof measure>>;
  label: string;
  unit: Unit;
}[] = [
  { key: "signups", label: "Signups", unit: "count" },
  { key: "projects", label: "New projects", unit: "count" },
  { key: "submissions", label: "Ships submitted", unit: "count" },
  { key: "approvals", label: "Ships approved", unit: "count" },
  { key: "approved_hours", label: "Approved hours", unit: "hours" },
  { key: "stamps_earned", label: "Stamps earned", unit: "currency" },
  { key: "stamps_spent", label: "Stamps spent", unit: "currency" },
  { key: "shop_orders", label: "Shop orders", unit: "count" },
];

export async function loadMetrics(days: number, now: Date) {
  const current = { start: new Date(now.getTime() - days * dayMs), end: now };
  const before = {
    start: new Date(current.start.getTime() - days * dayMs),
    end: current.start,
  };
  const [value, previous] = await Promise.all([
    measure(current),
    measure(before),
  ]);
  return metricDefinitions.map((definition) => ({
    key: definition.key,
    label: definition.label,
    value: value[definition.key],
    previous: previous[definition.key],
    unit: definition.unit,
    change: changeOf(value[definition.key], previous[definition.key]),
  }));
}

export async function loadQueues() {
  const journals = isJournalReviewEnabled();
  const [orders, passports, flagged, unified, journalsToReview] =
    await Promise.all([
      prisma.shopOrder.count({
        where: { status: "PENDING", ...shopOrderWhere },
      }),
      prisma.passportOrder.count({
        where: { currentState: "AWAITING_RECIPIENT_DETAILS" },
      }),
      prisma.project.count({ where: { flaggedAt: { not: null } } }),
      prisma.submission.count({ where: PENDING_UNIFIED_WHERE }),
      journals
        ? prisma.submission.count({ where: journalReviewTabWhere("toReview") })
        : Promise.resolve(0),
    ]);
  return {
    orders,
    passports_awaiting_details: passports,
    flagged_projects: flagged,
    unified_pending: unified,
    ...(journals ? { journals_to_review: journalsToReview } : {}),
  };
}

export async function loadTrend(days: number, now: Date) {
  const since = new Date(now.getTime() - days * dayMs);
  const keys = lastDayKeys(days, now);
  const [users, submissions, approvals] = await Promise.all([
    prisma.user.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true },
    }),
    prisma.submission.findMany({
      where: { createdAt: { gte: since }, status: { not: "DRAFT" } },
      select: { createdAt: true },
    }),
    prisma.submission.findMany({
      where: { status: "ACCEPTED", reviewedAt: { gte: since } },
      select: { reviewedAt: true },
    }),
  ]);
  const signups = dailyCounts(
    users.map((row) => row.createdAt),
    keys,
  );
  const submitted = dailyCounts(
    submissions.map((row) => row.createdAt),
    keys,
  );
  const approved = dailyCounts(
    approvals.flatMap((row) => (row.reviewedAt ? [row.reviewedAt] : [])),
    keys,
  );
  return keys.map((day, index) => ({
    day,
    signups: signups[index]?.count ?? 0,
    submissions: submitted[index]?.count ?? 0,
    approvals: approved[index]?.count ?? 0,
  }));
}
