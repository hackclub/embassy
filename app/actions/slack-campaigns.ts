"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/guards";
import { auditLog } from "@/lib/audit";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";
import {
  buildSlackBlocks,
  blocksFallbackText,
  validateBuilderBlocks,
} from "@/lib/slack-blocks";
import type { SlackBlock } from "@/lib/slack";
import { Prisma } from "@/generated/prisma/client";
import {
  ALL_SEGMENT,
  CAMPAIGN_MESSAGE_MAX_LENGTH,
  campaignMessageProblems,
  expandSegments,
  SEGMENTS,
  type CampaignAudience,
  type Segment,
  type SegmentSelection,
} from "@/lib/slack-campaigns";
import {
  cancelCampaign,
  drainCampaignDeliveriesBatch,
  drainCampaignDeliveriesBurst,
  queueCampaign,
  resumeCampaign,
} from "@/lib/services/slack-campaign.service";

const campaignDraftSchema = z.object({
  name: z.string().trim().min(1, "Give the campaign a name.").max(120),
  message: z
    .string()
    .trim()
    .min(1, "The message is empty.")
    .max(
      CAMPAIGN_MESSAGE_MAX_LENGTH,
      `The message is too long; Slack allows at most ${CAMPAIGN_MESSAGE_MAX_LENGTH} characters.`,
    ),
  segments: z
    .array(z.string())
    .min(1, "Pick at least one audience segment.")
    .refine(
      (values): values is SegmentSelection =>
        values.every(
          (value) =>
            value === ALL_SEGMENT ||
            (SEGMENTS as readonly string[]).includes(value),
        ),
      "One of the audience segments is not valid.",
    ),
});

function legacySegment(selection: SegmentSelection): CampaignAudience {
  const expanded = expandSegments(selection);
  return expanded.length === 1 ? (expanded[0] as Segment) : ALL_SEGMENT;
}

export type CampaignDraftResult = {
  error?: string;
  id?: string;
};

async function messageProblems(message: string): Promise<string | null> {
  const problems = campaignMessageProblems(message);
  return problems.length > 0 ? problems.join(" ") : null;
}

function validatedDraft(input: {
  name: string;
  message: string;
  segments: string[];
}):
  | { ok: true; value: { name: string; message: string; segments: SegmentSelection } }
  | { ok: false; error: string } {
  const parsed = campaignDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((issue) => issue.message).join(" "),
    };
  }
  return { ok: true, value: parsed.data };
}

function validatedBlocks(
  input: unknown,
): { ok: true; blocks?: SlackBlock[]; fallback?: string } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true };
  const parsed = validateBuilderBlocks(input);
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    blocks: buildSlackBlocks(parsed.value),
    fallback: blocksFallbackText(parsed.value),
  };
}

export async function createCampaignAction(input: {
  name: string;
  message: string;
  segments: string[];
  blocks?: unknown;
}): Promise<CampaignDraftResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const blockDraft = validatedBlocks(input.blocks);
  if (!blockDraft.ok) return { error: blockDraft.error };
  const message = input.message.trim() || blockDraft.fallback || "";
  const draft = validatedDraft({
    name: input.name,
    message,
    segments: input.segments,
  });
  if (!draft.ok) return { error: draft.error };
  const problem = await messageProblems(draft.value.message);
  if (problem) return { error: problem };

  const campaign = await prisma.slackCampaign.create({
    data: {
      name: draft.value.name,
      message: draft.value.message,
      blocks: blockDraft.blocks
        ? (blockDraft.blocks as Prisma.InputJsonValue)
        : undefined,
      segments: draft.value.segments,
      segment: legacySegment(draft.value.segments),
      createdById: actor.id,
    },
    select: { id: true },
  });

  await auditLog({
    entityType: "SlackCampaign",
    entityId: campaign.id,
    action: "SLACK_CAMPAIGN_CREATED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { segments: draft.value.segments },
    description: `Created Slack campaign "${draft.value.name}"`,
  });

  revalidatePath("/admin/slack/campaigns");
  return { id: campaign.id };
}

export async function updateCampaignAction(
  id: string,
  input: { name: string; message: string; segments: string[]; blocks?: unknown },
): Promise<CampaignDraftResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const existing = await prisma.slackCampaign.findUnique({
    where: { id },
    select: { id: true, status: true },
  });
  if (!existing) return { error: "Campaign not found." };
  if (existing.status !== "DRAFT")
    return { error: "Only a draft campaign can be edited." };

  const blockDraft = validatedBlocks(input.blocks);
  if (!blockDraft.ok) return { error: blockDraft.error };
  const message = input.message.trim() || blockDraft.fallback || "";
  const draft = validatedDraft({
    name: input.name,
    message,
    segments: input.segments,
  });
  if (!draft.ok) return { error: draft.error };
  const problem = await messageProblems(draft.value.message);
  if (problem) return { error: problem };

  await prisma.slackCampaign.update({
    where: { id },
    data: {
      name: draft.value.name,
      message: draft.value.message,
      blocks: blockDraft.blocks
        ? (blockDraft.blocks as Prisma.InputJsonValue)
        : Prisma.DbNull,
      segments: draft.value.segments,
      segment: legacySegment(draft.value.segments),
    },
  });

  await auditLog({
    entityType: "SlackCampaign",
    entityId: id,
    action: "SLACK_CAMPAIGN_UPDATED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { segments: draft.value.segments },
    description: `Edited Slack campaign "${draft.value.name}"`,
  });

  revalidatePath(`/admin/slack/campaigns/${id}`);
  return { id };
}

export type SendCampaignResult = {
  error?: string;
  queued?: number;
  drained?: number;
};

export async function sendCampaignAction(id: string): Promise<SendCampaignResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const queued = await queueCampaign(id);
  if (queued.error) return { error: queued.error };

  // kick off the first drain so sends start now; the cron keeps going after this.
  const drained = await drainCampaignDeliveriesBatch(30);
  if (drained.error) {
    await auditLog({
      entityType: "SlackCampaign",
      entityId: id,
      action: "SLACK_CAMPAIGN_SEND",
      actor: actor.id,
      actorType: "ADMIN",
      afterValue: { queued: queued.queued, drainedError: drained.error },
      description: `Sent Slack campaign ${id}: first drain failed with ${drained.error}`,
    });
    revalidatePath(`/admin/slack/campaigns/${id}`);
    return { error: drained.error, queued: queued.queued };
  }

  await auditLog({
    entityType: "SlackCampaign",
    entityId: id,
    action: "SLACK_CAMPAIGN_SEND",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: {
      queued: queued.queued,
      drained: drained.sent ?? 0,
      skipped: drained.skipped ?? 0,
    },
    description: `Sent Slack campaign ${id}: ${queued.queued} queued, ${drained.sent ?? 0} delivered on the first drain`,
  });

  revalidatePath(`/admin/slack/campaigns/${id}`);
  return { queued: queued.queued, drained: drained.sent };
}

export async function cancelCampaignAction(id: string): Promise<{ ok: true } | { error: string }> {
  const actor = await requireRole("ADMIN");
  const result = await cancelCampaign(id);
  if ("error" in result) return result;

  await auditLog({
    entityType: "SlackCampaign",
    entityId: id,
    action: "SLACK_CAMPAIGN_CANCELLED",
    actor: actor.id,
    actorType: "ADMIN",
    description: "Stopped a Slack campaign",
  });

  revalidatePath(`/admin/slack/campaigns/${id}`);
  return { ok: true };
}

export async function resumeCampaignAction(id: string): Promise<{ ok: true } | { error: string }> {
  const actor = await requireRole("ADMIN");
  const result = await resumeCampaign(id);
  if ("error" in result) return result;

  await auditLog({
    entityType: "SlackCampaign",
    entityId: id,
    action: "SLACK_CAMPAIGN_RESUMED",
    actor: actor.id,
    actorType: "ADMIN",
    description: "Resumed a Slack campaign",
  });

  revalidatePath(`/admin/slack/campaigns/${id}`);
  return { ok: true };
}

export async function deleteCampaignAction(id: string): Promise<{ ok: true } | { error: string }> {
  const actor = await requireRole("ADMIN");
  const existing = await prisma.slackCampaign.findUnique({
    where: { id },
    select: { id: true, status: true, name: true },
  });
  if (!existing) return { error: "Campaign not found." };
  if (existing.status !== "DRAFT")
    return { error: "Only a draft campaign can be deleted." };

  await prisma.slackCampaign.delete({ where: { id } });

  await auditLog({
    entityType: "SlackCampaign",
    entityId: id,
    action: "SLACK_CAMPAIGN_DELETED",
    actor: actor.id,
    actorType: "ADMIN",
    description: `Deleted Slack campaign "${existing.name}"`,
  });

  revalidatePath("/admin/slack/campaigns");
  return { ok: true };
}

export type RunCampaignBatchResult = SendCampaignResult & { error?: string };

export async function runCampaignBatchAction(): Promise<RunCampaignBatchResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const drained = await drainCampaignDeliveriesBurst({ deadlineMs: 60_000 });
  if (drained.error) return { error: drained.error };

  await auditLog({
    entityType: "SlackCampaign",
    entityId: "batch",
    action: "SLACK_CAMPAIGN_BATCH",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: {
      sent: drained.sent ?? 0,
      skipped: drained.skipped ?? 0,
      failed: drained.failed ?? 0,
    },
    description: `Ran a Slack campaign drain batch: ${drained.sent ?? 0} sent`,
  });

  revalidatePath("/admin/slack/campaigns");
  return { drained: drained.sent };
}