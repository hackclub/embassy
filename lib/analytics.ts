export type DailyPoint = { day: string; count: number };

export type BreakdownEntry = { key: string; label: string; count: number };

export type FunnelStep = {
	label: string;
	count: number;
	share: number;
	stepShare: number;
};

export const analyticsWindowDays = 30;
export const activeWindowDays = 7;

const dayMs = 86_400_000;

export function startOfDay(date: Date): Date {
	return new Date(
		Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
	);
}

export function addDays(date: Date, days: number): Date {
	return new Date(date.getTime() + days * dayMs);
}

export function dayKey(date: Date): string {
	return date.toISOString().slice(0, 10);
}

export function lastDayKeys(count: number, now: Date): string[] {
	const end = startOfDay(now);
	return Array.from({ length: count }, (_, index) =>
		dayKey(addDays(end, index - count + 1))
	);
}

export function dailyCounts(dates: Date[], keys: string[]): DailyPoint[] {
	const wanted = new Set(keys);
	const counts = new Map<string, number>();
	for (const date of dates) {
		const key = dayKey(date);
		if (!wanted.has(key)) continue;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return keys.map((day) => ({ day, count: counts.get(day) ?? 0 }));
}

export function share(part: number, whole: number): number {
	if (whole <= 0) return 0;
	return Math.max(0, Math.min(1, part / whole));
}

export function percentLabel(part: number, whole: number): string {
	if (whole <= 0) return "–";
	return `${Math.round((part / whole) * 100)}%`;
}

// null when there is no previous window to compare against
export function changeLabel(current: number, previous: number): string | null {
	if (previous <= 0) return current > 0 ? "new this month" : null;
	const change = Math.round(((current - previous) / previous) * 100);
	if (change === 0) return "flat on last month";
	return `${change > 0 ? "+" : ""}${change}% on last month`;
}

export function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((left, right) => left - right);
	const middle = Math.floor(sorted.length / 2);
	const upper = sorted[middle] ?? 0;
	if (sorted.length % 2 === 1) return upper;
	const lower = sorted[middle - 1];
	return lower === undefined ? upper : (lower + upper) / 2;
}

export function buildFunnel(
	steps: { label: string; count: number }[]
): FunnelStep[] {
	const first = steps[0]?.count ?? 0;
	return steps.map((step, index) => ({
		label: step.label,
		count: step.count,
		share: share(step.count, first),
		stepShare:
			index === 0 ? 1 : share(step.count, steps[index - 1]?.count ?? 0)
	}));
}

export function formatHours(seconds: number): string {
	const hours = seconds / 3600;
	const digits = hours >= 100 ? 0 : 1;
	return `${hours.toLocaleString("en-US", {
		minimumFractionDigits: digits,
		maximumFractionDigits: digits
	})}h`;
}

export function formatCount(value: number): string {
	return value.toLocaleString("en-US");
}

export function formatDayLabel(day: string): string {
	return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		timeZone: "UTC"
	});
}
