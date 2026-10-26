import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";
import { segmentLabels, type CampaignAudience } from "@/lib/slack-campaigns";
import PageHeader from "@/components/console/page-header";
import CampaignDetailClient from "./CampaignDetailClient";

function describeSegments(campaign: { segment: string; segments: string[] }): string {
  return segmentLabels(campaign.segments as CampaignAudience[]).join(" + ");
}

export const dynamic = "force-dynamic";

export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdminPage();
  const { id } = await params;
  const enabled = isSlackOutreachEnabled();

  const campaign = await prisma.slackCampaign.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      message: true,
      segment: true,
      segments: true,
      status: true,
      cancelRequestedAt: true,
      createdAt: true,
      startedAt: true,
      finishedAt: true,
      createdBy: { select: { displayName: true, name: true } },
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
      user: { select: { displayName: true, name: true } },
    },
  });

  const createdByName =
    campaign.createdBy.displayName?.trim() ||
    campaign.createdBy.name?.split(/\s+/)[0] ||
    "an admin";

  return (
    <div className="space-y-6">
      <PageHeader
        title={campaign.name}
        description={describeSegments(campaign)}
        backHref="/admin/slack/campaigns"
        backLabel="Campaigns"
      />
      <CampaignDetailClient
        enabled={enabled}
        campaign={{
          id: campaign.id,
          name: campaign.name,
          message: campaign.message,
          segment: campaign.segment,
          segments: campaign.segments,
          status: campaign.status,
          cancelRequestedAt: campaign.cancelRequestedAt?.toISOString() ?? null,
          createdAt: campaign.createdAt.toISOString(),
          startedAt: campaign.startedAt?.toISOString() ?? null,
          finishedAt: campaign.finishedAt?.toISOString() ?? null,
          createdByName,
        }}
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
          name:
            delivery.user.displayName?.trim() ||
            delivery.user.name?.split(/\s+/)[0] ||
            "—",
        }))}
      />
    </div>
  );
}