import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import type { SlackBlock, SlackMessage } from "@/lib/slack";
import { channelTerminalCodes, postMessage, SlackApiError } from "@/lib/slack-api";
import type { Prisma } from "@/generated/prisma/client";

export const CHANNEL_POST_MAX_LENGTH = 2800;

const channelLog = createLogger({ component: "slack-channel" });

const maxAttempts = 3;
const sendSpacingMs = 1100;

type ClaimedPost = {
  id: string;
  channelId: string;
  message: string;
  blocks: unknown;
  attempts: number;
};

export type ChannelPostResult = {
  error?: string;
  sent?: number;
  claimed?: number;
  failed?: number;
};

export async function createChannelPost(input: {
  channelId: string;
  message: string;
  blocks?: SlackBlock[];
  createdById?: string | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const created = await prisma.slackChannelPost.create({
    data: {
      channelId: input.channelId,
      message: input.message,
      blocks:
        input.blocks && input.blocks.length > 0
          ? (input.blocks as Prisma.InputJsonValue)
          : undefined,
      createdById: input.createdById ?? null,
    },
    select: { id: true },
  });

  const drained = await drainChannelPostsBatch(5);
  if (drained.error) {
    channelLog.warn(
      { err: drained.error },
      "channel post queued but first drain failed",
    );
  }

  return { ok: true, id: created.id };
}

export async function recentChannelPosts(limit = 8): Promise<
  Array<{
    id: string;
    channelId: string;
    message: string;
    status: string;
    attempts: number;
    errorCode: string | null;
    createdAt: Date;
  }>
> {
  return prisma.slackChannelPost.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      channelId: true,
      message: true,
      status: true,
      attempts: true,
      errorCode: true,
      createdAt: true,
    },
  });
}

export async function drainChannelPostsBatch(
  maxRows = 10,
): Promise<ChannelPostResult> {
  await prisma.$executeRawUnsafe(`
    UPDATE "SlackChannelPost"
    SET status = 'QUEUED'::"SlackOutreachStatus",
        attempts = attempts - 1,
        "lastAttemptAt" = NULL,
        "errorCode" = NULL
    WHERE status = 'SENDING'::"SlackOutreachStatus"
      AND "lastAttemptAt" < now() - interval '10 minutes'
  `);

  let claimed: ClaimedPost[] = [];
  try {
    claimed = await prisma.$queryRawUnsafe<ClaimedPost[]>(
      `
      UPDATE "SlackChannelPost" p
      SET status = 'SENDING'::"SlackOutreachStatus",
          "lastAttemptAt" = now(),
          attempts = attempts + 1
      WHERE p.id IN (
        SELECT p.id FROM "SlackChannelPost" p
        WHERE p.status IN ('QUEUED'::"SlackOutreachStatus", 'FAILED'::"SlackOutreachStatus")
          AND p.attempts < $1
        ORDER BY p."createdAt"
        LIMIT $2
        FOR UPDATE SKIP LOCKED
      )
      RETURNING p.id, p."channelId", p.message, p.blocks, p.attempts
      `,
      maxAttempts,
      maxRows,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown error";
    return { error: `Could not claim channel posts: ${detail.slice(0, 300)}` };
  }

  let sent = 0;
  let failed = 0;

  for (const row of claimed) {
    const outcome = await sendChannelPostMessage({
      channelId: row.channelId,
      message: row.message,
      blocks: Array.isArray(row.blocks) ? (row.blocks as SlackBlock[]) : [],
      postId: row.id,
    });
    if (!outcome.ok && outcome.failureClass === "unknown") {
      channelLog.error({ rowId: row.id, code: outcome.code }, "unknown slack error code");
    }

    if (outcome.ok) {
      await prisma.slackChannelPost.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          messageTs: outcome.messageTs,
          sentAt: new Date(),
          errorCode: null,
        },
      });
      sent += 1;
    } else if (outcome.failureClass === "permanent" || channelTerminalCodes.has(outcome.code)) {
      await prisma.slackChannelPost.update({
        where: { id: row.id },
        data: { status: "FAILED", errorCode: outcome.code },
      });
      failed += 1;
    } else if (outcome.failureClass === "config") {
      await prisma.slackChannelPost.update({
        where: { id: row.id },
        data: {
          status: "QUEUED",
          errorCode: outcome.code,
          attempts: { decrement: 1 },
        },
      });
      return { sent, failed, error: outcome.code };
    } else if (row.attempts < maxAttempts) {
      await prisma.slackChannelPost.update({
        where: { id: row.id },
        data: { status: "QUEUED", errorCode: outcome.code },
      });
    } else {
      await prisma.slackChannelPost.update({
        where: { id: row.id },
        data: { status: "FAILED", errorCode: outcome.code },
      });
      failed += 1;
    }

    await sleep(sendSpacingMs);
  }

  return { sent, claimed: claimed.length, failed };
}

export async function sendChannelPostMessage(input: {
  channelId: string;
  message: string;
  blocks?: SlackBlock[];
  postId: string;
}): Promise<
  | { ok: true; messageTs: string }
  | {
      ok: false;
      failureClass: "permanent" | "config" | "unknown" | "transient";
      code: string;
    }
> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!token)
    return { ok: false, failureClass: "config", code: "slack_disabled" };
  try {
    const message: SlackMessage = {
      text: input.message,
      blocks: input.blocks ?? [],
    };
    const messageTs = await postMessage(token, input.channelId, message, input.postId);
    return { ok: true, messageTs };
  } catch (error) {
    if (error instanceof SlackApiError) {
      return { ok: false, failureClass: error.failureClass, code: error.code };
    }
    return { ok: false, failureClass: "transient", code: "network_error" };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
