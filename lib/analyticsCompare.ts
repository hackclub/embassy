import type { DailyPoint } from "./analytics";

export const weekdayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function runningTotals(points: DailyPoint[]): DailyPoint[] {
	let total = 0;
	return points.map((point) => {
		total += point.count;
		return { day: point.day, count: total };
	});
}

export function niceCeiling(value: number): number {
	if (value <= 4) return 4;
	const magnitude = 10 ** Math.floor(Math.log10(value));
	const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= value) ?? 10;
	return step * magnitude;
}

export type WeekComparison = {
	current: number;
	previous: number;
	change: string;
	direction: "up" | "down" | "flat";
};

export function compareLastTwoWeeks(points: DailyPoint[]): WeekComparison {
	const sum = (slice: DailyPoint[]) => slice.reduce((total, point) => total + point.count, 0);
	const current = sum(points.slice(-7));
	const previous = sum(points.slice(-14, -7));
	if (current === previous) return { current, previous, change: "same", direction: "flat" };
	const direction = current > previous ? "up" : "down";
	if (previous === 0) return { current, previous, change: "new", direction };
	const percent = Math.round(((current - previous) / previous) * 100);
	return { current, previous, change: `${percent > 0 ? "+" : ""}${percent}%`, direction };
}

// utc, to match the day keys the snapshot builds
export function weekdayTotals(points: DailyPoint[]): number[] {
	const totals = [0, 0, 0, 0, 0, 0, 0];
	for (const point of points) {
		const sundayFirst = new Date(`${point.day}T00:00:00Z`).getUTCDay();
		const mondayFirst = (sundayFirst + 6) % 7;
		totals[mondayFirst] = (totals[mondayFirst] ?? 0) + point.count;
	}
	return totals;
}
