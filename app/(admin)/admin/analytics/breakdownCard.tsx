import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";
import { formatCount, percentLabel } from "@/lib/analytics";
import type { BreakdownEntry } from "@/lib/analytics";

export default function BreakdownCard({
	title,
	description,
	entries,
	tone = "bg-sky-500",
	emptyMessage = "Nothing recorded yet."
}: {
	title: string;
	description: string;
	entries: BreakdownEntry[];
	tone?: string;
	emptyMessage?: string;
}) {
	const total = entries.reduce((sum, entry) => sum + entry.count, 0);
	const max = Math.max(1, ...entries.map((entry) => entry.count));

	return (
		<Card className="h-full">
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				<CardDescription>{description}</CardDescription>
			</CardHeader>
			<CardContent className="space-y-2.5">
				{entries.length === 0 ? (
					<p className="py-6 text-center text-sm text-muted-foreground">{emptyMessage}</p>
				) : (
					entries.map((entry) => (
						<div key={entry.key} className="space-y-1">
							<div className="flex items-baseline justify-between gap-3 text-sm">
								<span className="min-w-0 truncate">{entry.label}</span>
								<span className="shrink-0 tabular-nums text-muted-foreground">
									{percentLabel(entry.count, total)}
								</span>
								<span className="w-14 shrink-0 text-right font-medium tabular-nums">
									{formatCount(entry.count)}
								</span>
							</div>
							<div className="h-1.5 overflow-hidden rounded-full bg-muted">
								<div
									className={`h-full rounded-full ${tone}`}
									style={{
										width: `${Math.max((entry.count / max) * 100, entry.count > 0 ? 1 : 0)}%`
									}}
								/>
							</div>
						</div>
					))
				)}
			</CardContent>
		</Card>
	);
}
