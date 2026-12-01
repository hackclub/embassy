import { describe, expect, it } from "bun:test";
import { buildUserSnapshot } from "./userAnalyticsSnapshot";
import type { UserAnalyticsInputs } from "./userAnalyticsQuery";

function makeInputs(
	overrides: Partial<UserAnalyticsInputs> = {}
): UserAnalyticsInputs {
	const base: UserAnalyticsInputs = {
		window: {
			months: ["2026-10", "2026-11"],
			cohortStart: new Date("2026-10-01T00:00:00Z"),
			activityCutoff: "2026-11-03",
			streakWindowStart: new Date("2026-10-18T00:00:00Z")
		},
		participants: 10,
		roleCounts: [{ role: "PARTICIPANT", _count: { _all: 10 } }],
		slackLinked: 8,
		channelJoined: 6,
		dmsOff: 1,
		unreachable: 2,
		creditTotals: { _sum: { creditsBalance: 1250 } },
		creditHolders: 4,
		creditBuckets: [6, 2, 1, 1, 0],
		stamps: { _sum: { balance: 42 }, _count: { _all: 3 } },
		frozenUsers: [{ userId: "a" }, { userId: "b" }],
		celebrations: 9,
		cohortUsers: [
			{ id: "a", createdAt: new Date("2026-10-04T00:00:00Z") },
			{ id: "b", createdAt: new Date("2026-11-02T00:00:00Z") }
		],
		loggedUserIds: [{ userId: "a" }],
		submittedUserIds: [{ userId: "b" }]
	};

	return { ...base, ...overrides };
}

describe("buildUserSnapshot", () => {
	it("keeps credit buckets in ascending order", () => {
		const snapshot = buildUserSnapshot(makeInputs());
		expect(snapshot.credits.total).toBe(1250);
		expect(snapshot.credits.holders).toBe(4);
		expect(snapshot.credits.buckets.map((bucket) => bucket.count)).toEqual([
			6, 2, 1, 1, 0
		]);
	});

	it("never reports a negative count of unlinked slack accounts", () => {
		const snapshot = buildUserSnapshot(
			makeInputs({ participants: 5, slackLinked: 7 })
		);
		expect(snapshot.reachability.notLinked).toBe(0);
	});

	it("passes streak totals through", () => {
		const snapshot = buildUserSnapshot(makeInputs());
		expect(snapshot.streaks).toEqual({
			stampHolders: 3,
			stampBalance: 42,
			frozenUsers: 2,
			celebrations: 9
		});
	});

	it("groups the cohort activity into signup months", () => {
		const snapshot = buildUserSnapshot(makeInputs());
		expect(snapshot.cohorts).toEqual([
			{ month: "2026-10", joined: 1, loggedRecently: 1, submitted: 0 },
			{ month: "2026-11", joined: 1, loggedRecently: 0, submitted: 1 }
		]);
	});
});
