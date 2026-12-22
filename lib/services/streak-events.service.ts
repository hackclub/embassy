import { getBaseUrl, isLocalBaseUrl } from "@/lib/base-url";
import { STREAK_DAY_SECONDS, dayKeyUTC } from "@/lib/daily-streak";
import { querySecondsByUserDay } from "@/lib/hackatime-days";
import { sendDirectDm } from "@/lib/services/slack-direct.service";
import { prisma } from "@/lib/prisma";
import {
  buildReminderText,
  celebrationCandidates,
  reminderCandidates,
  reminderDue,
  type StreakEventsResult,
  type StreakUserSnapshot,
} from "../streak-events";

export type { CelebrationCandidate, ReminderCandidate } from "../streak-events";

export type StreakEventsDeps = {
  loadUsers: (userIds: string[]) => Promise<StreakUserSnapshot[]>;
  loadSeconds: () => Promise<Map<string, Map<string, number>>>;
  loadReminded: (day: string) => Promise<Set<string>>;
  loadFrozen: (userIds: string[]) => Promise<{
    frozen: Map<string, Set<string>>;
    stampBalances: Map<string, number>;
  }>;
  loadStamps: (userIds: string[]) => Promise<Map<string, number>>;
  recordFreeze: (input: {
    userId: string;
    day: string;
    type?: "free" | "purchased";
    isAutoApplied?: boolean;
    stampsCost?: number;
  }) => Promise<void>;
  removeFreeze: (input: { userId: string; day: string }) => Promise<void>;
  purchaseFreeze: (input: {
    userId: string;
    day: string;
    cost?: number;
  }) => Promise<{ success: boolean; error?: string }>;
  enqueueCelebration: (input: {
    dedupeKey: string;
    userId: string;
    streak: number;
    personalBest: boolean;
  }) => Promise<boolean>;
  queueReminder: (input: {
    slackId: string;
    message: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  recordReminder: (input: {
    userId: string;
    day: string;
    status: "QUEUED" | "FAILED";
    errorCode?: string;
  }) => Promise<boolean>;
};

export type RunStreakEventsOptions = {
  now?: Date;
  utcHour?: number;
  channelId?: string;
  deps?: Partial<StreakEventsDeps>;
};

export async function runStreakEvents(
  options: RunStreakEventsOptions = {},
): Promise<StreakEventsResult> {
  const now = options.now ?? new Date();
  const utcHour = options.utcHour ?? envNumber("STREAK_REMINDER_UTC_HOUR", 18);
  const channelId =
    options.channelId ?? process.env.SLACK_SHOUTOUTS_CHANNEL_ID?.trim() ?? "";
  const token = process.env.SLACK_BOT_TOKEN?.trim();

  if (!token) {
    return {
      off: true,
      celebrations: { queued: 0, failed: 0, skipped: 0 },
      reminders: {
        due: reminderDue(now, utcHour),
        queued: 0,
        failed: 0,
        skipped: 0,
      },
    };
  }

  const deps: StreakEventsDeps = {
    loadUsers: async (userIds) => {
      const rows = await prisma.user.findMany({
        where: { slackId: { not: null }, id: { in: userIds } },
        select: {
          id: true,
          slackId: true,
          streakRemindersEnabled: true,
          slackDmConsent: true,
          slackUnreachableAt: true,
          celebrateInSlack: true,
          bannedAt: true,
        },
      });
      return rows.map((row) => ({
        id: row.id,
        slackId: row.slackId ?? "",
        remindersEnabled: row.streakRemindersEnabled,
        consentAllowed: row.slackDmConsent === "ALLOWED",
        unreachable: row.slackUnreachableAt !== null,
        celebrateInSlack: row.celebrateInSlack,
        banned: row.bannedAt !== null,
      }));
    },
    loadSeconds: () => querySecondsByUserDay(),
    loadReminded: async (day) =>
      new Set(
        (
          await prisma.streakReminder.findMany({
            where: { day },
            select: { userId: true },
          })
        ).map((row) => row.userId),
      ),
    loadFrozen: async (userIds) => {
      const rows = await prisma.streakFreeze.findMany({
        where: { userId: { in: userIds } },
        select: {
          userId: true,
          day: true,
          type: true,
          isAutoApplied: true,
          stampsCost: true,
        },
      });
      const frozen = rows.reduce((acc, row) => {
        if (!acc.has(row.userId)) acc.set(row.userId, new Set());
        acc.get(row.userId)!.add(row.day);
        return acc;
      }, new Map<string, Set<string>>());
      const userStamps = await prisma.userStamps.findMany({
        where: { userId: { in: userIds } },
        select: { userId: true, balance: true },
      });
      const stampBalances = new Map<string, number>();
      for (const us of userStamps) {
        stampBalances.set(us.userId, us.balance);
      }
      return { frozen, stampBalances };
    },
    loadStamps: async (userIds) => {
      const rows = await prisma.userStamps.findMany({
        where: { userId: { in: userIds } },
        select: { userId: true, balance: true },
      });
      return new Map(rows.map((row) => [row.userId, row.balance]));
    },
    recordFreeze: async (input) => {
      await prisma.streakFreeze.create({
        data: {
          userId: input.userId,
          day: input.day,
          type: input.type ?? "purchased",
          isAutoApplied: input.isAutoApplied ?? false,
          stampsCost: input.stampsCost ?? 3,
        },
      });
    },
    removeFreeze: async (input) => {
      await prisma.streakFreeze.delete({
        where: { userId_day: { userId: input.userId, day: input.day } },
      });
    },
    purchaseFreeze: async (input) => {
      const { userId, day, cost = 3 } = input;
      const stamps = await prisma.userStamps.findUnique({
        where: { userId },
        select: { balance: true },
      });
      if ((stamps?.balance ?? 0) < cost) {
        return { success: false, error: "Insufficient stamps" };
      }
      await prisma.userStamps.upsert({
        where: { userId },
        create: {
          userId,
          balance: -cost,
        },
        update: {
          balance: {
            decrement: cost,
          },
        },
      });
      await prisma.streakFreeze.create({
        data: {
          userId,
          day,
          type: "purchased",
          isAutoApplied: false,
          stampsCost: cost,
        },
      });
      return { success: true };
    },
    enqueueCelebration: async (input) => {
      const created = await prisma.slackShoutout.createMany({
        data: [{ kind: "STREAK", ...input }],
        skipDuplicates: true,
      });
      return created.count > 0;
    },
    queueReminder: (input) => sendDirectDm({ ...input, createdById: null }),
    recordReminder: async (input) => {
      try {
        await prisma.streakReminder.create({
          data: {
            userId: input.userId,
            day: input.day,
            status: input.status,
            errorCode: input.errorCode,
          },
        });
        return true;
      } catch {
        return false;
      }
    },
    ...options.deps,
  };

  const today = dayKeyUTC(now);
  const byUser = await deps.loadSeconds();
  const users = await deps.loadUsers([...byUser.keys()]);
  const [alreadyReminded, { frozen: alreadyFrozen, stampBalances }] =
    await Promise.all([
      deps.loadReminded(today),
      deps.loadFrozen(users.map((user) => user.id)),
    ]);

  const celebrations = { queued: 0, failed: 0, skipped: 0 };
  if (channelId) {
    for (const candidate of celebrationCandidates(
      users,
      byUser,
      today,
      alreadyFrozen,
    )) {
      try {
        const created = await deps.enqueueCelebration({
          dedupeKey: candidate.dedupeKey,
          userId: candidate.userId,
          streak: candidate.streak,
          personalBest: candidate.personalBest,
        });
        if (created) celebrations.queued += 1;
        else celebrations.skipped += 1;
      } catch {
        celebrations.failed += 1;
      }
    }
  }

  let queued = 0;
  let reminderFailed = 0;
  let reminderSkipped = 0;
  const due = reminderDue(now, utcHour);
  if (due) {
    const baseUrl = getBaseUrl();
    if (process.env.NODE_ENV === "production" && isLocalBaseUrl(baseUrl)) {
      throw new Error(
        "AUTH_URL must point at the public site; refusing to queue reminder DMs that link to localhost.",
      );
    }
    for (const candidate of reminderCandidates(
      users,
      byUser,
      today,
      alreadyReminded,
      STREAK_DAY_SECONDS,
      alreadyFrozen,
      stampBalances,
    )) {
      const outcome = await deps.queueReminder({
        slackId: candidate.slackId,
        message: buildReminderText(candidate.streak, baseUrl),
      });
      const status = outcome.ok ? "QUEUED" : "FAILED";
      const recorded = await deps.recordReminder({
        userId: candidate.userId,
        day: today,
        status,
        errorCode: outcome.ok ? undefined : outcome.error,
      });
      if (!recorded) {
        reminderSkipped += 1;
        continue;
      }
      if (outcome.ok) queued += 1;
      else reminderFailed += 1;
    }
  }

  return {
    off: false,
    celebrations,
    reminders: {
      due,
      queued,
      failed: reminderFailed,
      skipped: reminderSkipped,
    },
  };
}

function envNumber(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : fallback;
}
