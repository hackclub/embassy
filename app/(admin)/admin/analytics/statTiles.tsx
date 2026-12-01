import { Card, CardContent } from "@/components/ui/card";
import { formatCount, formatHours, percentLabel } from "@/lib/analytics";
import type { AnalyticsSnapshot } from "@/lib/services/analytics.service";

type Tile = {
	label: string;
	value: string;
	hint: string;
	tone: string;
};

export default function StatTiles({ snapshot }: { snapshot: AnalyticsSnapshot }) {
	const { participants, work, orders } = snapshot;

	const tiles: Tile[] = [
		{
			label: "participants",
			value: formatCount(participants.total),
			hint:
				participants.change === null
					? `${formatCount(participants.newInWindow)} joined in the last ${snapshot.windowDays} days`
					: `${formatCount(participants.newInWindow)} joined recently · ${participants.change}`,
			tone: "text-foreground"
		},
		{
			label: "hackatime linked",
			value: formatCount(participants.hackatimeLinked),
			hint: `${percentLabel(participants.hackatimeLinked, participants.total)} of participants log time`,
			tone: "text-sky-500"
		},
		{
			label: "hours logged",
			value: formatHours(work.loggedSeconds),
			hint: `${formatHours(work.loggedSecondsRecent)} in the last ${participants.activeWindowDays} days`,
			tone: "text-emerald-500"
		},
		{
			label: "submissions",
			value: formatCount(work.submissions),
			hint: work.submissionChange
				? `${formatCount(work.newSubmissions)} this month · ${work.submissionChange}`
				: `${formatCount(work.newSubmissions)} this month`,
			tone: "text-foreground"
		},
		{
			label: "passport orders",
			value: formatCount(orders.total),
			hint: `${formatCount(orders.delivered)} delivered · ${formatCount(orders.newInWindow)} this month`,
			tone: "text-violet-500"
		},
		{
			label: "makers this week",
			value: formatCount(participants.activeRecently),
			hint: `${percentLabel(participants.activeRecently, participants.total)} of participants logged time`,
			tone: "text-amber-500"
		}
	];

	return (
		<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
			{tiles.map((tile) => (
				<Card key={tile.label} className="min-w-0 py-4">
					<CardContent className="flex h-full min-w-0 flex-col gap-2">
						<p className="truncate text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
							{tile.label}
						</p>
						<p
							className={`truncate text-2xl leading-none font-semibold tabular-nums ${tile.tone}`}
						>
							{tile.value}
						</p>
						<p className="mt-auto text-xs leading-snug text-muted-foreground">
							{tile.hint}
						</p>
					</CardContent>
				</Card>
			))}
		</div>
	);
}
