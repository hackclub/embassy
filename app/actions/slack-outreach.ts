"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/guards";
import { auditLog } from "@/lib/audit";
import {
  isSlackOutreachEnabled,
  loadChannelMemberIds,
  nextSpacingMs,
  outreachAllowed,
  sendOutreachDm,
} from "@/lib/slack-outreach";

const batchSize = 15;
const sendSpacingMs = 1100;
const maxAttempts = 3;

type ClaimedRow = {
  id: string;
  userId: string;
  clientMsgId: string;
  attempts: number;
};

export type QueueOutreachResult = {
  error?: string;
  queued?: number;
  skipped?: number;
};

export type RunOutreachBatchResult = {
  error?: string;
  sent?: number;
  claimed?: number;
  failed?: number;
  unreachable?: number;
  skipped?: number;
  remaining?: number;
  stopped?: boolean;
};

export type RequeueOutreachResult = {
  error?: string;
  requeued?: number;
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

export async function queueSlackOutreachAction(): Promise<QueueOutreachResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const users = await prisma.user.findMany({
    where: {
      slackId: { notIn: [""] },
      slackDmConsent: "ALLOWED",
      slackUnreachableAt: null,
      slackOutreach: { is: null },
    },
    select: { id: true },
  });

  if (users.length === 0) return { queued: 0, skipped: 0 };

  const run = await prisma.slackOutreachRun.create({
    data: { startedByUserId: actor.id },
  });

  const created = await prisma.slackOutreach.createMany({
    data: users.map((user) => ({ userId: user.id, runId: run.id })),
    skipDuplicates: true,
  });

  if (created.count === 0) {
    await prisma.slackOutreachRun.update({
      where: { id: run.id },
      data: { status: "DONE", finishedAt: new Date() },
    });
  }

  await auditLog({
    entityType: "SlackOutreachRun",
    entityId: run.id,
    action: "SLACK_OUTREACH_QUEUED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { queued: created.count, considered: users.length },
    description: `Queued ${created.count} Slack consent DMs`,
  });

  revalidatePath("/admin/slack");
  return { queued: created.count, skipped: users.length - created.count };
}

export async function runSlackOutreachBatchAction(options?: {
  resume?: boolean;
}): Promise<RunOutreachBatchResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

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
    if (newest?.status === "CANCELLED" && !options?.resume) {
      return { sent: 0, remaining: await remainingCount(), stopped: true };
    }
    run = await prisma.slackOutreachRun.create({
      data: { startedByUserId: actor.id },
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
          LIMIT ${batchSize}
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
      userId: row.userId,
      outreachId: row.id,
      clientMsgId: row.clientMsgId,
      alreadyInChannel: memberIds.has(user!.slackId!),
    });
    handled.add(row.id);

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

  await auditLog({
    entityType: "SlackOutreachRun",
    entityId: runId,
    action: "SLACK_OUTREACH_BATCH",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { sent, failed, unreachable, skipped, remaining, configError },
    description: `Slack outreach batch: ${sent} sent, ${failed} failed, ${unreachable} unreachable`,
  });

  revalidatePath("/admin/slack");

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

export async function resendToMeAction(): Promise<RunOutreachBatchResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const user = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { id: true, slackId: true, slackDmConsent: true },
  });
  if (!user?.slackId) return { error: "Your account has no Slack ID." };
  if (user.slackDmConsent !== "ALLOWED")
    return { error: "Your DMs are turned off." };
  if (!outreachAllowed(user.slackId))
    return { error: "Your Slack ID is not on the allowlist." };

  let run = await prisma.slackOutreachRun.findFirst({
    where: { status: "RUNNING" },
    orderBy: { createdAt: "desc" },
  });
  if (!run) {
    run = await prisma.slackOutreachRun.create({
      data: { startedByUserId: actor.id },
    });
  }

  const row = await prisma.slackOutreach.upsert({
    where: { userId: user.id },
    create: { userId: user.id, runId: run.id },
    update: {
      status: "SENDING",
      attempts: { increment: 1 },
      errorCode: null,
      lastAttemptAt: new Date(),
      clientMsgId: randomUUID(),
    },
    select: { id: true, clientMsgId: true },
  });

  const memberIds = await loadChannelMemberIds(
    process.env.SLACK_BOT_TOKEN ?? "",
    process.env.SLACK_UPDATES_CHANNEL_ID,
  );
  const outcome = await sendOutreachDm({
    slackId: user.slackId,
    userId: user.id,
    outreachId: row.id,
    clientMsgId: row.clientMsgId,
    alreadyInChannel: memberIds.has(user.slackId),
  });

  if (!outcome.ok) {
    await prisma.slackOutreach.update({
      where: { id: row.id },
      data: { status: "FAILED", errorCode: outcome.code },
    });
    return { error: `Slack rejected the DM with "${outcome.code}".` };
  }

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

  await auditLog({
    entityType: "SlackOutreach",
    entityId: row.id,
    action: "SLACK_OUTREACH_RESENT",
    actor: actor.id,
    actorType: "ADMIN",
    description: "Resent the consent DM to the signed-in admin",
  });

  revalidatePath("/admin/slack");
  return { sent: 1, claimed: 1, remaining: await remainingCount() };
}

export async function requeueSlackOutreachAction(): Promise<RequeueOutreachResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const rows = await prisma.slackOutreach.findMany({
    where: {
      OR: [
        { status: { in: ["FAILED", "SKIPPED"] } },
        { status: "QUEUED", attempts: { gte: 3 } },
      ],
    },
    select: {
      id: true,
      user: { select: { slackId: true, slackDmConsent: true } },
    },
  });

  const ids = rows
    .filter((row) => {
      const slackId = row.user.slackId;
      return (
        row.user.slackDmConsent === "ALLOWED" &&
        slackId !== null &&
        slackId !== "" &&
        outreachAllowed(slackId)
      );
    })
    .map((row) => row.id);

  if (ids.length > 0) {
    await prisma.slackOutreach.updateMany({
      where: { id: { in: ids } },
      data: {
        status: "QUEUED",
        attempts: 0,
        errorCode: null,
        lastAttemptAt: null,
        sentAt: null,
      },
    });

    // slack dedupes on client_msg_id, so a requeued row needs a fresh one to send again
    await prisma.$executeRaw`
      UPDATE "SlackOutreach"
      SET "clientMsgId" = gen_random_uuid()::text
      WHERE id = ANY(${ids}::text[])
    `;

    await auditLog({
      entityType: "SlackOutreach",
      entityId: "requeue",
      action: "SLACK_OUTREACH_REQUEUED",
      actor: actor.id,
      actorType: "ADMIN",
      afterValue: { requeued: ids.length },
      description: `Requeued ${ids.length} failed and skipped Slack consent DMs`,
    });
  }

  revalidatePath("/admin/slack");
  return { requeued: ids.length };
}

export async function cancelSlackOutreachAction(): Promise<
  { ok: true } | { error: string }
> {
  const actor = await requireRole("ADMIN");

  const run = await prisma.slackOutreachRun.findFirst({
    where: { status: "RUNNING" },
    orderBy: { createdAt: "desc" },
  });
  if (!run) return { error: "There is no run to stop." };

  await prisma.slackOutreachRun.updateMany({
    where: { status: "RUNNING" },
    data: { cancelRequestedAt: new Date(), status: "CANCELLED" },
  });

  await auditLog({
    entityType: "SlackOutreachRun",
    entityId: run.id,
    action: "SLACK_OUTREACH_CANCELLED",
    actor: actor.id,
    actorType: "ADMIN",
    description: "Stopped a Slack outreach run",
  });

  revalidatePath("/admin/slack");
  return { ok: true };
}
