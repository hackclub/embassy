"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/guards";
import { auditLog } from "@/lib/audit";
import {
  drainChannelInviteBatch,
  inviteChannelId,
  isChannelInviteEnabled,
  queueChannelInvites,
  type DrainChannelInviteResult,
  type QueueChannelInvitesResult,
} from "@/lib/services/slack-channel-invite.service";

export type QueueChannelInvitesActionResult = QueueChannelInvitesResult;

export type RunChannelInviteBatchResult = DrainChannelInviteResult;

export async function queueChannelInvitesAction(): Promise<QueueChannelInvitesActionResult> {
  const actor = await requireRole("ADMIN");
  if (!isChannelInviteEnabled()) {
    return {
      error:
        "Channel invites are off. Set SLACK_CHANNEL_INVITE_CHANNEL_ID and the Slack app token.",
    };
  }

  const result = await queueChannelInvites();
  if (result.error) return result;

  await auditLog({
    entityType: "SlackChannelInvite",
    entityId: inviteChannelId(),
    action: "SLACK_CHANNEL_INVITES_QUEUED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: {
      queued: result.queued,
      alreadyMembers: result.alreadyMembers,
      considered: result.considered,
    },
    description: `Queued ${result.queued ?? 0} Slack channel invites`,
  });

  revalidatePath("/admin/slack");
  return result;
}

export async function runChannelInviteBatchAction(): Promise<RunChannelInviteBatchResult> {
  const actor = await requireRole("ADMIN");
  const result = await drainChannelInviteBatch(25);
  if (result.error) return result;

  await auditLog({
    entityType: "SlackChannelInvite",
    entityId: inviteChannelId(),
    action: "SLACK_CHANNEL_INVITES_BATCH",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: {
      sent: result.sent,
      failed: result.failed,
      skipped: result.skipped,
      remaining: result.remaining,
    },
    description: `Slack channel invite batch: ${result.sent ?? 0} added, ${result.skipped ?? 0} skipped`,
  });

  revalidatePath("/admin/slack");
  return result;
}
