// over 400 lines: queue, drain and stats share claim and retry state for the one invite table
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import {
  inviteToChannel,
  listChannelMembers,
  SlackApiError,
} from "@/lib/slack-api";
import {
  leftSlackIds,
  recordChannelLeaves,
} from "@/lib/services/slackChannelLeave.service";

const inviteLog = createLogger({ component: "slack-channel-invite" });

const maxAttempts = 3;
const sendSpacingMs = 1100;
const enqueueChunkSize = 500;
const leftChannelCode = "left_channel";

type ClaimedInvite = {
  id: string;
  userId: string;
  channelId: string;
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

export function inviteChannelIds(): string[] {
  const raw = process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID ?? "";
  return [
    ...new Set(
      raw
        .split(",")
        .map((channelId) => channelId.trim())
        .filter(Boolean),
    ),
  ];
}

export function isChannelInviteEnabled(): boolean {
  return (
    process.env.FEATURE_SLACK_OUTREACH === "true" &&
    Boolean(process.env.SLACK_BOT_TOKEN?.trim()) &&
    inviteChannelIds().length > 0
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
  const left = await prisma.slackChannelLeave.findMany({
    where: { slackId },
    select: { channelId: true },
  });
  const leftChannels = new Set(left.map((row) => row.channelId));
  const data = inviteChannelIds()
    .filter((channelId) => !leftChannels.has(channelId))
    .map((channelId) => ({ userId, channelId }));
  if (data.length === 0) return;
  await prisma.slackChannelInvite.createMany({ data, skipDuplicates: true });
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
  const channelIds = inviteChannelIds();
  const primaryChannelId = channelIds[0] ?? "";
  await adoptLegacyInvites(primaryChannelId);

  const ignored = await ignoredSlackIds();
  const users = await prisma.user.findMany({
    where: { slackId: { notIn: ["", ...ignored] } },
    select: { id: true, slackId: true },
  });

  let queued = 0;
  let alreadyMembers = 0;

  for (const channelId of channelIds) {
    const memberIds = await channelMemberIds(token, channelId);
    const left = await leftSlackIds(channelId);
    if (memberIds) {
      for (const slackId of await inferLeaves(channelId, memberIds)) {
        left.add(slackId);
      }
    }
    const members = memberIds ?? new Set<string>();
    const eligible = users.filter(
      (user) => user.slackId === null || !left.has(user.slackId),
    );

    for (let start = 0; start < eligible.length; start += enqueueChunkSize) {
      const chunk = eligible.slice(start, start + enqueueChunkSize);
      const inChannel = chunk.filter(
        (user) => user.slackId !== null && members.has(user.slackId),
      );
      const rest = chunk.filter(
        (user) => user.slackId === null || !members.has(user.slackId),
      );

      if (inChannel.length > 0) {
        const now = new Date();
        await prisma.slackChannelInvite.updateMany({
          where: {
            channelId,
            userId: { in: inChannel.map((user) => user.id) },
            status: { not: "SENT" },
          },
          data: { status: "SENT", sentAt: now, errorCode: null },
        });
        const created = await prisma.slackChannelInvite.createMany({
          data: inChannel.map((user) => ({
            userId: user.id,
            channelId,
            status: "SENT" as const,
            sentAt: now,
          })),
          skipDuplicates: true,
        });
        alreadyMembers += created.count;
      }

      if (rest.length > 0) {
        const created = await prisma.slackChannelInvite.createMany({
          data: rest.map((user) => ({ userId: user.id, channelId })),
          skipDuplicates: true,
        });
        queued += created.count;
      }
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
      channelId: { in: channelIds },
      status: { in: ["FAILED", "SKIPPED"] },
      OR: [{ errorCode: null }, { errorCode: { not: leftChannelCode } }],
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

  const channelIds = inviteChannelIds();
  const primaryChannelId = channelIds[0] ?? "";
  await adoptLegacyInvites(primaryChannelId);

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
          AND "channelId" = ANY(${channelIds}::text[])
          AND (${onlyUserId}::text IS NULL OR "userId" = ${onlyUserId})
        ORDER BY "createdAt"
        LIMIT ${maxRows}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, "userId", "channelId", attempts
    `;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown error";
    return {
      error: `Could not claim channel invites: ${detail.slice(0, 300)}`,
    };
  }

  const token = process.env.SLACK_BOT_TOKEN?.trim() ?? "";
  const membersByChannel = new Map<string, Set<string>>();
  const leftByChannel = new Map<string, Set<string>>();
  const ignored =
    claimed.length > 0 ? await ignoredSlackIds() : new Set<string>();

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of claimed) {
    const channelId = row.channelId;
    const isPrimary = channelId === primaryChannelId;
    let left = leftByChannel.get(channelId);
    if (!left) {
      left = await leftSlackIds(channelId);
      leftByChannel.set(channelId, left);
    }
    let memberIds = membersByChannel.get(channelId);
    if (!memberIds) {
      // a single signup invite skips listing the whole channel; already_in_channel covers it
      memberIds = onlyUserId
        ? new Set<string>()
        : ((await channelMemberIds(token, channelId)) ?? new Set<string>());
      membersByChannel.set(channelId, memberIds);
    }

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

    if (left.has(slackId)) {
      await prisma.slackChannelInvite.update({
        where: { id: row.id },
        data: { status: "SKIPPED", errorCode: leftChannelCode },
      });
      skipped += 1;
      continue;
    }

    if (isPrimary && user?.slackChannelJoinedAt) {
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
      await tryMarkJoined(row.id, row.userId, isPrimary);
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
        (error.failureClass === "config" || channelAccessCodes.has(error.code))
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
          error: configErrorMessage(error.code, channelId),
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

        inviteLog.warn(
          { userId: row.userId, channelId, code },
          "channel invite failed",
        );
      }
    }

    if (joined) {
      await tryMarkJoined(row.id, row.userId, isPrimary);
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
  // one row per configured channel; claiming just one left the others waiting on the cron
  return drainChannelInviteBatch(Math.max(inviteChannelIds().length, 1), userId);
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

async function markJoined(
  inviteId: string,
  userId: string,
  isPrimary: boolean,
): Promise<void> {
  const now = new Date();
  await prisma.slackChannelInvite.update({
    where: { id: inviteId },
    data: { status: "SENT", sentAt: now, errorCode: null },
  });
  // slackChannelJoinedAt predates multiple channels and tracks only the first one
  if (!isPrimary) return;
  await prisma.user.update({
    where: { id: userId },
    data: { slackChannelJoinedAt: now },
  });
}

async function tryMarkJoined(
  inviteId: string,
  userId: string,
  isPrimary: boolean,
): Promise<void> {
  try {
    await markJoined(inviteId, userId, isPrimary);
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

// the app lost the channel: every row would fail, so stop and requeue instead of skipping
const channelAccessCodes = new Set(["channel_not_found", "not_in_channel"]);

function configErrorMessage(code: string, channelId: string): string {
  if (code === "channel_not_found" || code === "not_in_channel") {
    return `Slack cannot see ${channelId}. Add the app to the channel; a private channel also needs groups:read and groups:write.`;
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

// rows from before invites were per channel belong to the first channel
async function adoptLegacyInvites(channelId: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "SlackChannelInvite" AS legacy
    SET "channelId" = ${channelId}
    WHERE legacy."channelId" = ''
      AND NOT EXISTS (
        SELECT 1 FROM "SlackChannelInvite" AS current
        WHERE current."userId" = legacy."userId"
          AND current."channelId" = ${channelId}
      )
  `;
}

async function inferLeaves(
  channelId: string,
  memberIds: Set<string>,
): Promise<string[]> {
  const sent = await prisma.slackChannelInvite.findMany({
    where: { channelId, status: "SENT" },
    select: { user: { select: { slackId: true } } },
  });
  const leftIds = sent
    .map((row) => row.user.slackId?.trim() ?? "")
    .filter((slackId) => slackId && !memberIds.has(slackId));
  await recordChannelLeaves(
    leftIds.map((slackId) => ({ slackId, channelId })),
  );
  return leftIds;
}

async function channelMemberIds(
  token: string,
  channelId: string,
): Promise<Set<string> | null> {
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
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
