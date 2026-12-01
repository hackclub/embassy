import Link from "next/link";
import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";
import { segmentLabels, type CampaignAudience } from "@/lib/slack-campaigns";
import { Button } from "@/components/ui/button";
import { AlertTriangleIcon, MegaphoneIcon, SendIcon, ZapIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import MetricTile from "@/components/console/MetricTile";
import OutreachOffState from "../OutreachOffState";
import CampaignListClient from "./CampaignListClient";

export const dynamic = "force-dynamic";

export type CampaignRow = {
  id: string;
  name: string;
  audience: string;
  status: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  deliverTotal: number;
  deliverQueued: number;
  deliverSent: number;
  deliverFailed: number;
  deliverUnreachable: number;
  deliverSkipped: number;
};

export default async function CampaignsPage() {
  await requireAdminPage();
  const enabled = isSlackOutreachEnabled();

  let rows: CampaignRow[] = [];
  if (enabled) {
    const campaigns = await prisma.slackCampaign.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        segments: true,
        status: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
      },
    });
    const groups = await prisma.slackCampaignDelivery.groupBy({
      by: ["campaignId", "status"],
      where: { campaignId: { in: campaigns.map((campaign) => campaign.id) } },
      _count: { _all: true },
    });
    const byCampaign = new Map<string, Record<string, number>>();
    for (const group of groups) {
      const bucket = byCampaign.get(group.campaignId) ?? {};
      bucket[group.status] = group._count._all;
      byCampaign.set(group.campaignId, bucket);
    }
    rows = campaigns.map((campaign) => {
      const bucket = byCampaign.get(campaign.id) ?? {};
      return {
        id: campaign.id,
        name: campaign.name,
        audience: segmentLabels(campaign.segments as CampaignAudience[]).join(" + "),
        status: campaign.status,
        createdAt: campaign.createdAt.toISOString(),
        startedAt: campaign.startedAt?.toISOString() ?? null,
        finishedAt: campaign.finishedAt?.toISOString() ?? null,
        deliverTotal:
          (bucket.QUEUED ?? 0) +
          (bucket.SENDING ?? 0) +
          (bucket.SENT ?? 0) +
          (bucket.FAILED ?? 0) +
          (bucket.UNREACHABLE ?? 0) +
          (bucket.SKIPPED ?? 0),
        deliverQueued: (bucket.QUEUED ?? 0) + (bucket.SENDING ?? 0),
        deliverSent: bucket.SENT ?? 0,
        deliverFailed: bucket.FAILED ?? 0,
        deliverUnreachable: bucket.UNREACHABLE ?? 0,
        deliverSkipped: bucket.SKIPPED ?? 0,
      };
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="DM campaigns"
        description="One personalized message, one or more audiences. Sending is a server job — a 15-minute cron drains every queued campaign, and each campaign keeps a stop button."
        actions={
          enabled ? (
            <Button render={<Link href="/admin/slack/campaigns/new" />}>
              New campaign
            </Button>
          ) : undefined
        }
      />
      {!enabled ? (
        <OutreachOffState what="build campaigns" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MetricTile label="Campaigns" value={rows.length} icon={MegaphoneIcon} />
            <MetricTile
              label="Active"
              value={rows.filter((row) => row.status === "ACTIVE").length}
              icon={ZapIcon}
              tone="success"
            />
            <MetricTile
              label="DMs sent"
              value={rows.reduce((total, row) => total + row.deliverSent, 0)}
              icon={SendIcon}
            />
            <MetricTile
              label="Failed or unreachable"
              value={rows.reduce((total, row) => total + row.deliverFailed + row.deliverUnreachable, 0)}
              icon={AlertTriangleIcon}
              tone={rows.some((row) => row.deliverFailed + row.deliverUnreachable > 0) ? "warning" : "default"}
            />
          </div>
          <CampaignListClient initialRows={rows} />
        </>
      )}
    </div>
  );
}