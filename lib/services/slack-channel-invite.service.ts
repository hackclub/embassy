import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import {
  inviteToChannel,
  listChannelMembers,
  SlackApiError,
} from "@/lib/slack-api";

const inviteLog = createLogger({ component: "slack-channel-invite" });

const maxAttempts = 3;
const sendSpacingMs = 1100;
const enqueueChunkSize = 500;

type ClaimedInvite = {
  id: string;
  userId: string;
  attempts: number;
};

export type QueueChannelInvitesResult = {
  error?: string;
  queued?: number;
  alreadyMembers?: number;
  considered?: number;
};

export type DrainChannelInviteResult = {
  error?: string;
  sent?: number;
  claimed?: number;
  failed?: number;
  skipped?: number;
  remaining?: number;
};

export type ChannelInviteStats = {
  queued: number;
  sending: number;
  sent: number;
  failed: number;
  skipped: number;
  skippedReasons: Array<{ code: string; count: number }>;
  ignored: number;
  signedUpWithSlack: number;
};

export type InviteIgnore = {
  slackId: string;
  createdAt: Date;
};

const slackUserIdPattern = /^[UW][A-Z0-9]{5,}$/;

export function inviteChannelId(): string {
  return process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID?.trim() ?? "";
}

export function isChannelInviteEnabled(): boolean {
  return (
    process.env.FEATURE_SLACK_OUTREACH === "true" &&
    Boolean(process.env.SLACK_BOT_TOKEN?.trim()) &&
    inviteChannelId().length > 0
  );
}

export async function enqueueChannelInvite(userId: string): Promise<void> {
  if (!isChannelInviteEnabled()) return;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { slackId: true },
  });
  const slackId = user?.slackId?.trim() ?? "";
  if (!slackId) return;
  if (
    await prisma.slackChannelInviteIgnore.findUnique({ where: { slackId } })
  ) {
    return;
  }
  await prisma.slackChannelInvite.createMany({
    data: [{ userId }],
    skipDuplicates: true,
  });
}

export async function listInviteIgnores(): Promise<InviteIgnore[]> {
  return prisma.slackChannelInviteIgnore.findMany({
    select: { slackId: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
}

export function normalizeSlackUserId(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  return slackUserIdPattern.test(value) ? value : null;
}

export async function addInviteIgnore(
  input: string,
): Promise<{ error?: string; slackId?: string }> {
  const slackId = normalizeSlackUserId(input);
  if (!slackId) {
    return { error: "Enter a Slack user id, like U0123ABCD." };
  }
  await prisma.slackChannelInviteIgnore.createMany({
    data: [{ slackId }],
    skipDuplicates: true,
  });
  return { slackId };
}

export async function removeInviteIgnore(
  input: string,
): Promise<{ error?: string; slackId?: string }> {
  const slackId = normalizeSlackUserId(input);
  if (!slackId) {
    return { error: "Enter a Slack user id, like U0123ABCD." };
  }
  await prisma.slackChannelInviteIgnore.deleteMany({ where: { slackId } });
  return { slackId };
}

export async function queueChannelInvites(): Promise<QueueChannelInvitesResult> {
  if (!isChannelInviteEnabled()) {
    return { error: "Slack channel invites are off." };
  }

  const token = process.env.SLACK_BOT_TOKEN?.trim() ?? "";
  const channelId = inviteChannelId();
  const memberIds = await channelMemberIds(token, channelId);

  const ignored = await ignoredSlackIds();
  const users = await prisma.user.findMany({
    where: { slackId: { notIn: ["", ...ignored] } },
    select: { id: true, slackId: true },
  });

  let queued = 0;
  let alreadyMembers = 0;

  for (let start = 0; start < users.length; start += enqueueChunkSize) {
    const chunk = users.slice(start, start + enqueueChunkSize);
    const members = chunk.filter(
      (user) => user.slackId !== null && memberIds.has(user.slackId),
    );
    const rest = chunk.filter(
      (user) => user.slackId === null || !memberIds.has(user.slackId),
    );

    if (members.length > 0) {
      const now = new Date();
      await prisma.slackChannelInvite.updateMany({
        where: {
          userId: { in: members.map((user) => user.id) },
          status: { not: "SENT" },
        },
        data: { status: "SENT", sentAt: now, errorCode: null },
      });
      const created = await prisma.slackChannelInvite.createMany({
        data: members.map((user) => ({
          userId: user.id,
          status: "SENT" as const,
          sentAt: now,
        })),
        skipDuplicates: true,
      });
      alreadyMembers += created.count;
    }

    if (rest.length > 0) {
      const created = await prisma.slackChannelInvite.createMany({
        data: rest.map((user) => ({ userId: user.id })),
        skipDuplicates: true,
      });
      queued += created.count;
    }
  }

  // a second click retries the rows that failed or had no Slack id yet
  const ignoredUserIds =
    ignored.size > 0
      ? (
          await prisma.user.findMany({
            where: { slackId: { in: [...ignored] } },
            select: { id: true },
          })
        ).map((user) => user.id)
      : [];
  await prisma.slackChannelInvite.updateMany({
    where: {
      status: { in: ["FAILED", "SKIPPED"] },
      ...(ignoredUserIds.length > 0
        ? { userId: { notIn: ignoredUserIds } }
        : {}),
    },
    data: {
      status: "QUEUED",
      attempts: 0,
      errorCode: null,
      lastAttemptAt: null,
      sentAt: null,
    },
  });

  return { queued, alreadyMembers, considered: users.length };
}

export async function drainChannelInviteBatch(
  maxRows = 25,
  onlyUserId: string | null = null,
): Promise<DrainChannelInviteResult> {
  if (!isChannelInviteEnabled()) {
    return { error: "Slack channel invites are off." };
  }

  await prisma.$executeRaw`
    UPDATE "SlackChannelInvite"
    SET status = 'QUEUED'::"SlackOutreachStatus",
        attempts = attempts - 1,
        "lastAttemptAt" = NULL,
        "errorCode" = NULL
    WHERE status = 'SENDING'::"SlackOutreachStatus"
      AND "lastAttemptAt" < now() - interval '10 minutes'
  `;

  let claimed: ClaimedInvite[];
  try {
    claimed = await prisma.$queryRaw<ClaimedInvite[]>`
      UPDATE "SlackChannelInvite"
      SET status = 'SENDING'::"SlackOutreachStatus",
          "lastAttemptAt" = now(),
          attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM "SlackChannelInvite"
        WHERE status IN ('QUEUED'::"SlackOutreachStatus", 'FAILED'::"SlackOutreachStatus")
          AND attempts < ${maxAttempts}
          AND (${onlyUserId}::text IS NULL OR "userId" = ${onlyUserId})
        ORDER BY "createdAt"
        LIMIT ${maxRows}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, "userId", attempts
    `;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown error";
    return {
      error: `Could not claim channel invites: ${detail.slice(0, 300)}`,
    };
  }

  const token = process.env.SLACK_BOT_TOKEN?.trim() ?? "";
  const channelId = inviteChannelId();
  // a single signup invite skips listing the whole channel; already_in_channel covers it
  const memberIds =
    claimed.length > 0 && !onlyUserId
      ? await channelMemberIds(token, channelId)
      : new Set<string>();
  const ignored =
    claimed.length > 0 ? await ignoredSlackIds() : new Set<string>();

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of claimed) {
    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      select: { slackId: true, slackChannelJoinedAt: true },
    });
    const slackId = user?.slackId?.trim() ?? "";

    if (!slackId) {
      await prisma.slackChannelInvite.update({
        where: { id: row.id },
        data: { status: "SKIPPED", errorCode: "missing_slack_id" },
      });
      skipped += 1;
      continue;
    }

    if (ignored.has(slackId)) {
      await prisma.slackChannelInvite.update({
        where: { id: row.id },
        data: { status: "SKIPPED", errorCode: "ignored" },
      });
      skipped += 1;
      continue;
    }

    if (user?.slackChannelJoinedAt) {
      await prisma.slackChannelInvite.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          sentAt: user.slackChannelJoinedAt,
          errorCode: null,
        },
      });
      skipped += 1;
      continue;
    }

    if (memberIds.has(slackId)) {
      await tryMarkJoined(row.id, row.userId);
      sent += 1;
      continue;
    }

    let joined = false;
    try {
      await inviteToChannel(token, channelId, slackId);
      joined = true;
    } catch (error) {
      if (
        error instanceof SlackApiError &&
        error.code === "already_in_channel"
      ) {
        joined = true;
      } else if (
        error instanceof SlackApiError &&
        error.failureClass === "config"
      ) {
        await prisma.slackChannelInvite.update({
          where: { id: row.id },
          data: {
            status: "QUEUED",
            errorCode: error.code,
            attempts: { decrement: 1 },
          },
        });
        await releaseClaimed(claimed, row.id);
        return {
          error: configErrorMessage(error.code),
          sent,
          claimed: claimed.length,
          failed,
          skipped,
          remaining: await remainingCount(),
        };
      } else {
        const code =
          error instanceof SlackApiError ? error.code : "network_error";
        const permanent =
          error instanceof SlackApiError && error.failureClass === "permanent";
        const exhausted = row.attempts >= maxAttempts;

        if (permanent) {
          await prisma.slackChannelInvite.update({
            where: { id: row.id },
            data: { status: "SKIPPED", errorCode: code },
          });
          skipped += 1;
        } else if (exhausted) {
          await prisma.slackChannelInvite.update({
            where: { id: row.id },
            data: { status: "FAILED", errorCode: code },
          });
          failed += 1;
        } else {
          await prisma.slackChannelInvite.update({
            where: { id: row.id },
            data: { status: "QUEUED", errorCode: code },
          });
        }

        inviteLog.warn({ userId: row.userId, code }, "channel invite failed");
      }
    }

    if (joined) {
      await tryMarkJoined(row.id, row.userId);
      sent += 1;
    }

    if (!onlyUserId) await sleep(sendSpacingMs);
  }

  return {
    sent,
    claimed: claimed.length,
    failed,
    skipped,
    remaining: await remainingCount(),
  };
}

export async function sendChannelInviteNow(
  userId: string,
): Promise<DrainChannelInviteResult> {
  return drainChannelInviteBatch(1, userId);
}

export async function drainChannelInvitesBurst(input?: {
  deadlineMs?: number;
  batchSize?: number;
}): Promise<DrainChannelInviteResult> {
  const deadline = Date.now() + (input?.deadlineMs ?? 120_000);
  const batchSize = input?.batchSize ?? 50;

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let claimed = 0;

  while (Date.now() < deadline) {
    const result = await drainChannelInviteBatch(batchSize);
    if (result.error) {
      return {
        error: result.error,
        sent: sent + (result.sent ?? 0),
        claimed: claimed + (result.claimed ?? 0),
        failed: failed + (result.failed ?? 0),
        skipped: skipped + (result.skipped ?? 0),
        remaining: result.remaining,
      };
    }

    sent += result.sent ?? 0;
    failed += result.failed ?? 0;
    skipped += result.skipped ?? 0;
    claimed += result.claimed ?? 0;

    if ((result.claimed ?? 0) === 0) break;
  }

  return { sent, claimed, failed, skipped, remaining: await remainingCount() };
}

export async function channelInviteStats(): Promise<ChannelInviteStats> {
  const [groups, skippedGroups, ignored, signedUpWithSlack] = await Promise.all(
    [
      prisma.slackChannelInvite.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.slackChannelInvite.groupBy({
        by: ["errorCode"],
        where: { status: "SKIPPED" },
        _count: { _all: true },
      }),
      prisma.slackChannelInviteIgnore.count(),
      prisma.user.count({ where: { slackId: { notIn: [""] } } }),
    ],
  );

  const count = (status: string) =>
    groups.find((group) => group.status === status)?._count._all ?? 0;

  return {
    queued: count("QUEUED"),
    sending: count("SENDING"),
    sent: count("SENT"),
    failed: count("FAILED"),
    skipped: count("SKIPPED"),
    skippedReasons: skippedGroups.map((group) => ({
      code: group.errorCode ?? "unknown",
      count: group._count._all,
    })),
    ignored,
    signedUpWithSlack,
  };
}

async function markJoined(inviteId: string, userId: string): Promise<void> {
  const now = new Date();
  await prisma.slackChannelInvite.update({
    where: { id: inviteId },
    data: { status: "SENT", sentAt: now, errorCode: null },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { slackChannelJoinedAt: now },
  });
}

async function tryMarkJoined(inviteId: string, userId: string): Promise<void> {
  try {
    await markJoined(inviteId, userId);
  } catch (error) {
    inviteLog.warn(
      {
        inviteId,
        userId,
        err: error instanceof Error ? error.message : String(error),
      },
      "channel_invite_mark_failed",
    );
  }
}

async function releaseClaimed(
  rows: ClaimedInvite[],
  keepId: string,
): Promise<void> {
  const ids = rows.filter((row) => row.id !== keepId).map((row) => row.id);
  if (ids.length === 0) return;
  await prisma.slackChannelInvite.updateMany({
    where: { id: { in: ids }, status: "SENDING" },
    data: {
      status: "QUEUED",
      attempts: { decrement: 1 },
      lastAttemptAt: null,
    },
  });
}

function configErrorMessage(code: string): string {
  if (code === "channel_not_found" || code === "not_in_channel") {
    return `Slack cannot see ${inviteChannelId()}. Add the app to the channel; a private channel also needs groups:read and groups:write.`;
  }
  if (code === "missing_scope") {
    return "The Slack app is missing a scope. Add groups:read and groups:write for a private channel, then reinstall the app.";
  }
  return `Slack rejected the invite with "${code}". Fix the Slack app configuration and try again.`;
}

async function remainingCount(): Promise<number> {
  return prisma.slackChannelInvite.count({ where: { status: "QUEUED" } });
}

async function ignoredSlackIds(): Promise<Set<string>> {
  const rows = await prisma.slackChannelInviteIgnore.findMany({
    select: { slackId: true },
  });
  return new Set(rows.map((row) => row.slackId));
}

async function channelMemberIds(
  token: string,
  channelId: string,
): Promise<Set<string>> {
  try {
    return await listChannelMembers(token, channelId);
  } catch (error) {
    inviteLog.warn(
      {
        channelId,
        err: error instanceof Error ? error.message : String(error),
      },
      "channel_member_fetch_failed",
    );
    return new Set<string>();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
