import type { BreakdownEntry } from "@/lib/analytics";
import { buildCohorts, type CohortRow } from "@/lib/userCohorts";
import {
	activityWindowDays,
	type UserAnalyticsInputs
} from "./userAnalyticsQuery";

export type UserAnalyticsSnapshot = {
	participants: number;
	reachability: {
		slackLinked: number;
		channelJoined: number;
		dmsOff: number;
		unreachable: number;
		notLinked: number;
	};
	credits: {
		total: number;
		holders: number;
		buckets: BreakdownEntry[];
	};
	streaks: {
		stampHolders: number;
		stampBalance: number;
		frozenUsers: number;
		celebrations: number;
	};
	cohorts: CohortRow[];
	activityWindowDays: number;
};

export function buildUserSnapshot(
	inputs: UserAnalyticsInputs
): UserAnalyticsSnapshot {
	const creditBuckets = [
		{ key: "zero", label: "No credits", count: inputs.creditBuckets[0] },
		{ key: "low", label: "1 to 99", count: inputs.creditBuckets[1] },
		{ key: "mid", label: "100 to 499", count: inputs.creditBuckets[2] },
		{ key: "high", label: "500 to 1,999", count: inputs.creditBuckets[3] },
		{ key: "top", label: "2,000 or more", count: inputs.creditBuckets[4] }
	];

	return {
		participants: inputs.participants,
		reachability: {
			slackLinked: inputs.slackLinked,
			channelJoined: inputs.channelJoined,
			dmsOff: inputs.dmsOff,
			unreachable: inputs.unreachable,
			notLinked: Math.max(0, inputs.participants - inputs.slackLinked)
		},
		credits: {
			total: inputs.creditTotals._sum.creditsBalance ?? 0,
			holders: inputs.creditHolders,
			buckets: creditBuckets
		},
		streaks: {
			stampHolders: inputs.stamps._count._all,
			stampBalance: inputs.stamps._sum.balance ?? 0,
			frozenUsers: inputs.frozenUsers.length,
			celebrations: inputs.celebrations
		},
		cohorts: buildCohorts(
			inputs.cohortUsers,
			new Set(inputs.loggedUserIds.map((row) => row.userId)),
			new Set(inputs.submittedUserIds.map((row) => row.userId)),
			inputs.window.months
		),
		activityWindowDays
	};
}
