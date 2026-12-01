"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/guards";
import { auditLog } from "@/lib/audit";
import {
  isSlackOutreachEnabled,
  loadChannelMemberIds,
  outreachAllowed,
  sendOutreachDm,
} from "@/lib/slack-outreach";
import { drainConsentDmBatch } from "@/lib/services/slack-outreach.service";

const maxAttempts = 3;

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
  const result = await drainConsentDmBatch({
    resume: options?.resume,
    startedByUserId: actor.id,
  });
  if (result.error) return result;

  await auditLog({
    entityType: "SlackOutreachRun",
    entityId: "batch",
    action: "SLACK_OUTREACH_BATCH",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: {
      sent: result.sent,
      failed: result.failed,
      unreachable: result.unreachable,
      skipped: result.skipped,
      remaining: result.remaining,
    },
    description: `Slack outreach batch: ${result.sent ?? 0} sent, ${result.failed ?? 0} failed, ${result.unreachable ?? 0} unreachable`,
  });

  revalidatePath("/admin/slack");
  return result;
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
