"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/guards";
import { auditLog } from "@/lib/audit";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";
import {
  DIRECT_DM_MAX_LENGTH,
  sendDirectDm,
} from "@/lib/services/slack-direct.service";

const SLACK_ID_RE = /^[UW][A-Z0-9]{4,}$/;

export async function sendDirectDmAction(input: {
  slackId: string;
  message: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { ok: false, error: "Slack outreach is off." };

  const slackId = input.slackId.trim().toUpperCase();
  if (!SLACK_ID_RE.test(slackId)) {
    return {
      ok: false,
      error: "That does not look like a Slack user id (e.g. U01ABC234DE).",
    };
  }

  const message = input.message.trim();
  if (!message) return { ok: false, error: "The message is empty." };
  if (message.length > DIRECT_DM_MAX_LENGTH) {
    return {
      ok: false,
      error: `The message is too long; Slack allows at most ${DIRECT_DM_MAX_LENGTH} characters.`,
    };
  }

  const sent = await sendDirectDm({ slackId, message, createdById: actor.id });
  if (!sent.ok) return sent;

  await auditLog({
    entityType: "SlackDirectDm",
    entityId: sent.id,
    action: "SLACK_DIRECT_DM_QUEUED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { slackId },
    description: `Queued a direct DM to Slack user ${slackId}`,
  });

  revalidatePath("/admin/slack");
  return { ok: true, id: sent.id };
}