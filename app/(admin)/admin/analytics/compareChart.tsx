"use client";

import { useMemo, useState } from "react";
import { cn } from "cn";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCount, formatDayLabel } from "@/lib/analytics";
import { niceCeiling, runningTotals } from "@/lib/analyticsCompare";
import type { TrendSeries } from "@/lib/services/analytics.service";
import { seriesSwatch, seriesStroke } from "./seriesColors";

type Mode = "daily" | "cumulative";

const gridSteps = [1, 0.75, 0.5, 0.25, 0];

export default function CompareChart({
	title,
	series,
	windowDays
}: {
	title: string;
	series: TrendSeries[];
	windowDays: number;
}) {
	const [mode, setMode] = useState<Mode>("daily");
	const [hidden, setHidden] = useState<string[]>([]);
	const [hoverIndex, setHoverIndex] = useState<number | null>(null);

	const lines = useMemo(
		() =>
			series.map((entry, slot) => ({
				key: entry.key,
				label: entry.label,
				slot,
				total: entry.points.reduce((sum, point) => sum + point.count, 0),
				points: mode === "daily" ? entry.points : runningTotals(entry.points)
			})),
		[series, mode]
	);
	const visible = lines.filter((line) => !hidden.includes(line.key));
	const days = series[0]?.points.map((point) => point.day) ?? [];
	const lastIndex = Math.max(1, days.length - 1);
	const peak = Math.max(0, ...visible.flatMap((line) => line.points.map((point) => point.count)));
	const scaleTop = niceCeiling(peak);
	const xFor = (index: number) => (index / lastIndex) * 100;
	const yFor = (count: number) => 100 - (count / scaleTop) * 100;

	const toggle = (key: string) =>
		setHidden((current) =>
			current.includes(key)
				? current.filter((entry) => entry !== key)
				: current.length + 1 >= lines.length
					? current
					: [...current, key]
		);

	const moveHover = (event: React.KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
		event.preventDefault();
		const step = event.key === "ArrowRight" ? 1 : -1;
		setHoverIndex((current) =>
			Math.min(days.length - 1, Math.max(0, (current ?? days.length - 1) + step))
		);
	};

	const hoverX = hoverIndex === null ? 0 : xFor(hoverIndex);
	const tooltipAlign =
		hoverX > 70 ? "-translate-x-full -ml-3" : hoverX < 30 ? "ml-3" : "-translate-x-1/2";

	return (
		<Card>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				<CardDescription>
					{mode === "daily" ? "New each day" : "Running total"} over the last {windowDays} days.
					Click a series to hide it.
				</CardDescription>
				<CardAction>
					<Tabs value={mode} onValueChange={(value) => setMode(value as Mode)}>
						<TabsList>
							<TabsTrigger value="daily">Per day</TabsTrigger>
							<TabsTrigger value="cumulative">Running total</TabsTrigger>
						</TabsList>
					</Tabs>
				</CardAction>
			</CardHeader>
			<CardContent className="space-y-4">
				<div className="flex flex-wrap gap-2">
					{lines.map((line) => {
						const off = hidden.includes(line.key);
						return (
							<button
								key={line.key}
								type="button"
								aria-pressed={!off}
								onClick={() => toggle(line.key)}
								className={cn(
									"flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
									off && "opacity-45"
								)}
							>
								<span className={cn("h-0.5 w-4 rounded-full", seriesSwatch[line.slot])} />
								<span className="text-xs text-muted-foreground">{line.label}</span>
								<span className="text-sm font-semibold tabular-nums">
									{formatCount(line.total)}
								</span>
							</button>
						);
					})}
				</div>

				{lines.every((line) => line.total === 0) ? (
					<div className="flex h-64 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-center">
						<p className="text-sm font-medium">Nothing recorded yet</p>
						<p className="text-xs text-muted-foreground">
							The chart fills in once there is activity in the last {windowDays} days.
						</p>
					</div>
				) : (
					<div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
						<div className="relative h-64 w-8 text-right text-[11px] text-muted-foreground tabular-nums">
							{gridSteps.map((step) => (
								<span
									key={step}
									className="absolute right-0 -translate-y-1/2"
									style={{ top: `${(1 - step) * 100}%` }}
								>
									{formatCount(Math.round(scaleTop * step))}
								</span>
							))}
						</div>
						<div
							tabIndex={0}
							role="img"
							aria-label={`${visible.map((line) => `${line.label} ${formatCount(line.total)}`).join(", ")} over the last ${windowDays} days`}
							onKeyDown={moveHover}
							onBlur={() => setHoverIndex(null)}
							onMouseLeave={() => setHoverIndex(null)}
							className="relative h-64 rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
						>
							{gridSteps.map((step) => (
								<div
									key={step}
									aria-hidden="true"
									className={cn(
										"absolute inset-x-0 border-t border-border",
										step > 0 && "border-dashed"
									)}
									style={{ top: `${(1 - step) * 100}%` }}
								/>
							))}
							<svg
								aria-hidden="true"
								viewBox="0 0 100 100"
								preserveAspectRatio="none"
								className="absolute inset-0 size-full overflow-visible"
							>
								{visible.map((line) => (
									<polyline
										key={line.key}
										fill="none"
										strokeWidth={2}
										strokeLinejoin="round"
										strokeLinecap="round"
										vectorEffect="non-scaling-stroke"
										className={seriesStroke[line.slot]}
										points={line.points
											.map((point, index) => `${xFor(index)},${yFor(point.count)}`)
											.join(" ")}
									/>
								))}
							</svg>

							{hoverIndex !== null && (
								<>
									<div
										aria-hidden="true"
										className="absolute inset-y-0 w-px bg-foreground/25"
										style={{ left: `${hoverX}%` }}
									/>
									{visible.map((line) => (
										<span
											key={line.key}
											aria-hidden="true"
											className={cn(
												"absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card",
												seriesSwatch[line.slot]
											)}
											style={{
												left: `${hoverX}%`,
												top: `${yFor(line.points[hoverIndex]?.count ?? 0)}%`
											}}
										/>
									))}
									<div
										className={cn(
											"pointer-events-none absolute top-2 z-10 min-w-40 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md",
											tooltipAlign
										)}
										style={{ left: `${hoverX}%` }}
									>
										<p className="mb-1.5 font-medium">{formatDayLabel(days[hoverIndex] ?? "")}</p>
										{visible.map((line) => (
											<p key={line.key} className="flex items-center gap-2 py-0.5">
												<span className={cn("size-2 rounded-full", seriesSwatch[line.slot])} />
												<span className="flex-1 text-muted-foreground">{line.label}</span>
												<span className="font-medium tabular-nums">
													{formatCount(line.points[hoverIndex]?.count ?? 0)}
												</span>
											</p>
										))}
									</div>
								</>
							)}

							<div className="absolute inset-0 flex">
								{days.map((day, index) => (
									<div
										key={day}
										className="h-full flex-1"
										onMouseEnter={() => setHoverIndex(index)}
									/>
								))}
							</div>
						</div>
						<div />
						<div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
							{[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
								<span key={fraction}>
									{formatDayLabel(days[Math.round(fraction * (days.length - 1))] ?? "")}
								</span>
							))}
						</div>
					</div>
				)}
			</CardContent>
		</Card>
	);
}
