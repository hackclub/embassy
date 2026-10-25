import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import {
  buildConsentDm,
  isSlackOutreachEnabled,
  outreachAllowlist,
  outreachAllowed,
} from "@/lib/slack-outreach";
import { audienceView, type AudienceView } from "@/lib/services/slack-campaign.service";
import { SEGMENTS, SEGMENT_LABELS, SEGMENT_DESCRIPTIONS } from "@/lib/slack-campaigns";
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

  const emptyAudience: AudienceView = {
    counts: {
      NEVER_STARTED: 0,
      PROJECT_NO_JOURNAL: 0,
      JOURNALING_NO_SHIP: 0,
      SHIPPED: 0,
      REJECTED: 0,
      LAPSED: 0,
    },
    samples: {},
  };
  const audience = enabled ? await audienceView() : emptyAudience;

  if (enabled) {
    [eligible, retryable, consentGroups, statusGroups, latestRun, campaignsActive] =
      await Promise.all([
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
      ]);
  }

  const consentCount = (value: "ALLOWED" | "DENIED") =>
    consentGroups.find((group) => group.slackDmConsent === value)?._count._all ?? 0;

  const statusCount = (value: string) =>
    statusGroups.find((group) => group.status === value)?._count._all ?? 0;

  const segments = SEGMENTS.map((segment) => ({
    segment,
    label: SEGMENT_LABELS[segment] ?? segment,
    description: SEGMENT_DESCRIPTIONS[segment] ?? "",
    count: audience.counts[segment],
    sample: audience.samples[segment] ?? null,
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