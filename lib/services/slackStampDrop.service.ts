import { prisma } from '@/lib/prisma';
import type { SlackMessage } from '@/lib/slack';
import { channelTerminalCodes, postMessage, SlackApiError } from '@/lib/slack-api';
import { buildStampDropMessage } from '@/lib/slackStampDrop';

const minuteMs = 60 * 1000;
const stuckAfterMs = 10 * minuteMs;
const retryDelayMs = minuteMs;
const maxAttempts = 3;
const defaultAmount = 2;
const defaultMinMinutes = 45;
const defaultMaxMinutes = 180;

export type StampDropConfig = {
  token: string;
  channelId: string;
  amount: number;
  minIntervalMs: number;
  maxIntervalMs: number;
};

export type StampDropRow = {
  id: string;
  channelId: string;
  amount: number;
  status: string;
  scheduledAt: Date;
  attempts: number;
  messageTs: string | null;
};

export type StampDropStore = {
  failStuck: (claimedBefore: Date) => Promise<void>;
  ensureSchedule: (channelId: string, now: Date) => Promise<void>;
  claimScheduledDrop: (input: {
    channelId: string;
    amount: number;
    now: Date;
    nextDropAt: Date;
  }) => Promise<StampDropRow | null>;
  loadDue: (channelId: string, now: Date, limit: number) => Promise<StampDropRow[]>;
  claimRow: (id: string, now: Date) => Promise<boolean>;
  markSent: (id: string, sent: { messageTs: string; sentAt: Date }) => Promise<void>;
  markFailed: (id: string, errorCode: string) => Promise<void>;
  requeue: (
    id: string,
    retry: { attempts: number; scheduledAt: Date; errorCode: string },
  ) => Promise<void>;
};

export type StampDropPost = (
  token: string,
  channelId: string,
  message: SlackMessage,
  clientMsgId: string,
) => Promise<string>;

export type StampDropTickResult =
  | { off: true }
  | { off: false; posted: number; requeued: number; failed: number; error?: string };

function envPositiveInt(value: string | undefined, fallback: number): number {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function stampDropConfig(
  env: Record<string, string | undefined> = process.env,
): StampDropConfig | null {
  const token = env.SLACK_BOT_TOKEN?.trim();
  const channelId = env.SLACK_STAMP_DROP_CHANNEL_ID?.trim();
  if (!token || !channelId) return null;

  let minMinutes = envPositiveInt(env.SLACK_STAMP_DROP_MIN_INTERVAL_MINUTES, defaultMinMinutes);
  let maxMinutes = envPositiveInt(env.SLACK_STAMP_DROP_MAX_INTERVAL_MINUTES, defaultMaxMinutes);
  if (minMinutes > maxMinutes) [minMinutes, maxMinutes] = [maxMinutes, minMinutes];

  return {
    token,
    channelId,
    amount: envPositiveInt(env.SLACK_STAMP_DROP_AMOUNT, defaultAmount),
    minIntervalMs: minMinutes * minuteMs,
    maxIntervalMs: maxMinutes * minuteMs,
  };
}

export function randomDelayMs(
  minMs: number,
  maxMs: number,
  random: () => number = Math.random,
): number {
  const low = Math.min(minMs, maxMs);
  const high = Math.max(minMs, maxMs);
  if (high === low) return low;
  const roll = Math.min(Math.max(random(), 0), 1 - Number.EPSILON);
  return low + Math.floor(roll * (high - low + 1));
}

const prismaStampDropStore: StampDropStore = {
  failStuck: async (claimedBefore) => {
    await prisma.slackStampDrop.updateMany({
      where: { status: 'SENDING', lastAttemptAt: { lt: claimedBefore } },
      data: { status: 'FAILED', errorCode: 'stuck_sending' },
    });
  },
  ensureSchedule: async (channelId, now) => {
    await prisma.slackStampDropSchedule.upsert({
      where: { channelId },
      create: { channelId, nextDropAt: now },
      update: {},
    });
  },
  claimScheduledDrop: async (input) =>
    prisma.$transaction(async (tx) => {
      const claimed = await tx.slackStampDropSchedule.updateMany({
        where: { channelId: input.channelId, nextDropAt: { lte: input.now } },
        data: { nextDropAt: input.nextDropAt },
      });
      if (claimed.count !== 1) return null;
      return tx.slackStampDrop.create({
        data: {
          channelId: input.channelId,
          amount: input.amount,
          status: 'QUEUED',
          scheduledAt: input.now,
        },
        select: {
          id: true,
          channelId: true,
          amount: true,
          status: true,
          scheduledAt: true,
          attempts: true,
          messageTs: true,
        },
      });
    }),
  loadDue: (channelId, now, limit) =>
    prisma.slackStampDrop.findMany({
      where: { channelId, status: 'QUEUED', scheduledAt: { lte: now } },
      orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
      take: limit,
      select: {
        id: true,
        channelId: true,
        amount: true,
        status: true,
        scheduledAt: true,
        attempts: true,
        messageTs: true,
      },
    }),
  claimRow: async (id, now) => {
    const claimed = await prisma.slackStampDrop.updateMany({
      where: { id, status: 'QUEUED' },
      data: {
        status: 'SENDING',
        lastAttemptAt: now,
        attempts: { increment: 1 },
      },
    });
    return claimed.count === 1;
  },
  markSent: async (id, sent) => {
    await prisma.slackStampDrop.update({
      where: { id },
      data: {
        status: 'SENT',
        messageTs: sent.messageTs,
        sentAt: sent.sentAt,
        errorCode: null,
      },
    });
  },
  markFailed: async (id, errorCode) => {
    await prisma.slackStampDrop.update({
      where: { id },
      data: { status: 'FAILED', errorCode },
    });
  },
  requeue: async (id, retry) => {
    await prisma.slackStampDrop.update({
      where: { id },
      data: {
        status: 'QUEUED',
        attempts: retry.attempts,
        scheduledAt: retry.scheduledAt,
        errorCode: retry.errorCode,
      },
    });
  },
};

export async function runStampDrops(
  options: {
    config?: StampDropConfig | null;
    store?: StampDropStore;
    post?: StampDropPost;
    now?: () => Date;
    random?: () => number;
  } = {},
): Promise<StampDropTickResult> {
  const config = options.config === undefined ? stampDropConfig() : options.config;
  if (!config) return { off: true };

  const store = options.store ?? prismaStampDropStore;
  const post = options.post ?? postMessage;
  const now = options.now ?? (() => new Date());
  const random = options.random ?? Math.random;
  const result: StampDropTickResult = { off: false, posted: 0, requeued: 0, failed: 0 };
  const tickAt = now();

  await store.failStuck(new Date(tickAt.getTime() - stuckAfterMs));
  await store.ensureSchedule(config.channelId, tickAt);
  const nextDropAt = new Date(
    tickAt.getTime() + randomDelayMs(config.minIntervalMs, config.maxIntervalMs, random),
  );
  await store.claimScheduledDrop({
    channelId: config.channelId,
    amount: config.amount,
    now: tickAt,
    nextDropAt,
  });

  const due = await store.loadDue(config.channelId, tickAt, 1);
  for (const row of due) {
    if (!(await store.claimRow(row.id, tickAt))) continue;
    const attempts = row.attempts + 1;

    try {
      const messageTs = await post(
        config.token,
        row.channelId,
        buildStampDropMessage(row),
        row.id,
      );
      await store.markSent(row.id, { messageTs, sentAt: tickAt });
      result.posted += 1;
    } catch (error) {
      const refusal = error instanceof SlackApiError ? error : null;
      const code = refusal?.code ?? 'post_error';

      if (refusal?.failureClass === 'config') {
        await store.requeue(row.id, {
          attempts: row.attempts,
          scheduledAt: new Date(tickAt.getTime() + retryDelayMs),
          errorCode: code,
        });
        result.requeued += 1;
        result.error = code;
        return result;
      }

      const terminal =
        refusal?.failureClass === 'permanent' ||
        Boolean(refusal && channelTerminalCodes.has(refusal.code));
      if (terminal || attempts >= maxAttempts) {
        await store.markFailed(row.id, code);
        result.failed += 1;
        if (terminal) result.error = code;
        continue;
      }

      const delay = Math.max(retryDelayMs, (refusal?.retryAfterSeconds ?? 0) * 1000);
      await store.requeue(row.id, {
        attempts,
        scheduledAt: new Date(tickAt.getTime() + delay),
        errorCode: code,
      });
      result.requeued += 1;
    }
  }

  return result;
}
