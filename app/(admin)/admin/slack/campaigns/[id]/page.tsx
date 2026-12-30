import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import { prisma } from "@/lib/prisma";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";
import { segmentLabels, type CampaignAudience } from "@/lib/slack-campaigns";
import { audienceView } from "@/lib/services/slack-campaign.service";
import { campaignResults } from "@/lib/services/campaignResults.service";
import { readBuilderBlocks } from "@/lib/slack-blocks";
import PageHeader from "@/components/console/page-header";
import CampaignDetailClient from "./CampaignDetailClient";
import CampaignResultsCard from "./CampaignResultsCard";

function describeSegments(campaign: { segment: string; segments: string[] }): string {
  return segmentLabels(campaign.segments as CampaignAudience[]).join(" + ");
}

export const dynamic = "force-dynamic";

export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireAdminPage();
  const canViewNames = hasPIIAccess(actor.role);
  const { id } = await params;
  const enabled = isSlackOutreachEnabled();
  let segmentOptions: Array<{ segment: string; count: number }> = [];
  if (enabled) {
    const view = await audienceView();
    segmentOptions = Object.entries(view.counts).map(([segment, count]) => ({
      segment,
      count,
    }));
  }

  const campaign = await prisma.slackCampaign.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      message: true,
      blocks: true,
      segment: true,
      segments: true,
      status: true,
      cancelRequestedAt: true,
      givesFirstStamps: true,
      createdAt: true,
      startedAt: true,
      finishedAt: true,
      createdBy: { select: nameSelectFor(canViewNames) },
    },
  });
  if (!campaign) notFound();

  const groups = await prisma.slackCampaignDelivery.groupBy({
    by: ["status"],
    where: { campaignId: id },
    _count: { _all: true },
  });
  const bucket: Record<string, number> = {};
  for (const group of groups) bucket[group.status] = group._count._all;

  const results = await campaignResults(id);

  const recent = await prisma.slackCampaignDelivery.findMany({
    where: { campaignId: id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      status: true,
      errorCode: true,
      skipReason: true,
      createdAt: true,
      sentAt: true,
      user: { select: nameSelectFor(canViewNames) },
    },
  });

  const slackNames = await slackNamesFor([
    campaign.createdBy.slackId,
    ...recent.map((delivery) => delivery.user.slackId),
  ]);
  const createdByName = viewerName(
    campaign.createdBy,
    slackNames,
    canViewNames,
    "an admin",
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={campaign.name}
        description={describeSegments(campaign)}
        backHref="/admin/slack/campaigns"
        backLabel="Campaigns"
      />
      {results.sent > 0 && (
        <CampaignResultsCard results={results} givesStamps={campaign.givesFirstStamps} />
      )}
      <CampaignDetailClient
        enabled={enabled}
        campaign={{
          id: campaign.id,
          name: campaign.name,
          message: campaign.message,
          blocks: readBuilderBlocks(campaign.blocks),
          segment: campaign.segment,
          segments: campaign.segments,
          status: campaign.status,
          cancelRequestedAt: campaign.cancelRequestedAt?.toISOString() ?? null,
          createdAt: campaign.createdAt.toISOString(),
          startedAt: campaign.startedAt?.toISOString() ?? null,
          finishedAt: campaign.finishedAt?.toISOString() ?? null,
          createdByName,
        }}
        segmentOptions={segmentOptions}
        deliveryCounts={{
          queued: (bucket.QUEUED ?? 0) + (bucket.SENDING ?? 0),
          sent: bucket.SENT ?? 0,
          failed: bucket.FAILED ?? 0,
          unreachable: bucket.UNREACHABLE ?? 0,
          skipped: bucket.SKIPPED ?? 0,
        }}
        recent={recent.map((delivery) => ({
          id: delivery.id,
          status: delivery.status,
          errorCode: delivery.errorCode,
          skipReason: delivery.skipReason,
          createdAt: delivery.createdAt.toISOString(),
          sentAt: delivery.sentAt?.toISOString() ?? null,
          name: viewerName(delivery.user, slackNames, canViewNames, "—"),
        }))}
      />
    </div>
  );
}