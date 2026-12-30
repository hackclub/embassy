// campaign queues, audience queries and the delivery drain share one claim/retry
// state machine, so they stay together instead of duplicating it.
import { prisma } from "@/lib/prisma";
import { slackNamesFor } from "@/lib/viewerNames";
import { createLogger } from "@/lib/logger";
import type { SlackBlock, SlackMessage } from "@/lib/slack";
import { hasUnsubscribeLink, linkButtonAction, storedSlackBlocks } from "@/lib/slack-blocks";
import { textToSlackBlocks } from "@/lib/slack-text";
import { openDm, postDm, SlackApiError } from "@/lib/slack-api";
import { superadminEmailList } from "@/lib/superadmins";
import {
  outreachAllowlist,
  outreachAllowed,
  outreachDenyAction,
} from "@/lib/slack-outreach";
import {
  audienceBySegment,
  audienceRowsForSegments,
  daysBetween,
  renderCampaignBlocks,
  renderCampaignMessage,
  type AudienceGroup,
  type AudienceRow,
  type CampaignAudience,
} from "@/lib/slack-campaigns";

const campaignLog = createLogger({ component: "slack-campaign" });

const maxAttempts = 3;
const sendSpacingMs = 1100;

type ClaimedDelivery = {
  id: string;
  campaignId: string;
  userId: string;
  attempts: number;
};

type AudienceQueryRow = {
  id: string;
  slackId: string | null;
  createdAt: Date;
  projectCount: number;
  shipped: boolean;
  rejected: boolean;
  lastActivityAt: Date;
  canBeStarter: boolean;
};

const AUDIENCE_SQL = `
  SELECT
    u.id,
    u."slackId",
    u."createdAt",
    (SELECT count(*)::int FROM "Project" p WHERE p."userId" = u.id) AS "projectCount",
    EXISTS(SELECT 1 FROM "Submission" s WHERE s."userId" = u.id AND s.status = 'ACCEPTED') AS shipped,
    EXISTS(SELECT 1 FROM "Submission" s WHERE s."userId" = u.id AND s.status = 'REJECTED') AS rejected,
    COALESCE(GREATEST(
      (SELECT max(p."createdAt") FROM "Project" p WHERE p."userId" = u.id),
      (SELECT max(s."createdAt") FROM "Submission" s WHERE s."userId" = u.id)
    ), u."createdAt") AS "lastActivityAt",
    (
      u."bannedAt" IS NULL
      AND u.role = 'PARTICIPANT'
      AND lower(COALESCE(u.email, '')) <> ALL($1::text[])
      AND NOT EXISTS (SELECT 1 FROM "Project" p WHERE p."userId" = u.id)
      AND NOT EXISTS (SELECT 1 FROM "ProjectMember" m WHERE m."userId" = u.id)
      AND NOT EXISTS (SELECT 1 FROM "Submission" s WHERE s."userId" = u.id)
    ) AS "canBeStarter"
  FROM "User" u
  WHERE u."slackId" IS NOT NULL
    AND u."slackId" <> ''
    AND u."slackDmConsent" = 'ALLOWED'
    AND u."slackUnreachableAt" IS NULL
`;

export async function loadAudienceRows(): Promise<AudienceRow[]> {
  // superadmins listed in the environment are still participants in the database
  const rows = await prisma.$queryRawUnsafe<AudienceQueryRow[]>(AUDIENCE_SQL, [
    ...superadminEmailList(),
  ]);
  return rows.map((row) => ({
    id: row.id,
    slackId: row.slackId,
    createdAt: row.createdAt,
    projectCount: row.projectCount,
    shipped: row.shipped,
    rejected: row.rejected,
    lastActivityAt: row.lastActivityAt,
    canBeStarter: row.canBeStarter,
  }));
}

export type AudienceFunnel = {
  signedUp: number;
  slackLinked: number;
  noSlack: number;
  optedOut: number;
  unreachable: number;
  notAllowlisted: number;
  canMessage: number;
  notQueued: number;
};

type FunnelCounts = {
  signedUp: number;
  slackLinked: number;
  optedOut: number;
  unreachable: number;
  notQueued: number;
};

export async function audienceFunnel(): Promise<AudienceFunnel> {
  const [counts] = await prisma.$queryRawUnsafe<FunnelCounts[]>(`
    SELECT
      count(*)::int AS "signedUp",
      count(*) FILTER (
        WHERE u."slackId" IS NOT NULL AND u."slackId" <> ''
      )::int AS "slackLinked",
      count(*) FILTER (
        WHERE u."slackId" IS NOT NULL AND u."slackId" <> ''
          AND u."slackDmConsent" = 'DENIED'
      )::int AS "optedOut",
      count(*) FILTER (
        WHERE u."slackId" IS NOT NULL AND u."slackId" <> ''
          AND u."slackDmConsent" = 'ALLOWED'
          AND u."slackUnreachableAt" IS NOT NULL
      )::int AS "unreachable",
      count(*) FILTER (
        WHERE u."slackId" IS NOT NULL AND u."slackId" <> ''
          AND u."slackDmConsent" = 'ALLOWED'
          AND u."slackUnreachableAt" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "SlackOutreach" o WHERE o."userId" = u.id)
      )::int AS "notQueued"
    FROM "User" u
  `);

  const rows = counts ?? {
    signedUp: 0,
    slackLinked: 0,
    optedOut: 0,
    unreachable: 0,
    notQueued: 0,
  };
  const eligible = await prisma.user.findMany({
    where: {
      slackId: { notIn: [""] },
      slackDmConsent: "ALLOWED",
      slackUnreachableAt: null,
    },
    select: { slackId: true },
  });
  const canMessage = eligible.filter(
    (user) => user.slackId && outreachAllowed(user.slackId),
  ).length;

  return {
    signedUp: rows.signedUp,
    slackLinked: rows.slackLinked,
    noSlack: rows.signedUp - rows.slackLinked,
    optedOut: rows.optedOut,
    unreachable: rows.unreachable,
    notAllowlisted: eligible.length - canMessage,
    canMessage,
    notQueued: rows.notQueued,
  };
}

function deliverableRows(rows: AudienceRow[]): AudienceRow[] {
  const allowlist = outreachAllowlist();
  if (allowlist.length === 0) {
    return process.env.NODE_ENV === "production" ? rows : [];
  }
  return rows.filter((row) => row.slackId && allowlist.includes(row.slackId));
}

export type SegmentSample = {
  id: string;
  name: string;
  projectTitle: string | null;
  daysSinceSignup: number;
};

export type AudienceView = {
  counts: Record<CampaignAudience, number>;
  samples: Partial<Record<CampaignAudience, SegmentSample>>;
};

const audienceCache = new Map<string, { at: number; view: AudienceView }>();
const AUDIENCE_CACHE_TTL_MS = 30_000;

export async function audienceView(options?: { fresh?: boolean }): Promise<AudienceView> {
  const cached = audienceCache.get("default");
  if (!options?.fresh && cached && Date.now() - cached.at < AUDIENCE_CACHE_TTL_MS) {
    return cached.view;
  }

  const rows = await loadAudienceRows();
  const deliverable = deliverableRows(rows);
  const grouped = audienceBySegment(deliverable);

  const sampleIds = Object.values(grouped)
    .map((group) => group[0]?.id)
    .filter((id): id is string => Boolean(id));

  const [users, recentProjects] = await Promise.all([
    sampleIds.length > 0
      ? prisma.user.findMany({
          where: { id: { in: sampleIds } },
          select: { id: true, slackId: true, createdAt: true },
        })
      : [],
    sampleIds.length > 0
      ? prisma.project.findMany({
          where: { userId: { in: sampleIds } },
          orderBy: { createdAt: "desc" },
          select: { userId: true, title: true },
        })
      : [],
  ]);

  const slackNames = await slackNamesFor(users.map((u) => u.slackId));
  const projectTitleByUser = new Map<string, string>();
  for (const project of recentProjects) {
    if (!projectTitleByUser.has(project.userId)) {
      projectTitleByUser.set(project.userId, project.title);
    }
  }

  const counts = {} as Record<CampaignAudience, number>;
  const samples = {} as Partial<Record<CampaignAudience, SegmentSample>>;
  for (const segment of Object.keys(grouped) as AudienceGroup[]) {
    const group = grouped[segment];
    counts[segment] = group.length;
    const first = group[0];
    if (!first) continue;
    const user = users.find((u) => u.id === first.id);
    const name =
      (user?.slackId && slackNames.get(user.slackId)) || "this user";
    samples[segment] = {
      id: first.id,
      name,
      projectTitle: projectTitleByUser.get(first.id) ?? null,
      daysSinceSignup: daysBetween(first.createdAt, new Date()),
    };
  }
  counts.ALL = deliverable.length;
  const everyone = deliverable[0];
  if (everyone) {
    const user = users.find((u) => u.id === everyone.id);
    samples.ALL = {
      id: everyone.id,
      name: (user?.slackId && slackNames.get(user.slackId)) || "this user",
      projectTitle: projectTitleByUser.get(everyone.id) ?? null,
      daysSinceSignup: daysBetween(everyone.createdAt, new Date()),
    };
  }

  const view = { counts, samples };
  audienceCache.set("default", { at: Date.now(), view });
  return view;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type SendOutcome =
  | { ok: true; channelId: string; messageTs: string }
  | { ok: false; failureClass: "permanent" | "config" | "unknown" | "transient"; code: string };

// slack reports link presses too, and the value says which delivery was pressed
function tagLinkButtons(block: SlackBlock, deliveryId: string): SlackBlock {
  if (block.type !== "actions" || !Array.isArray(block.elements)) return block;
  return {
    ...block,
    elements: block.elements.map((element: Record<string, unknown>) =>
      String(element.action_id ?? "").startsWith(linkButtonAction)
        ? { ...element, value: deliveryId }
        : element,
    ),
  };
}

export async function recordCampaignPress(deliveryId: string, slackId: string): Promise<void> {
  await prisma.slackCampaignDelivery.updateMany({
    where: { id: deliveryId, pressedAt: null, user: { slackId } },
    data: { pressedAt: new Date() },
  });
}

export async function sendCampaignDm(input: {
  slackId: string;
  deliveryId: string;
  message: string;
  blocks?: SlackBlock[];
}): Promise<SendOutcome> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!token) return { ok: false, failureClass: "config", code: "slack_disabled" };
  try {
    const channelId = await openDm(token, input.slackId);
    const derived = textToSlackBlocks(input.message);
    const body: SlackBlock[] =
      input.blocks && input.blocks.length > 0
        ? input.blocks
        : derived.length > 0
          ? derived
          : [{ type: "section", text: { type: "mrkdwn", text: input.message } }];
    const tracked = body.map((block) => tagLinkButtons(block, input.deliveryId));
    const message: SlackMessage = {
      text: input.message,
      blocks: hasUnsubscribeLink(body)
        ? tracked
        : [
            ...tracked,
            {
              type: "actions",
              elements: [
                {
                  type: "button",
                  action_id: outreachDenyAction,
                  style: "danger",
                  text: { type: "plain_text", text: "Stop update DMs" },
                  value: input.deliveryId,
                },
              ],
            },
          ],
    };
    const messageTs = await postDm(token, channelId, message, input.deliveryId);
    return { ok: true, channelId, messageTs };
  } catch (error) {
    if (error instanceof SlackApiError) {
      return { ok: false, failureClass: error.failureClass, code: error.code };
    }
    return { ok: false, failureClass: "transient", code: "network_error" };
  }
}

type RecipientContext = {
  slackId: string | null;
  slackDmConsent: "ALLOWED" | "DENIED";
  slackUnreachableAt: Date | null;
  name: string;
  projectTitle: string | null;
  projectCount: number;
  daysSinceSignup: number;
};

async function loadRecipientContext(userId: string): Promise<RecipientContext | null> {
  const [user, stats] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        slackId: true,
        slackDmConsent: true,
        slackUnreachableAt: true,
        displayName: true,
        createdAt: true,
      },
    }),
    prisma.$queryRawUnsafe<
      Array<{ projectTitle: string | null; projectCount: number }>
    >(
      `
      SELECT
        (SELECT p.title FROM "Project" p WHERE p."userId" = $1 ORDER BY p."createdAt" DESC LIMIT 1) AS "projectTitle",
        (SELECT count(*)::int FROM "Project" p WHERE p."userId" = $1) AS "projectCount"
      `,
      userId,
    ),
  ]);
  if (!user) return null;
  const row = stats[0] ?? { projectTitle: null, projectCount: 0 };
  return {
    slackId: user.slackId,
    slackDmConsent: user.slackDmConsent,
    slackUnreachableAt: user.slackUnreachableAt,
    name:
      user.displayName?.trim() || "friend",
    projectTitle: row.projectTitle,
    projectCount: row.projectCount,
    daysSinceSignup: daysBetween(user.createdAt, new Date()),
  };
}

export async function queueCampaign(campaignId: string): Promise<{
  error?: string;
  queued?: number;
}> {
  const campaign = await prisma.slackCampaign.findUnique({
    where: { id: campaignId },
  });
  if (!campaign) return { error: "Campaign not found." };
  if (campaign.status === "COMPLETED")
    return { error: "This campaign already went out to everyone." };
  if (campaign.status === "CANCELLED")
    return { error: "This campaign is cancelled. Duplicate it to send again." };
  if (campaign.message.trim().length === 0)
    return { error: "The campaign message is empty." };

  const rows = await loadAudienceRows();
  const deliverable = deliverableRows(rows);
  const grouped = audienceBySegment(deliverable);
  const selection =
    campaign.segments && campaign.segments.length > 0
      ? (campaign.segments as CampaignAudience[])
      : [campaign.segment as CampaignAudience];
  const segmentIds = audienceRowsForSegments(selection, grouped).map(
    (row) => row.id,
  );

  const created = await prisma.slackCampaignDelivery.createMany({
    data: segmentIds.map((userId) => ({ campaignId, userId })),
    skipDuplicates: true,
  });

  await prisma.slackCampaign.update({
    where: { id: campaignId },
    data: {
      status: "ACTIVE",
      startedAt: campaign.startedAt ?? new Date(),
      cancelRequestedAt: null,
    },
  });

  return { queued: created.count };
}

export async function cancelCampaign(campaignId: string): Promise<{ ok: true } | { error: string }> {
  const campaign = await prisma.slackCampaign.findUnique({
    where: { id: campaignId },
    select: { id: true, status: true },
  });
  if (!campaign) return { error: "Campaign not found." };
  if (campaign.status !== "ACTIVE")
    return { error: "Only an active campaign can be stopped." };
  await prisma.slackCampaign.update({
    where: { id: campaignId },
    data: { status: "CANCELLED", cancelRequestedAt: new Date() },
  });
  return { ok: true };
}

export async function resumeCampaign(campaignId: string): Promise<{ ok: true } | { error: string }> {
  const campaign = await prisma.slackCampaign.findUnique({
    where: { id: campaignId },
    select: { id: true, status: true },
  });
  if (!campaign) return { error: "Campaign not found." };
  if (campaign.status !== "CANCELLED")
    return { error: "Only a cancelled campaign can be resumed." };
  await prisma.slackCampaign.update({
    where: { id: campaignId },
    data: { status: "ACTIVE", cancelRequestedAt: null },
  });
  return { ok: true };
}

export type DrainCampaignResult = {
  error?: string;
  sent?: number;
  claimed?: number;
  failed?: number;
  unreachable?: number;
  skipped?: number;
};

export async function drainCampaignDeliveriesBatch(maxRows = 30): Promise<DrainCampaignResult> {
  await prisma.$executeRawUnsafe(`
    UPDATE "SlackCampaignDelivery" d
    SET status = 'QUEUED'::"SlackOutreachStatus",
        attempts = attempts - 1,
        "lastAttemptAt" = NULL,
        "errorCode" = NULL
    WHERE d.status = 'SENDING'::"SlackOutreachStatus"
      AND d."lastAttemptAt" < now() - interval '10 minutes'
  `);

  let claimed: ClaimedDelivery[] = [];
  try {
    claimed = await prisma.$queryRawUnsafe<ClaimedDelivery[]>(
      `
      UPDATE "SlackCampaignDelivery" d
      SET status = 'SENDING'::"SlackOutreachStatus",
          "lastAttemptAt" = now(),
          attempts = attempts + 1
      WHERE d.id IN (
        SELECT d.id FROM "SlackCampaignDelivery" d
        JOIN "SlackCampaign" c ON c.id = d."campaignId"
        WHERE c.status = 'ACTIVE'
          AND d.status IN ('QUEUED'::"SlackOutreachStatus", 'FAILED'::"SlackOutreachStatus")
          AND d.attempts < $1
        ORDER BY d."createdAt"
        LIMIT $2
        FOR UPDATE SKIP LOCKED
      )
      RETURNING d.id, d."campaignId", d."userId", d.attempts
      `,
      maxAttempts,
      maxRows,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown error";
    return { error: `Could not claim campaign rows: ${detail.slice(0, 300)}` };
  }

  let sent = 0;
  let failed = 0;
  let unreachable = 0;
  let skipped = 0;
  const handled = new Set<string>();

  for (const row of claimed) {
    const user = await loadRecipientContext(row.userId);
    if (!user) {
      await prisma.slackCampaignDelivery.update({
        where: { id: row.id },
        data: { status: "SKIPPED", skipReason: "missing_user" },
      });
      handled.add(row.id);
      skipped += 1;
      continue;
    }

    const skipReason = !user.slackId
      ? "missing_slack_id"
      : user.slackDmConsent !== "ALLOWED"
        ? "consent_withdrawn"
        : user.slackUnreachableAt
          ? "unreachable"
          : !outreachAllowed(user.slackId)
            ? "not_allowlisted"
            : null;

    if (skipReason) {
      await prisma.slackCampaignDelivery.update({
        where: { id: row.id },
        data: { status: "SKIPPED", skipReason },
      });
      handled.add(row.id);
      skipped += 1;
      continue;
    }

    const campaign = await prisma.slackCampaign.findUnique({
      where: { id: row.campaignId },
      select: { message: true, blocks: true, cancelRequestedAt: true },
    });
    if (!campaign || campaign.cancelRequestedAt) break;

    const context = {
      name: user.name,
      projectTitle: user.projectTitle,
      projectCount: user.projectCount,
      daysSinceSignup: user.daysSinceSignup,
    };
    const message = renderCampaignMessage(campaign.message, context);
    const blocks = storedSlackBlocks(renderCampaignBlocks(campaign.blocks, context));

    const outcome = await sendCampaignDm({
      slackId: user.slackId!,
      deliveryId: row.id,
      message,
      blocks,
    });
    handled.add(row.id);
    if (!outcome.ok && outcome.failureClass === "unknown") {
      campaignLog.error({ rowId: row.id, code: outcome.code }, "unknown slack error code");
    }

    if (outcome.ok) {
      await prisma.slackCampaignDelivery.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          channelId: outcome.channelId,
          messageTs: outcome.messageTs,
          sentAt: new Date(),
          errorCode: null,
          skipReason: null,
        },
      });
      sent += 1;
    } else if (outcome.failureClass === "permanent") {
      await prisma.slackCampaignDelivery.update({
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
      await prisma.slackCampaignDelivery.update({
        where: { id: row.id },
        data: {
          status: "QUEUED",
          errorCode: outcome.code,
          attempts: { decrement: 1 },
        },
      });
      return {
        error: `Slack rejected the request with "${outcome.code}".`,
        sent,
        failed,
        unreachable,
        skipped,
      };
    } else if (row.attempts < maxAttempts) {
      await prisma.slackCampaignDelivery.update({
        where: { id: row.id },
        data: { status: "QUEUED", errorCode: outcome.code },
      });
    } else {
      await prisma.slackCampaignDelivery.update({
        where: { id: row.id },
        data: { status: "FAILED", errorCode: outcome.code },
      });
      failed += 1;
    }

    await sleep(sendSpacingMs);
  }

  const unhandled = claimed.filter((row) => !handled.has(row.id)).map((row) => row.id);
  if (unhandled.length > 0) {
    await prisma.slackCampaignDelivery.updateMany({
      where: { id: { in: unhandled } },
      data: {
        status: "QUEUED",
        attempts: { decrement: 1 },
        lastAttemptAt: null,
        errorCode: null,
      },
    });
  }

  await completeFinishedCampaigns();

  if (claimed.length === 0) campaignLog.debug("drained a batch with nothing to claim");
  return { sent, claimed: claimed.length, failed, unreachable, skipped };
}

// one invocation can only afford a batch, so keep claiming until the queue is
// empty or the time budget runs out; the caller decides how long it may take.
export async function drainCampaignDeliveriesBurst(
  options: {
    batchSize?: number;
    deadlineMs?: number;
    drain?: (maxRows: number) => Promise<DrainCampaignResult>;
  } = {},
): Promise<DrainCampaignResult> {
  const batchSize = options.batchSize ?? 30;
  const drain = options.drain ?? drainCampaignDeliveriesBatch;
  const deadline = Date.now() + (options.deadlineMs ?? 60_000);
  const total: DrainCampaignResult = {
    sent: 0,
    claimed: 0,
    failed: 0,
    unreachable: 0,
    skipped: 0,
  };

  for (;;) {
    const batch = await drain(batchSize);
    if (batch.error) return { ...total, error: batch.error };

    total.sent = (total.sent ?? 0) + (batch.sent ?? 0);
    total.claimed = (total.claimed ?? 0) + (batch.claimed ?? 0);
    total.failed = (total.failed ?? 0) + (batch.failed ?? 0);
    total.unreachable = (total.unreachable ?? 0) + (batch.unreachable ?? 0);
    total.skipped = (total.skipped ?? 0) + (batch.skipped ?? 0);

    if ((batch.claimed ?? 0) === 0) break;
    if (Date.now() >= deadline) break;
  }

  return total;
}

async function completeFinishedCampaigns(): Promise<void> {
  const campaigns = await prisma.slackCampaign.findMany({
    where: { status: "ACTIVE" },
    select: { id: true },
  });
  if (campaigns.length === 0) return;

  const groups = await prisma.slackCampaignDelivery.groupBy({
    by: ["campaignId", "status"],
    where: { campaignId: { in: campaigns.map((campaign) => campaign.id) } },
    _count: { _all: true },
  });

  const pending = new Set<string>();
  for (const group of groups) {
    if (["QUEUED", "FAILED", "SENDING"].includes(group.status)) {
      pending.add(group.campaignId);
    }
  }
  const finished = campaigns
    .filter((campaign) => !pending.has(campaign.id))
    .map((campaign) => campaign.id);
  if (finished.length > 0) {
    await prisma.slackCampaign.updateMany({
      where: { id: { in: finished }, status: "ACTIVE" },
      data: { status: "COMPLETED", finishedAt: new Date() },
    });
  }
}