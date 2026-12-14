import { prisma } from "@/lib/prisma";
import {
  isSlackOutreachEnabled,
  loadChannelMemberIds,
  nextSpacingMs,
  outreachAllowed,
  sendOutreachDm,
} from "@/lib/slack-outreach";

const maxAttempts = 3;
const sendSpacingMs = 1100;

type ClaimedRow = {
  id: string;
  userId: string;
  clientMsgId: string;
  attempts: number;
};

export type DrainConsentDmResult = {
  error?: string;
  sent?: number;
  claimed?: number;
  failed?: number;
  unreachable?: number;
  skipped?: number;
  remaining?: number;
  stopped?: boolean;
};

async function remainingCount(): Promise<number> {
  return prisma.slackOutreach.count({
    where: {
      status: { in: ["QUEUED", "FAILED"] },
      attempts: { lt: maxAttempts },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function drainConsentDmBatch(input: {
  resume?: boolean;
  startedByUserId: string;
  maxRows?: number;
}): Promise<DrainConsentDmResult> {
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const maxRows = input.maxRows ?? 15;

  await prisma.$executeRaw`
    UPDATE "SlackOutreach"
    SET status = 'QUEUED'::"SlackOutreachStatus",
        attempts = attempts - 1,
        "lastAttemptAt" = NULL,
        "errorCode" = NULL
    WHERE status = 'SENDING'::"SlackOutreachStatus"
      AND "lastAttemptAt" < now() - interval '10 minutes'
  `;

  let run = await prisma.slackOutreachRun.findFirst({
    where: { status: "RUNNING" },
    orderBy: { createdAt: "desc" },
  });
  if (!run) {
    const newest = await prisma.slackOutreachRun.findFirst({
      orderBy: { createdAt: "desc" },
    });
    if (newest?.status === "CANCELLED" && !input.resume) {
      return { sent: 0, remaining: await remainingCount(), stopped: true };
    }
    run = await prisma.slackOutreachRun.create({
      data: { startedByUserId: input.startedByUserId },
    });
  }
  const runId = run.id;

  let claimed: ClaimedRow[] = [];
  if (!run.cancelRequestedAt) {
    try {
      claimed = await prisma.$queryRaw<ClaimedRow[]>`
        UPDATE "SlackOutreach"
        SET status = 'SENDING'::"SlackOutreachStatus",
            "lastAttemptAt" = now(),
            attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM "SlackOutreach"
          WHERE status IN ('QUEUED'::"SlackOutreachStatus", 'FAILED'::"SlackOutreachStatus")
            AND attempts < 3
          ORDER BY "createdAt"
          LIMIT ${maxRows}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id, "userId", "clientMsgId", attempts
      `;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown error";
      return { error: `Could not claim rows: ${detail.slice(0, 300)}` };
    }
  }

  let sent = 0;
  let failed = 0;
  let unreachable = 0;
  let skipped = 0;
  let configError: string | null = null;
  const handled = new Set<string>();
  const memberIds =
    claimed.length > 0
      ? await loadChannelMemberIds(
          process.env.SLACK_BOT_TOKEN ?? "",
          process.env.SLACK_UPDATES_CHANNEL_ID,
        )
      : new Set<string>();

  for (const row of claimed) {
    const current = await prisma.slackOutreachRun.findUnique({
      where: { id: runId },
      select: { cancelRequestedAt: true },
    });
    if (current?.cancelRequestedAt) break;

    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      select: {
        slackId: true,
        slackDmConsent: true,
        slackUnreachableAt: true,
      },
    });

    const skipReason = !user?.slackId
      ? "missing_slack_id"
      : user.slackDmConsent !== "ALLOWED"
        ? "consent_withdrawn"
        : user.slackUnreachableAt
          ? "unreachable"
          : !outreachAllowed(user.slackId)
            ? "not_allowlisted"
            : null;

    if (skipReason) {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: { status: "SKIPPED", errorCode: skipReason },
      });
      handled.add(row.id);
      skipped += 1;
      continue;
    }

    const outcome = await sendOutreachDm({
      slackId: user!.slackId!,
      outreachId: row.id,
      clientMsgId: row.clientMsgId,
      alreadyInChannel: memberIds.has(user!.slackId!),
    });
    handled.add(row.id);
    if (!outcome.ok && outcome.failureClass === "unknown") {
      console.error("slack-outreach: unknown slack error code", {
        rowId: row.id,
        code: outcome.code,
      });
    }

    if (outcome.ok) {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          channelId: outcome.channelId,
          messageTs: outcome.messageTs,
          sentAt: new Date(),
          errorCode: null,
        },
      });
      sent += 1;
    } else if (outcome.failureClass === "permanent") {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: { status: "UNREACHABLE", errorCode: outcome.code },
      });
      await prisma.user.update({
        where: { id: row.userId },
        data: {
          slackUnreachableAt: new Date(),
          slackUnreachableReason: outcome.code,
        },
      });
      unreachable += 1;
    } else if (outcome.failureClass === "config") {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: {
          status: "QUEUED",
          errorCode: outcome.code,
          attempts: { decrement: 1 },
        },
      });
      configError = outcome.code;
      break;
    } else if (row.attempts < maxAttempts) {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: { status: "QUEUED", errorCode: outcome.code },
      });
    } else {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: { status: "FAILED", errorCode: outcome.code },
      });
      failed += 1;
    }

    await sleep(nextSpacingMs(outcome, sendSpacingMs));
  }

  const unhandled = claimed
    .filter((row) => !handled.has(row.id))
    .map((row) => row.id);
  if (unhandled.length > 0) {
    await prisma.slackOutreach.updateMany({
      where: { id: { in: unhandled } },
      data: {
        status: "QUEUED",
        attempts: { decrement: 1 },
        lastAttemptAt: null,
        errorCode: null,
      },
    });
  }

  const remaining = await remainingCount();
  if (remaining === 0) {
    await prisma.slackOutreachRun.updateMany({
      where: { id: runId, status: "RUNNING" },
      data: { status: "DONE", finishedAt: new Date() },
    });
  }

  if (configError) {
    return {
      error: `Slack rejected the request with "${configError}". Fix the app configuration and resume; nobody was marked unreachable.`,
      sent,
      failed,
      unreachable,
      skipped,
      remaining,
    };
  }

  return {
    sent,
    claimed: claimed.length,
    failed,
    unreachable,
    skipped,
    remaining,
  };
}