import { loadUserAnalyticsInputs } from "./userAnalyticsQuery";
import {
	buildUserSnapshot,
	type UserAnalyticsSnapshot
} from "./userAnalyticsSnapshot";

export type { UserAnalyticsSnapshot };

export async function loadUserAnalytics(): Promise<UserAnalyticsSnapshot> {
	const inputs = await loadUserAnalyticsInputs();
	return buildUserSnapshot(inputs);
}
