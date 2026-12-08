import { TargetIcon } from "lucide-react";
import MetricTile from "@/components/console/MetricTile";
import type { AriHitRate } from "./ariHitRate";

function percentLabel(summary: AriHitRate): string {
  return summary.hitRate == null ? "No data" : `${Math.round(summary.hitRate * 100)}%`;
}

function detailLabel(summary: AriHitRate): string {
  return `${summary.misses} ${summary.misses === 1 ? "miss" : "misses"} of ${summary.compared} · ${
    Math.round(summary.extraHours * 10) / 10
  }h extra reported by Ari`;
}

export default function AriHitRateTiles({
  recent,
  allTime
}: {
  recent: AriHitRate;
  allTime: AriHitRate;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <MetricTile
        label="Ari hit rate (30 days)"
        value={percentLabel(recent)}
        hint={detailLabel(recent)}
        icon={TargetIcon}
      />
      <MetricTile
        label="Ari hit rate (all time)"
        value={percentLabel(allTime)}
        hint={detailLabel(allTime)}
        icon={TargetIcon}
      />
    </div>
  );
}
