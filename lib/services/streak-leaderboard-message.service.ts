import { dayKeyUTC } from "@/lib/daily-streak";
import { callSlack } from "@/lib/slack-api";
import { prisma } from "@/lib/prisma";
import type { SlackMessage } from "@/lib/slack";
import { LEADERBOARD_TOP_N } from "@/lib/constants";
import { buildDailyLeaderboardMessage } from "@/lib/streak-leaderboard-message";
import {
  getStreakLeaderboard,
  type StreakLeaderboardEntry,
} from "./streak-leaderboard.service";

const DEFAULT_TOP_N = 10;

export type DailyLeaderboardDeps = {
  loadAlreadyPosted: (day: string) => Promise<boolean>;
  loadLeaderboard: (options: {
    now: Date;
    take: number;
  }) => Promise<StreakLeaderboardEntry[]>;
  postToChannel: (
    channelId: string,
    message: SlackMessage,
  ) => Promise<{ ok: true; messageTs: string } | { ok: false; error: string }>;
  recordPosted: (input: {
    day: string;
    channelId: string;
    messageTs: string | null;
  }) => Promise<void>;
};

export type DailyLeaderboardResult = {
  off: boolean;
  day: string;
  alreadyPosted?: boolean;
  posted?: boolean;
  error?: string;
  entries: number;
};

export function leaderboardChannelId(): string {
  return process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID?.trim() ?? "";
}

export function leaderboardTopN(): number {
  const raw = Number(process.env.SLACK_LEADERBOARD_TOP_N);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TOP_N;
  return Math.min(Math.floor(raw), LEADERBOARD_TOP_N);
}

// posts the streak leaderboard once per UTC day; a row in
// StreakLeaderboardPost makes re-runs idempotent.
export async function postDailyLeaderboard(
  options: {
    now?: Date;
    channelId?: string;
    take?: number;
    deps?: Partial<DailyLeaderboardDeps>;
  } = {},
): Promise<DailyLeaderboardResult> {
  const now = options.now ?? new Date();
  const day = dayKeyUTC(now);
  const channelId = options.channelId ?? leaderboardChannelId();
  const token = process.env.SLACK_BOT_TOKEN?.trim();

  if (!token || !channelId) {
    return { off: true, day, entries: 0 };
  }

  const deps: DailyLeaderboardDeps = {
    loadAlreadyPosted: async (key) => {
      const row = await prisma.streakLeaderboardPost.findUnique({
        where: { day: key },
        select: { id: true },
      });
      return row !== null;
    },
    loadLeaderboard: ({ now: at, take }) =>
      getStreakLeaderboard({ now: at, take }),
    postToChannel: async (channel, message) => {
      try {
        const payload = await callSlack(token, "chat.postMessage", {
          channel,
          text: message.text,
          blocks: message.blocks,
          unfurl_links: false,
          unfurl_media: false,
        });
        const messageTs = typeof payload.ts === "string" ? payload.ts : "";
        return { ok: true, messageTs };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : "slack_failed",
        };
      }
    },
    recordPosted: async (input) => {
      await prisma.streakLeaderboardPost.create({
        data: {
          day: input.day,
          channelId: input.channelId,
          messageTs: input.messageTs,
        },
      });
    },
    ...options.deps,
  };

  if (await deps.loadAlreadyPosted(day)) {
    return { off: false, alreadyPosted: true, day, entries: 0 };
  }

  const take = options.take ?? leaderboardTopN();
  const entries = await deps.loadLeaderboard({ now, take });
  if (entries.length === 0) {
    return { off: false, day, entries: 0 };
  }

  const message = buildDailyLeaderboardMessage(entries);
  const outcome = await deps.postToChannel(channelId, message);
  if (!outcome.ok) {
    return {
      off: false,
      posted: false,
      error: outcome.error,
      day,
      entries: entries.length,
    };
  }

  await deps.recordPosted({ day, channelId, messageTs: outcome.messageTs });
  return { off: false, posted: true, day, entries: entries.length };
}
