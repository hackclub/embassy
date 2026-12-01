"use client";

import { useMemo, useState } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCount, formatDayLabel } from "@/lib/analytics";
import type { TrendSeries } from "@/lib/services/analytics.service";

export default function TrendCard({
	series,
	windowDays
}: {
	series: TrendSeries[];
	windowDays: number;
}) {
	const [selected, setSelected] = useState(series[0]?.key ?? "");

	const active = useMemo(
		() => series.find((entry) => entry.key === selected) ?? series[0],
		[series, selected]
	);

	if (!active) return null;

	const points = active.points;
	const peak = Math.max(1, ...points.map((point) => point.count));
	const scaleTop = peak <= 4 ? 4 : Math.ceil(peak / 2) * 2;
	const total = points.reduce((sum, point) => sum + point.count, 0);
	let busiest = points[0] ?? { day: "", count: 0 };
	for (const point of points) {
		if (point.count > busiest.count) busiest = point;
	}

	return (
		<Card>
			<CardHeader className="gap-3">
				<div>
					<CardTitle>{active.label} per day</CardTitle>
					<CardDescription>
						{formatCount(total)} in the last {windowDays} days
						{total > 0
							? `, busiest day ${formatDayLabel(busiest.day)} with ${formatCount(busiest.count)}.`
							: "."}
					</CardDescription>
				</div>
				<Tabs
					value={selected}
					onValueChange={(value) => setSelected(value ?? "")}
				>
					<TabsList>
						{series.map((entry) => (
							<TabsTrigger key={entry.key} value={entry.key}>
								{entry.label}
							</TabsTrigger>
						))}
					</TabsList>
				</Tabs>
			</CardHeader>
			<CardContent>
				{total === 0 ? (
					<div className="flex h-48 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-center">
						<p className="text-sm font-medium">No {active.label.toLowerCase()} yet</p>
						<p className="text-xs text-muted-foreground">
							Nothing was recorded in the last {windowDays} days.
						</p>
					</div>
				) : (
					<div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
						<div className="flex h-48 flex-col justify-between text-right text-[11px] text-muted-foreground tabular-nums">
							<span className="-translate-y-1/2">{formatCount(scaleTop)}</span>
							<span>{formatCount(Math.round(scaleTop / 2))}</span>
							<span className="translate-y-1/2">0</span>
						</div>
						<div className="relative h-48">
							<div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between">
								<div className="border-t border-dashed border-border" />
								<div className="border-t border-dashed border-border" />
								<div className="border-t border-border" />
							</div>
							<div
								role="img"
								aria-label={`${active.label} per day over the last ${windowDays} days, ${formatCount(total)} in total, busiest day ${formatCount(busiest.count)}`}
								className="relative flex h-full items-end gap-[3px]"
							>
								{points.map((point) => (
									<div
										key={point.day}
										title={`${formatDayLabel(point.day)}: ${formatCount(point.count)}`}
										className="group flex h-full min-w-0 flex-1 items-end"
									>
										<div
											className="w-full rounded-t-sm bg-primary/70 transition-colors group-hover:bg-primary"
											style={{
												height: `${point.count > 0 ? Math.max(2, (point.count / scaleTop) * 100) : 0}%`
											}}
										/>
									</div>
								))}
							</div>
						</div>
						<div />
						<div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
							<span>{formatDayLabel(points[0]?.day ?? "")}</span>
							<span>{formatDayLabel(points[Math.floor(points.length / 2)]?.day ?? "")}</span>
							<span>{formatDayLabel(points[points.length - 1]?.day ?? "")}</span>
						</div>
					</div>
				)}
			</CardContent>
		</Card>
	);
}
