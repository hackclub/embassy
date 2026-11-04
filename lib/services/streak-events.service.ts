import { getBaseUrl, isLocalBaseUrl } from "@/lib/base-url";
import { STREAK_DAY_SECONDS, dayKeyUTC } from "@/lib/daily-streak";
import {
  journaledDayKeysByUser,
  querySecondsByUserDay,
} from "@/lib/hackatime-days";
import { callSlack } from "@/lib/slack-api";
import { sendDirectDm } from "@/lib/services/slack-direct.service";
import { prisma } from "@/lib/prisma";
import type { SlackMessage } from "@/lib/slack";
import {
  buildCelebrationMessage,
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
  loadJournaled: (userIds: string[]) => Promise<Map<string, Set<string>>>;
  loadCelebrated: (day: string) => Promise<Set<string>>;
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
  postCelebration: (
    channelId: string,
    message: SlackMessage,
  ) => Promise<{ ok: true; messageTs: string } | { ok: false; error: string }>;
  recordCelebration: (input: {
    userId: string;
    day: string;
    streak: number;
    channelId: string;
    status: "SENT" | "FAILED";
    messageTs?: string;
    errorCode?: string;
  }) => Promise<void>;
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
  maxCelebrations?: number;
  minStreak?: number;
  deps?: Partial<StreakEventsDeps>;
};

export async function runStreakEvents(
  options: RunStreakEventsOptions = {},
): Promise<StreakEventsResult> {
  const now = options.now ?? new Date();
  const utcHour = options.utcHour ?? envNumber("STREAK_REMINDER_UTC_HOUR", 18);
  const channelId =
    options.channelId ?? process.env.SLACK_STREAKS_CHANNEL_ID?.trim() ?? "";
  const maxCelebrations =
    options.maxCelebrations ?? envNumber("SLACK_STREAKS_MAX_PER_RUN", 25);
  const minStreak =
    options.minStreak ?? envNumber("SLACK_STREAKS_MIN_STREAK", 1);
  const token = process.env.SLACK_BOT_TOKEN?.trim();

  if (!token) {
    return {
      off: true,
      celebrations: { posted: 0, failed: 0, skipped: 0 },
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
        },
      });
      return rows.map((row) => ({
        id: row.id,
        slackId: row.slackId ?? "",
        remindersEnabled: row.streakRemindersEnabled,
        consentAllowed: row.slackDmConsent === "ALLOWED",
        unreachable: row.slackUnreachableAt !== null,
      }));
    },
    loadSeconds: () => querySecondsByUserDay(),
    loadJournaled: (userIds) => journaledDayKeysByUser(userIds),
    loadCelebrated: async (day) =>
      new Set(
        (
          await prisma.streakCelebration.findMany({
            where: { day, status: { in: ["QUEUED", "SENT"] } },
            select: { userId: true },
          })
        ).map((row) => row.userId),
      ),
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
    postCelebration: (channel, message) =>
      postToChannel(token, channel, message),
    recordCelebration: async (input) => {
      await prisma.streakCelebration.upsert({
        where: { userId_day: { userId: input.userId, day: input.day } },
        create: {
          userId: input.userId,
          day: input.day,
          streak: input.streak,
          status: input.status,
          channelId: input.channelId,
          messageTs: input.messageTs,
          errorCode: input.errorCode,
          sentAt: input.status === "SENT" ? now : undefined,
        },
        update: {
          status: input.status,
          messageTs: input.messageTs,
          errorCode: input.errorCode,
          sentAt: input.status === "SENT" ? now : undefined,
        },
      });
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
  const journaled = await deps.loadJournaled(users.map((user) => user.id));
  const [
    alreadyCelebrated,
    alreadyReminded,
    { frozen: alreadyFrozen, stampBalances },
  ] = await Promise.all([
    deps.loadCelebrated(today),
    deps.loadReminded(today),
    deps.loadFrozen(users.map((user) => user.id)),
  ]);

  let posted = 0;
  let failed = 0;
  let celebrationSkipped = 0;
  if (channelId) {
    const candidates = celebrationCandidates(
      users,
      byUser,
      journaled,
      today,
      alreadyCelebrated,
      minStreak,
      STREAK_DAY_SECONDS,
      alreadyFrozen,
      stampBalances,
    );
    candidates.sort(
      (a, b) => b.streak - a.streak || a.userId.localeCompare(b.userId),
    );
    const picked = candidates.slice(0, maxCelebrations);
    celebrationSkipped = candidates.length - picked.length;
    for (const candidate of picked) {
      const message = buildCelebrationMessage(
        candidate.slackId,
        candidate.streak,
        candidate.longest,
      );
      const outcome = await deps.postCelebration(channelId, message);
      const status = outcome.ok ? "SENT" : "FAILED";
      await deps.recordCelebration({
        userId: candidate.userId,
        day: today,
        streak: candidate.streak,
        channelId,
        status,
        messageTs: outcome.ok ? outcome.messageTs : undefined,
        errorCode: outcome.ok ? undefined : outcome.error,
      });
      if (outcome.ok) posted += 1;
      else failed += 1;
      await sleep(250);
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
      journaled,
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
    celebrations: { posted, failed, skipped: celebrationSkipped },
    reminders: {
      due,
      queued,
      failed: reminderFailed,
      skipped: reminderSkipped,
    },
  };
}

async function postToChannel(
  token: string,
  channel: string,
  message: SlackMessage,
): Promise<{ ok: true; messageTs: string } | { ok: false; error: string }> {
  try {
    const payload = await callSlack(token, "chat.postMessage", {
      channel,
      text: message.text,
      blocks: message.blocks,
      unfurl_links: false,
      unfurl_media: false,
    });
    const messageTs = typeof payload.ts === "string" ? payload.ts : "";
    if (!messageTs) return { ok: false, error: "no_ts" };
    return { ok: true, messageTs };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "slack_failed",
    };
  }
}

function envNumber(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
