import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "lucide-react";
import { cn } from "cn";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";
import { formatCount } from "@/lib/analytics";
import { compareLastTwoWeeks } from "@/lib/analyticsCompare";
import type { TrendSeries } from "@/lib/services/analytics.service";
import { seriesSwatch } from "./seriesColors";

const directionIcon = {
	up: ArrowUpRightIcon,
	down: ArrowDownRightIcon,
	flat: MinusIcon
};

export default function WeekCompareCard({ series }: { series: TrendSeries[] }) {
	const rows = series.map((entry, slot) => ({
		key: entry.key,
		label: entry.label,
		slot,
		...compareLastTwoWeeks(entry.points)
	}));

	return (
		<Card>
			<CardHeader>
				<CardTitle>This week against last week</CardTitle>
				<CardDescription>The last 7 days next to the 7 before them.</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4">
				<div className="flex gap-4 text-xs text-muted-foreground">
					<span className="flex items-center gap-1.5">
						<span className="size-2.5 rounded-sm bg-foreground/70" />
						Last 7 days
					</span>
					<span className="flex items-center gap-1.5">
						<span className="size-2.5 rounded-sm bg-foreground/20" />
						7 days before
					</span>
				</div>
				<ul role="list" className="space-y-3.5">
					{rows.map((row) => {
						const top = Math.max(1, row.current, row.previous);
						const Icon = directionIcon[row.direction];
						return (
							<li key={row.key} className="grid grid-cols-[7.5rem_minmax(0,1fr)_5.5rem] items-center gap-3">
								<span className="truncate text-sm">{row.label}</span>
								<div className="space-y-1">
									<div className="flex items-center gap-2">
										<div
											className={cn("h-2.5 rounded-r-sm", seriesSwatch[row.slot])}
											style={{ width: `${(row.current / top) * 100}%` }}
										/>
										<span className="text-xs font-medium tabular-nums">
											{formatCount(row.current)}
										</span>
									</div>
									<div className="flex items-center gap-2">
										<div
											className={cn("h-2.5 rounded-r-sm opacity-35", seriesSwatch[row.slot])}
											style={{ width: `${(row.previous / top) * 100}%` }}
										/>
										<span className="text-xs text-muted-foreground tabular-nums">
											{formatCount(row.previous)}
										</span>
									</div>
								</div>
								<span className="flex items-center justify-end gap-1 text-xs font-medium tabular-nums">
									<Icon className="size-3.5 text-muted-foreground" />
									{row.change}
								</span>
							</li>
						);
					})}
				</ul>
			</CardContent>
		</Card>
	);
}
