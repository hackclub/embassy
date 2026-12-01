import { loadAnalyticsInputs } from "./analyticsQuery";
import {
	buildSnapshot,
	type AnalyticsSnapshot,
	type TrendSeries
} from "./analyticsSnapshot";

export type { AnalyticsSnapshot, TrendSeries };

export async function loadAnalytics(
	scope: string[] | null
): Promise<AnalyticsSnapshot> {
	const inputs = await loadAnalyticsInputs(scope);
	return buildSnapshot(inputs);
}
