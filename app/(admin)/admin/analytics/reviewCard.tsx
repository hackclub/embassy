import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";
import { formatCount } from "@/lib/analytics";
import type { AnalyticsSnapshot } from "@/lib/services/analytics.service";

function formatReviewHours(hours: number | null): string {
	if (hours === null) return "—";
	if (hours < 1) return `${Math.round(hours * 60)}m`;
	if (hours < 48) return `${hours.toFixed(1)}h`;
	return `${(hours / 24).toFixed(1)} days`;
}

export default function ReviewCard({ snapshot }: { snapshot: AnalyticsSnapshot }) {
	const { work, shop, waitlist, participants } = snapshot;
	const rows = [
		{
			label: "Median time to review",
			value: formatReviewHours(work.medianReviewHours),
			hint: "from submission to a decision"
		},
		{
			label: "Reviewed this month",
			value: formatCount(work.reviewedInWindow),
			hint: `${snapshot.acceptedShare} accepted`
		},
		{
			label: "Waiting for review",
			value: formatCount(work.pendingReviews),
			hint: "submissions in the queue now"
		},
		{
			label: "Journal entries",
			value: formatCount(work.journals),
			hint: `${formatCount(work.newJournals)} written this month`
		},
		{
			label: "Credits earned",
			value: formatCount(shop.creditsEarned),
			hint: `${formatCount(shop.creditsSpent)} spent in the shop`
		},
		{
			label: "Verified emails",
			value: formatCount(participants.emailVerified),
			hint: `${formatCount(waitlist.total)} on the waitlist, ${formatCount(waitlist.newInWindow)} joined this month`
		}
	];

	return (
		<Card className="h-full">
			<CardHeader>
				<CardTitle>Program health</CardTitle>
				<CardDescription>Reviews, credits and signup health at a glance.</CardDescription>
			</CardHeader>
			<CardContent className="divide-y divide-border">
				{rows.map((row) => (
					<div
						key={row.label}
						className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
					>
						<div className="min-w-0">
							<p className="truncate text-sm">{row.label}</p>
							<p className="truncate text-xs text-muted-foreground">{row.hint}</p>
						</div>
						<p className="shrink-0 text-lg font-medium tabular-nums">{row.value}</p>
					</div>
				))}
			</CardContent>
		</Card>
	);
}
