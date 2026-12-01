import { BoxesIcon, InboxIcon, PackageIcon, RulerIcon } from "lucide-react";
import MetricTile from "@/components/console/MetricTile";

export default function BatchesSummary({
  batches,
  orderCount,
}: {
  batches: { orderCount: number }[];
  orderCount: number;
}) {
  const batched = batches.reduce((sum, batch) => sum + batch.orderCount, 0);
  const empty = batches.filter((batch) => batch.orderCount === 0).length;
  const largest = batches.reduce((max, batch) => Math.max(max, batch.orderCount), 0);
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
      <MetricTile label="Batches" value={batches.length} icon={BoxesIcon} />
      <MetricTile label="Orders in batches" value={batched} icon={PackageIcon} />
      <MetricTile
        label="Empty batches"
        value={empty}
        hint={empty > 0 ? "nothing assigned yet" : "all have orders"}
        icon={InboxIcon}
        tone={empty > 0 ? "warning" : "default"}
      />
      <MetricTile
        label="Largest batch"
        value={largest}
        hint={`${orderCount} recent orders to pick from`}
        icon={RulerIcon}
      />
    </div>
  );
}
