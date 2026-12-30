import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import {
  buildConsentDm,
  isSlackOutreachEnabled,
  outreachAllowlist,
  outreachAllowed,
} from "@/lib/slack-outreach";
import { audienceFunnel, audienceView, type AudienceFunnel, type AudienceView } from "@/lib/services/slack-campaign.service";
import { recentDirectDms } from "@/lib/services/slack-direct.service";
import { recentChannelPosts } from "@/lib/services/slack-channel.service";
import {
  channelInviteStats,
  inviteChannelIds,
  isChannelInviteEnabled,
  listInviteIgnores,
} from "@/lib/services/slack-channel-invite.service";
import {
  ALL_SEGMENT,
  SEGMENTS,
  noProjectAudience,
  type CampaignAudience,
  SEGMENT_LABELS,
  SEGMENT_DESCRIPTIONS,
  type Segment,
} from "@/lib/slack-campaigns";
import SlackHubClient from "./SlackHubClient";

export const dynamic = "force-dynamic";

export default async function AdminSlackPage() {
  await requireAdminPage();

  const enabled = isSlackOutreachEnabled();
  const allowlist = outreachAllowlist();
  const allowlistCount = allowlist.length;
  const allowlistState =
    allowlistCount > 0
      ? "restricted"
      : process.env.NODE_ENV === "production"
        ? "open"
        : "noneAllowed";

  let eligible = 0;
  let retryable = 0;
  let consentGroups: Array<{
    slackDmConsent: "ALLOWED" | "DENIED";
    _count: { _all: number };
  }> = [];
  let statusGroups: Array<{ status: string; _count: { _all: number } }> = [];
  let latestRun: { status: string; createdAt: Date } | null = null;
  let campaignsActive = 0;
  let directDms: Awaited<ReturnType<typeof recentDirectDms>> = [];
  let channelPosts: Awaited<ReturnType<typeof recentChannelPosts>> = [];
  let funnel: AudienceFunnel | null = null;
  let inviteStats: Awaited<ReturnType<typeof channelInviteStats>> = {
    queued: 0,
    sending: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    skippedReasons: [],
    ignored: 0,
    signedUpWithSlack: 0,
  };

  const emptyAudience: AudienceView = {
    counts: {
      ALL: 0,
      NEVER_STARTED: 0,
      PROJECT_NO_JOURNAL: 0,
      SHIPPED: 0,
      REJECTED: 0,
      LAPSED: 0,
      NO_PROJECT: 0,
    },
    samples: {},
  };
  const audience = enabled ? await audienceView() : emptyAudience;

  if (enabled) {
    [
      eligible,
      retryable,
      consentGroups,
      statusGroups,
      latestRun,
      campaignsActive,
      directDms,
      channelPosts,
      funnel,
      inviteStats,
    ] = await Promise.all([
      prisma.user.count({
        where: {
          slackId: { notIn: [""] },
          slackDmConsent: "ALLOWED",
          slackUnreachableAt: null,
        },
      }),
      prisma.slackOutreach
        .findMany({
          where: {
            OR: [
              { status: { in: ["FAILED", "SKIPPED"] } },
              { status: "QUEUED", attempts: { gte: 3 } },
            ],
          },
          select: { user: { select: { slackId: true, slackDmConsent: true } } },
        })
        .then(
          (rows) =>
            rows.filter(
              (row) =>
                row.user.slackId &&
                row.user.slackDmConsent === "ALLOWED" &&
                outreachAllowed(row.user.slackId),
            ).length,
        ),
      prisma.user.groupBy({
        by: ["slackDmConsent"],
        _count: { _all: true },
      }),
      prisma.slackOutreach.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.slackOutreachRun.findFirst({
        orderBy: { createdAt: "desc" },
        select: { status: true, createdAt: true },
      }),
      prisma.slackCampaign.count({ where: { status: "ACTIVE" } }),
      recentDirectDms(8),
      recentChannelPosts(8),
      audienceFunnel(),
      channelInviteStats(),
    ]);
  }

  const inviteIgnores = await listInviteIgnores();

  const consentCount = (value: "ALLOWED" | "DENIED") =>
    consentGroups.find((group) => group.slackDmConsent === value)?._count._all ?? 0;

  const statusCount = (value: string) =>
    statusGroups.find((group) => group.status === value)?._count._all ?? 0;

  const segmentViews: Array<{ segment: CampaignAudience; count: number }> = [
    { segment: ALL_SEGMENT, count: audience.counts.ALL ?? 0 },
    ...([...SEGMENTS, noProjectAudience] as const).map((segment) => ({
      segment,
      count: audience.counts[segment],
    })),
  ];
  const segments = segmentViews.map((view) => ({
    ...view,
    label: SEGMENT_LABELS[view.segment] ?? view.segment,
    description: SEGMENT_DESCRIPTIONS[view.segment] ?? "",
    sample: audience.samples[view.segment] ?? null,
  }));

  return (
    <SlackHubClient
      enabled={enabled}
      allowlistState={allowlistState}
      allowlistCount={allowlistCount}
      counts={{
        eligible,
        retryable,
        allowed: consentCount("ALLOWED"),
        denied: consentCount("DENIED"),
        queued: statusCount("QUEUED"),
        sent: statusCount("SENT"),
        failed: statusCount("FAILED"),
        unreachable: statusCount("UNREACHABLE"),
        skipped: statusCount("SKIPPED"),
      }}
      segments={segments}
      campaignsActive={campaignsActive}
      funnel={funnel}
      channelInvites={{
        enabled: isChannelInviteEnabled(),
        channelId: inviteChannelIds().join(", "),
        stats: inviteStats,
        ignores: inviteIgnores,
      }}
      defaultChannelId={process.env.SLACK_UPDATES_CHANNEL_ID?.trim() ?? ""}
      directDms={directDms.map((dm) => ({
        id: dm.id,
        slackId: dm.slackId,
        message: dm.message,
        status: dm.status,
        attempts: dm.attempts,
        errorCode: dm.errorCode,
        createdAtLabel: dm.createdAt.toLocaleString("en-GB"),
      }))}
      channelPosts={channelPosts.map((post) => ({
        id: post.id,
        channelId: post.channelId,
        message: post.message,
        status: post.status,
        attempts: post.attempts,
        errorCode: post.errorCode,
        createdAtLabel: post.createdAt.toLocaleString("en-GB"),
      }))}
      previewText={buildConsentDm("preview").text}
      latestRun={
        latestRun
          ? {
              status: latestRun.status,
              createdAtLabel: latestRun.createdAt.toLocaleString("en-GB"),
            }
          : null
      }
    />
  );
}