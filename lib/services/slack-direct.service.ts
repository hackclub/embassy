import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import type { SlackBlock, SlackMessage } from "@/lib/slack";
import { openDm, postDm, SlackApiError } from "@/lib/slack-api";
import type { Prisma } from "@/generated/prisma/client";

export const DIRECT_DM_MAX_LENGTH = 2800;

const directLog = createLogger({ component: "slack-direct" });

const maxAttempts = 3;
const sendSpacingMs = 1100;

type ClaimedDirectDm = {
  id: string;
  userId: string | null;
  slackId: string;
  message: string;
  blocks: unknown;
  attempts: number;
};

export type DirectDmResult = {
  error?: string;
  sent?: number;
  claimed?: number;
  failed?: number;
  unreachable?: number;
  skipped?: number;
};

export async function queueDirectDm(input: {
  slackId: string;
  message: string;
  blocks?: SlackBlock[];
  createdById?: string | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const user = await prisma.user.findFirst({
    where: { slackId: input.slackId },
    select: { id: true, slackDmConsent: true },
  });
  if (user?.slackDmConsent === "DENIED") {
    return {
      ok: false,
      error:
        "That person opted out of Embassy DMs. They can turn them back on from /unsubscribe.",
    };
  }
  const userId = user?.id ?? null;

  const created = await prisma.slackDirectDm.create({
    data: {
      slackId: input.slackId,
      message: input.message,
      blocks:
        input.blocks && input.blocks.length > 0
          ? (input.blocks as Prisma.InputJsonValue)
          : undefined,
      createdById: input.createdById ?? null,
      userId,
    },
    select: { id: true },
  });

  return { ok: true, id: created.id };
}

export async function sendDirectDm(input: {
  slackId: string;
  message: string;
  blocks?: SlackBlock[];
  createdById?: string | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const queued = await queueDirectDm(input);
  if (!queued.ok) return queued;

  const drained = await drainDirectDmsBatch(5);
  if (drained.error) {
    directLog.warn(
      { err: drained.error },
      "direct DM queued but first drain failed",
    );
  }

  return queued;
}

export async function recentDirectDms(limit = 8): Promise<
  Array<{
    id: string;
    slackId: string;
    message: string;
    status: string;
    attempts: number;
    errorCode: string | null;
    createdAt: Date;
  }>
> {
  return prisma.slackDirectDm.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      slackId: true,
      message: true,
      status: true,
      attempts: true,
      errorCode: true,
      createdAt: true,
    },
  });
}

export async function drainDirectDmsBatch(
  maxRows = 10,
): Promise<DirectDmResult> {
  await prisma.$executeRawUnsafe(`
    UPDATE "SlackDirectDm"
    SET status = 'QUEUED'::"SlackOutreachStatus",
        attempts = attempts - 1,
        "lastAttemptAt" = NULL,
        "errorCode" = NULL
    WHERE status = 'SENDING'::"SlackOutreachStatus"
      AND "lastAttemptAt" < now() - interval '10 minutes'
  `);

  let claimed: ClaimedDirectDm[] = [];
  try {
    claimed = await prisma.$queryRawUnsafe<ClaimedDirectDm[]>(
      `
      UPDATE "SlackDirectDm" d
      SET status = 'SENDING'::"SlackOutreachStatus",
          "lastAttemptAt" = now(),
          attempts = attempts + 1
      WHERE d.id IN (
        SELECT d.id FROM "SlackDirectDm" d
        WHERE d.status IN ('QUEUED'::"SlackOutreachStatus", 'FAILED'::"SlackOutreachStatus")
          AND d.attempts < $1
        ORDER BY d."createdAt"
        LIMIT $2
        FOR UPDATE SKIP LOCKED
      )
      RETURNING d.id, d."userId", d."slackId", d.message, d.blocks, d.attempts
      `,
      maxAttempts,
      maxRows,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown error";
    return { error: `Could not claim direct DMs: ${detail.slice(0, 300)}` };
  }

  let sent = 0;
  let failed = 0;
  let unreachable = 0;
  let skipped = 0;

  for (const row of claimed) {
    const user = await prisma.user.findUnique({
      where: { slackId: row.slackId },
      select: { id: true, slackDmConsent: true, slackUnreachableAt: true },
    });
    const skipReason =
      user?.slackDmConsent === "DENIED"
        ? "consent_withdrawn"
        : user?.slackUnreachableAt
          ? "unreachable"
          : null;
    if (skipReason) {
      await prisma.slackDirectDm.update({
        where: { id: row.id },
        data: { status: "SKIPPED", skipReason },
      });
      skipped += 1;
      continue;
    }

    const outcome = await sendDirectDmMessage({
      slackId: row.slackId,
      message: row.message,
      blocks: Array.isArray(row.blocks) ? (row.blocks as SlackBlock[]) : [],
      dmId: row.id,
    });
    if (outcome.ok) {
      await prisma.slackDirectDm.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          channelId: outcome.channelId,
          messageTs: outcome.messageTs,
          sentAt: new Date(),
        },
      });
      sent += 1;
    } else if (outcome.failureClass === "permanent") {
      await prisma.slackDirectDm.update({
        where: { id: row.id },
        data: { status: "UNREACHABLE", errorCode: outcome.code },
      });
      if (user) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            slackUnreachableAt: new Date(),
            slackUnreachableReason: outcome.code,
          },
        });
      }
      unreachable += 1;
    } else if (outcome.failureClass === "config") {
      await prisma.slackDirectDm.update({
        where: { id: row.id },
        data: { status: "QUEUED", attempts: { decrement: 1 } },
      });
      return { sent, failed, unreachable, skipped, error: outcome.code };
    } else if (outcome.failureClass === "unknown") {
      directLog.error({ rowId: row.id, code: outcome.code }, "unknown slack error code");
      const exhausted = row.attempts >= maxAttempts;
      await prisma.slackDirectDm.update({
        where: { id: row.id },
        data: { status: exhausted ? "FAILED" : "QUEUED", errorCode: outcome.code },
      });
      if (exhausted) failed += 1;
    } else {
      if (row.attempts >= maxAttempts - 1) {
        await prisma.slackDirectDm.update({
          where: { id: row.id },
          data: { status: "FAILED", errorCode: outcome.code },
        });
        failed += 1;
      } else {
        await prisma.slackDirectDm.update({
          where: { id: row.id },
          data: { status: "QUEUED", attempts: { decrement: 1 } },
        });
      }
    }

    await sleep(sendSpacingMs);
  }

  return { sent, claimed: claimed.length, failed, unreachable, skipped };
}

export async function sendDirectDmMessage(input: {
  slackId: string;
  message: string;
  blocks?: SlackBlock[];
  dmId: string;
}): Promise<
  | { ok: true; channelId: string; messageTs: string }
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
    const channelId = await openDm(token, input.slackId);
    const message: SlackMessage = {
      text: input.message,
      blocks: input.blocks ?? [],
    };
    const messageTs = await postDm(token, channelId, message, input.dmId);
    return { ok: true, channelId, messageTs };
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
