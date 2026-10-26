import { requireAdminPage } from "@/lib/guards";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";
import { SEGMENTS } from "@/lib/slack-campaigns";
import { audienceView } from "@/lib/services/slack-campaign.service";
import PageHeader from "@/components/console/page-header";
import CampaignForm, { type SegmentOption } from "./CampaignForm";

export const dynamic = "force-dynamic";

export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<{ segment?: string }>;
}) {
  await requireAdminPage();
  const params = await searchParams;

  const enabled = isSlackOutreachEnabled();
  let options: SegmentOption[] = [];
  let initialSegments: string[] = [];
  if (enabled) {
    const view = await audienceView();
    options = Object.entries(view.counts).map(([segment, count]) => ({
      segment,
      count,
      sample: view.samples[segment as keyof typeof view.samples] ?? null,
    }));
    const requested = params.segment ?? "";
    if (SEGMENTS.includes(requested as (typeof SEGMENTS)[number])) {
      initialSegments = [requested];
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="New campaign"
        description="One message, one audience. The server delivers it and a stop button can halt a live run. Opted-out users are never messaged."
        backHref="/admin/slack/campaigns"
        backLabel="Campaigns"
      />
      <CampaignForm
        enabled={enabled}
        options={options}
        initialSegments={initialSegments}
      />
    </div>
  );
}