"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/guards";
import { auditLog } from "@/lib/audit";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";
import {
  buildSlackBlocks,
  blocksFallbackText,
  validateBuilderBlocks,
} from "@/lib/slack-blocks";
import {
  CHANNEL_POST_MAX_LENGTH,
  createChannelPost,
} from "@/lib/services/slack-channel.service";

const CHANNEL_ID_RE = /^[CG][A-Z0-9]{8,}$/;

export async function sendChannelPostAction(input: {
  channelId: string;
  message: string;
  blocks?: unknown;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { ok: false, error: "Slack outreach is off." };

  const channelId = input.channelId.trim().toUpperCase();
  if (!CHANNEL_ID_RE.test(channelId)) {
    return {
      ok: false,
      error: "That does not look like a Slack channel id (e.g. C01ABC234DE).",
    };
  }

  let blocks = undefined as ReturnType<typeof buildSlackBlocks> | undefined;
  let message = input.message.trim();
  if (input.blocks !== undefined) {
    const parsed = validateBuilderBlocks(input.blocks);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    blocks = buildSlackBlocks(parsed.value);
    if (!message) message = blocksFallbackText(parsed.value);
  }

  if (!message) return { ok: false, error: "The message is empty." };
  if (message.length > CHANNEL_POST_MAX_LENGTH) {
    return {
      ok: false,
      error: `The message is too long; Slack allows at most ${CHANNEL_POST_MAX_LENGTH} characters.`,
    };
  }

  const created = await createChannelPost({
    channelId,
    message,
    blocks,
    createdById: actor.id,
  });
  if (!created.ok) return created;

  await auditLog({
    entityType: "SlackChannelPost",
    entityId: created.id,
    action: "SLACK_CHANNEL_POST_QUEUED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { channelId, blocks: blocks?.length ?? 0 },
    description: `Queued a Slack post to channel ${channelId}`,
  });

  revalidatePath("/admin/slack");
  return { ok: true, id: created.id };
}
