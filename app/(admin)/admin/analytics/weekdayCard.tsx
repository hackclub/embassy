import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";
import { formatCount } from "@/lib/analytics";
import { weekdayLabels, weekdayTotals } from "@/lib/analyticsCompare";
import type { TrendSeries } from "@/lib/services/analytics.service";

export default function WeekdayCard({
	series,
	windowDays
}: {
	series: TrendSeries[];
	windowDays: number;
}) {
	const rows = series.map((entry) => {
		const totals = weekdayTotals(entry.points);
		return { key: entry.key, label: entry.label, totals, peak: Math.max(...totals) };
	});

	return (
		<Card>
			<CardHeader>
				<CardTitle>Busiest days of the week</CardTitle>
				<CardDescription>
					Totals per weekday over the last {windowDays} days. Darker is busier for that row.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<table className="w-full table-fixed border-separate border-spacing-1 text-xs">
					<thead>
						<tr>
							<th className="w-32" />
							{weekdayLabels.map((day) => (
								<th key={day} scope="col" className="pb-1 font-normal text-muted-foreground">
									{day}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.key}>
								<th scope="row" className="truncate pr-2 text-left text-sm font-normal">
									{row.label}
								</th>
								{row.totals.map((total, index) => {
									const intensity = row.peak > 0 ? total / row.peak : 0;
									return (
										<td
											key={weekdayLabels[index]}
											title={`${row.label} on ${weekdayLabels[index]}: ${formatCount(total)}`}
											className="h-9 rounded-md text-center font-medium tabular-nums"
											style={{
												backgroundColor:
													total > 0
														? `color-mix(in oklab, var(--primary) ${Math.round(12 + intensity * 78)}%, transparent)`
														: "var(--muted)",
												color:
													intensity > 0.55
														? "var(--primary-foreground)"
														: total > 0
															? "var(--foreground)"
															: "var(--muted-foreground)"
											}}
										>
											{formatCount(total)}
										</td>
									);
								})}
							</tr>
						))}
					</tbody>
				</table>
			</CardContent>
		</Card>
	);
}
