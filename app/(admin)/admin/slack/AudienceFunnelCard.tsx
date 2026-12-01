import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { AudienceFunnel } from "@/lib/services/slack-campaign.service";

export default function AudienceFunnelCard({
  funnel,
}: {
  funnel: AudienceFunnel | null;
}) {
  if (!funnel) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium">Signed up → reachable</CardTitle>
        <CardDescription>
          Campaign audiences exclude anyone who cannot receive a DM. This is the
          whole gap.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <FunnelRow label="Signed up" value={funnel.signedUp} />
        <FunnelRow label="No Slack link" value={funnel.noSlack} />
        <FunnelRow label="Opted out" value={funnel.optedOut} />
        <FunnelRow label="Unreachable" value={funnel.unreachable} />
        <FunnelRow label="Not allowlisted" value={funnel.notAllowlisted} />
        <FunnelRow label="No welcome DM yet" value={funnel.notQueued} />
        <FunnelRow label="Can receive DMs" value={funnel.canMessage} />
      </CardContent>
    </Card>
  );
}

function FunnelRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value.toLocaleString()}</span>
    </div>
  );
}
