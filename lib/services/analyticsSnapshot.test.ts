import { describe, expect, it } from "bun:test";
import { buildSnapshot } from "./analyticsSnapshot";
import type { AnalyticsInputs } from "./analyticsQuery";

function makeInputs(overrides: Partial<AnalyticsInputs> = {}): AnalyticsInputs {
	const base: AnalyticsInputs = {
		window: {
			windowStart: new Date("2026-11-01T00:00:00Z"),
			previousStart: new Date("2026-10-02T00:00:00Z"),
			days: ["2026-11-16", "2026-11-17"],
			weekStartKey: "2026-11-11",
			scope: null
		},
		participants: 10,
		newParticipants: 4,
		previousParticipants: 2,
		hackatimeLinked: 6,
		emailVerified: 5,
		roleCounts: [
			{ role: "PARTICIPANT", _count: { _all: 9 } },
			{ role: "ADMIN", _count: { _all: 1 } }
		],
		discoveryCounts: [
			{ discoverySource: "slack" },
			{ discoverySource: "slack" },
			{ discoverySource: "friend" }
		],
		participantDates: [{ createdAt: new Date("2026-11-16T05:00:00Z") }],
		projects: 3,
		newProjects: 1,
		projectDates: [],
		submissions: 5,
		newSubmissions: 2,
		previousSubmissions: 0,
		submissionStatusCounts: [
			{ status: "SUBMITTED" },
			{ status: "ACCEPTED" }
		],
		submissionDates: [],
		journals: 7,
		newJournals: 3,
		journalDates: [],
		loggedSeconds: { _sum: { seconds: 7200 } },
		recentLoggedSeconds: { _sum: { seconds: 3600 } },
		approvedHours: { _sum: { ariApprovedHours: 12, hackatimeHours: 10 } },
		activeMakers: [{ userId: "a" }, { userId: "b" }],
		orders: 4,
		newOrders: 1,
		orderStateCounts: [
			{ currentState: "SHIPPING" },
			{ currentState: "DELIVERED" },
			{ currentState: "DELIVERED" },
			{ currentState: "DRAFTING" }
		],
		orderDates: [],
		orderRecipients: [{ recipientUserId: "a" }],
		shopStatusCounts: [
			{ status: "PENDING", _count: { _all: 1 } },
			{ status: "FULFILLED", _count: { _all: 2 } }
		],
		creditsByType: [
			{ type: "EARNED", _sum: { amount: 100 } },
			{ type: "SPENT", _sum: { amount: 40 } }
		],
		waitlist: 8,
		newWaitlist: 3,
		projectMakers: [{ userId: "a" }, { userId: "b" }, { userId: "c" }],
		submissionMakers: [{ userId: "a" }],
		reviewedMakers: [{ userId: "a" }],
		passportReceivers: [{ recipientUserId: "a" }],
		reviewed: [
			{
				createdAt: new Date("2026-11-16T00:00:00Z"),
				reviewedAt: new Date("2026-11-16T06:00:00Z"),
				status: "ACCEPTED"
			},
			{
				createdAt: new Date("2026-11-16T00:00:00Z"),
				reviewedAt: new Date("2026-11-17T00:00:00Z"),
				status: "REJECTED"
			}
		],
		pendingReviews: 1
	};

	return { ...base, ...overrides };
}

describe("buildSnapshot", () => {
	it("counts shipped orders as shipping plus delivered", () => {
		const snapshot = buildSnapshot(makeInputs());
		expect(snapshot.orders.delivered).toBe(2);
		expect(snapshot.orders.shipped).toBe(3);
	});

	it("reads the median review turnaround in hours", () => {
		const snapshot = buildSnapshot(makeInputs());
		expect(snapshot.work.medianReviewHours).toBe(15);
		expect(snapshot.work.reviewedInWindow).toBe(2);
		expect(snapshot.acceptedShare).toBe("50%");
	});

	it("falls back to hackatime hours when nothing was approved", () => {
		const snapshot = buildSnapshot(
			makeInputs({
				approvedHours: { _sum: { ariApprovedHours: null, hackatimeHours: 10 } }
			})
		);
		expect(snapshot.work.approvedHours).toBe(10);
	});

	it("builds a funnel from signup to passport", () => {
		const snapshot = buildSnapshot(makeInputs());
		expect(snapshot.funnel.map((step) => step.count)).toEqual([10, 6, 3, 1, 1, 1]);
		expect(snapshot.funnel[2]?.share).toBeCloseTo(0.3);
		expect(snapshot.funnel[3]?.stepShare).toBeCloseTo(1 / 3);
	});

	it("fills the daily series and ignores days outside the window", () => {
		const snapshot = buildSnapshot(makeInputs());
		const signups = snapshot.series.find((series) => series.key === "signups");
		expect(signups?.points).toEqual([
			{ day: "2026-11-16", count: 1 },
			{ day: "2026-11-17", count: 0 }
		]);
		expect(snapshot.series).toHaveLength(5);
	});

	it("totals shop credits and orders", () => {
		const snapshot = buildSnapshot(makeInputs());
		expect(snapshot.shop).toEqual({
			creditsEarned: 100,
			creditsSpent: 40,
			orders: 3
		});
		expect(snapshot.shopStatuses.map((entry) => entry.label)).toEqual([
			"Sent",
			"Waiting to be sent"
		]);
	});

	it("labels discovery sources and sorts them by count", () => {
		const snapshot = buildSnapshot(makeInputs());
		expect(snapshot.discoverySources).toEqual([
			{ key: "slack", label: "Hack Club Slack", count: 2 },
			{ key: "friend", label: "A friend", count: 1 }
		]);
	});

	it("says nothing about change when there is no previous month", () => {
		const snapshot = buildSnapshot(
			makeInputs({ newParticipants: 3, previousParticipants: 0 })
		);
		expect(snapshot.participants.change).toBe("new this month");
	});
});
