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
						{formatCount(total)} in the last {windowDays} days, busiest day{" "}
						{formatDayLabel(busiest.day)} with {formatCount(busiest.count)}.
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
				<div
					role="img"
					aria-label={`${active.label} per day over the last ${windowDays} days, ${formatCount(total)} in total, busiest day ${formatCount(busiest.count)}`}
					className="flex h-40 items-end gap-[3px] border-b border-border"
				>
					{points.map((point) => (
						<div
							key={point.day}
							title={`${formatDayLabel(point.day)}: ${formatCount(point.count)}`}
							className="min-w-0 flex-1 rounded-t-sm bg-sky-500/70 transition-colors hover:bg-sky-500"
							style={{
								height: `${point.count > 0 ? Math.max(2, (point.count / peak) * 100) : 0}%`
							}}
						/>
					))}
				</div>
				<div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
					<span>{formatDayLabel(points[0]?.day ?? "")}</span>
					<span>
						{formatDayLabel(points[Math.floor(points.length / 2)]?.day ?? "")}
					</span>
					<span>{formatDayLabel(points[points.length - 1]?.day ?? "")}</span>
				</div>
			</CardContent>
		</Card>
	);
}
