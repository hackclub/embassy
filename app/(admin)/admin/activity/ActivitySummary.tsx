import { ActivityIcon, CalendarDaysIcon, ClockIcon, UsersIcon } from "lucide-react";
import MetricTile from "@/components/console/MetricTile";
import BreakdownCard from "@/components/console/BreakdownCard";

const dayMs = 24 * 60 * 60 * 1000;

export function summarizeActivity(
  events: { createdAt: string; action: string; actorId: string }[],
  nowIso: string,
) {
  const now = new Date(nowIso).getTime();
  const actions = new Map<string, number>();
  const actors = new Set<string>();
  let today = 0;
  let thisWeek = 0;
  for (const event of events) {
    const age = now - new Date(event.createdAt).getTime();
    if (age <= dayMs) today += 1;
    if (age <= 7 * dayMs) thisWeek += 1;
    actors.add(event.actorId);
    actions.set(event.action, (actions.get(event.action) ?? 0) + 1);
  }
  const items = [...actions.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([action, count]) => ({
      key: action,
      label: action.replace(/_/g, " ").toLowerCase(),
      count,
    }));
  return { today, thisWeek, actors: actors.size, total: events.length, items };
}

export type ActivitySummaryData = ReturnType<typeof summarizeActivity>;

export function ActivityTiles({ summary }: { summary: ActivitySummaryData }) {
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
      <MetricTile label="Last 24 hours" value={summary.today} icon={ClockIcon} />
      <MetricTile label="Last 7 days" value={summary.thisWeek} icon={CalendarDaysIcon} />
      <MetricTile
        label="Distinct actors"
        value={summary.actors}
        hint="in the loaded events"
        icon={UsersIcon}
      />
      <MetricTile
        label="Events loaded"
        value={summary.total}
        hint="most recent 500"
        icon={ActivityIcon}
      />
    </div>
  );
}

export function ActivityBreakdown({ summary }: { summary: ActivitySummaryData }) {
  return (
    <BreakdownCard
      title="Events by action"
      description="Most common actions in the loaded events."
      items={summary.items}
      emptyLabel="No actions recorded yet."
    />
  );
}
