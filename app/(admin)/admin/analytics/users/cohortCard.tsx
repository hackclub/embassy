import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";
import { formatCount, percentLabel } from "@/lib/analytics";
import { formatMonthLabel, type CohortRow } from "@/lib/userCohorts";

export default function CohortCard({
	cohorts,
	activityWindowDays
}: {
	cohorts: CohortRow[];
	activityWindowDays: number;
}) {
	const totals = cohorts.reduce(
		(sum, row) => ({
			joined: sum.joined + row.joined,
			loggedRecently: sum.loggedRecently + row.loggedRecently,
			submitted: sum.submitted + row.submitted
		}),
		{ joined: 0, loggedRecently: 0, submitted: 0 }
	);

	return (
		<Card className="h-full">
			<CardHeader>
				<CardTitle>Signup cohorts</CardTitle>
				<CardDescription>
					Each row is everyone who joined that month. Logged time means a Hackatime day in
					the last {activityWindowDays} days. Submitted is ever.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="flex items-center justify-between gap-3 border-b border-border pb-2 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
					<span>Month</span>
					<span className="flex gap-4">
						<span className="w-16 text-right">Joined</span>
						<span className="w-28 text-right">Logged time</span>
						<span className="w-28 text-right">Submitted</span>
					</span>
				</div>
				{cohorts.map((row) => (
					<div
						key={row.month}
						className="flex items-center justify-between gap-3 text-sm"
					>
						<span className="min-w-0 truncate">{formatMonthLabel(row.month)}</span>
						<span className="flex shrink-0 gap-4 tabular-nums">
							<span className="w-16 text-right font-medium">
								{formatCount(row.joined)}
							</span>
							<span className="w-28 text-right">
								{formatCount(row.loggedRecently)}
								<span className="ml-1 text-xs text-muted-foreground">
									{percentLabel(row.loggedRecently, row.joined)}
								</span>
							</span>
							<span className="w-28 text-right">
								{formatCount(row.submitted)}
								<span className="ml-1 text-xs text-muted-foreground">
									{percentLabel(row.submitted, row.joined)}
								</span>
							</span>
						</span>
					</div>
				))}
				<div className="flex items-center justify-between gap-3 border-t border-border pt-2 text-sm font-medium">
					<span>All shown</span>
					<span className="flex shrink-0 gap-4 tabular-nums">
						<span className="w-16 text-right">{formatCount(totals.joined)}</span>
						<span className="w-28 text-right">
							{percentLabel(totals.loggedRecently, totals.joined)}
						</span>
						<span className="w-28 text-right">
							{percentLabel(totals.submitted, totals.joined)}
						</span>
					</span>
				</div>
			</CardContent>
		</Card>
	);
}
