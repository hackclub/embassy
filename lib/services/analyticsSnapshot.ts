import { ROLE_LABEL } from "@/lib/org";
import { DISCOVERY_SOURCE_LABELS, DISCOVERY_SOURCES } from "@/lib/constants";
import {
	activeWindowDays,
	analyticsWindowDays,
	buildFunnel,
	changeLabel,
	dailyCounts,
	median,
	percentLabel,
	type BreakdownEntry,
	type DailyPoint,
	type FunnelStep
} from "@/lib/analytics";
import type { AnalyticsInputs } from "./analyticsQuery";

const submissionStatusLabels: Record<string, string> = {
	DRAFT: "Draft",
	SUBMITTED: "Waiting for review",
	FRAUD_REVIEW: "In review",
	REJECTED: "Rejected",
	ACCEPTED: "Accepted"
};

const orderStateLabels: Record<string, string> = {
	AWAITING_RECIPIENT_DETAILS: "Awaiting details",
	RECIPIENT_DETAILS_RECEIVED: "Details received",
	DRAFTING: "Drafting",
	DRAFT_READY: "Draft ready",
	SENT_TO_HQ: "Sent to HQ",
	RECEIVED_FROM_HQ: "Received from HQ",
	SHIPPING: "Shipping",
	DELIVERED: "Delivered",
	CANCELLED: "Cancelled",
	ERROR: "Error"
};

const shopStatusLabels: Record<string, string> = {
	PENDING: "Waiting to be sent",
	FULFILLED: "Sent",
	CANCELLED: "Cancelled"
};

export type TrendSeries = {
	key: string;
	label: string;
	points: DailyPoint[];
};

export type AnalyticsSnapshot = {
	windowDays: number;
	participants: {
		total: number;
		newInWindow: number;
		change: string | null;
		hackatimeLinked: number;
		emailVerified: number;
		activeRecently: number;
		activeWindowDays: number;
	};
	work: {
		projects: number;
		newProjects: number;
		submissions: number;
		newSubmissions: number;
		submissionChange: string | null;
		journals: number;
		newJournals: number;
		loggedSeconds: number;
		loggedSecondsRecent: number;
		approvedHours: number;
		medianReviewHours: number | null;
		reviewedInWindow: number;
		pendingReviews: number;
	};
	orders: {
		total: number;
		newInWindow: number;
		delivered: number;
		shipped: number;
		recipients: number;
	};
	shop: {
		creditsSpent: number;
		creditsEarned: number;
		orders: number;
	};
	waitlist: {
		total: number;
		newInWindow: number;
	};
	series: TrendSeries[];
	funnel: FunnelStep[];
	submissionStatuses: BreakdownEntry[];
	orderStates: BreakdownEntry[];
	shopStatuses: BreakdownEntry[];
	roles: BreakdownEntry[];
	discoverySources: BreakdownEntry[];
	acceptedShare: string;
};

function breakdown(
	counts: Map<string, number>,
	labels: Map<string, string>
): BreakdownEntry[] {
	return [...counts.entries()]
		.map(([key, count]) => ({ key, label: labels.get(key) ?? key, count }))
		.sort((left, right) => right.count - left.count);
}

function labelMap(labels: Record<string, string>): Map<string, string> {
	return new Map(Object.entries(labels));
}

function tally<Row, Field extends keyof Row>(
	rows: Row[],
	field: Field
): Map<string, number> {
	const counts = new Map<string, number>();
	for (const row of rows) {
		const key = String(row[field]);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return counts;
}

export function buildSnapshot(inputs: AnalyticsInputs): AnalyticsSnapshot {
	const { window } = inputs;
	const orderStates = tally(inputs.orderStateCounts, "currentState");
	const delivered = orderStates.get("DELIVERED") ?? 0;
	const shipped = (orderStates.get("SHIPPING") ?? 0) + delivered;
	const reviewHours = inputs.reviewed.flatMap((row) => {
		if (!row.reviewedAt) return [];
		const hours = (row.reviewedAt.getTime() - row.createdAt.getTime()) / 3_600_000;
		return hours >= 0 ? [hours] : [];
	});
	const acceptedInWindow = inputs.reviewed.filter(
		(row) => row.status === "ACCEPTED"
	).length;
	const creditsFor = (type: string) =>
		inputs.creditsByType.find((row) => row.type === type)?._sum.amount ?? 0;
	const shopOrders = inputs.shopStatusCounts.reduce(
		(total, row) => total + row._count._all,
		0
	);

	const roles = breakdown(
		new Map(
			inputs.roleCounts.map(
				(row) => [row.role, row._count._all] as [string, number]
			)
		),
		labelMap(ROLE_LABEL)
	);

	const discoverySources = breakdown(
		tally(inputs.discoveryCounts, "discoverySource"),
		labelMap(
			Object.fromEntries(
				DISCOVERY_SOURCES.map((source) => [
					source,
					DISCOVERY_SOURCE_LABELS[source]
				])
			)
		)
	);

	return {
		windowDays: analyticsWindowDays,
		participants: {
			total: inputs.participants,
			newInWindow: inputs.newParticipants,
			change: changeLabel(inputs.newParticipants, inputs.previousParticipants),
			hackatimeLinked: inputs.hackatimeLinked,
			emailVerified: inputs.emailVerified,
			activeRecently: inputs.activeMakers.length,
			activeWindowDays
		},
		work: {
			projects: inputs.projects,
			newProjects: inputs.newProjects,
			submissions: inputs.submissions,
			newSubmissions: inputs.newSubmissions,
			submissionChange: changeLabel(
				inputs.newSubmissions,
				inputs.previousSubmissions
			),
			journals: inputs.journals,
			newJournals: inputs.newJournals,
			loggedSeconds: inputs.loggedSeconds._sum.seconds ?? 0,
			loggedSecondsRecent: inputs.recentLoggedSeconds._sum.seconds ?? 0,
			approvedHours:
				inputs.approvedHours._sum.ariApprovedHours ??
				inputs.approvedHours._sum.hackatimeHours ??
				0,
			medianReviewHours: median(reviewHours),
			reviewedInWindow: inputs.reviewed.length,
			pendingReviews: inputs.pendingReviews
		},
		orders: {
			total: inputs.orders,
			newInWindow: inputs.newOrders,
			delivered,
			shipped,
			recipients: inputs.orderRecipients.length
		},
		shop: {
			creditsSpent: creditsFor("SPENT"),
			creditsEarned: creditsFor("EARNED"),
			orders: shopOrders
		},
		waitlist: {
			total: inputs.waitlist,
			newInWindow: inputs.newWaitlist
		},
		series: [
			{
				key: "signups",
				label: "Signups",
				points: dailyCounts(
					inputs.participantDates.map((row) => row.createdAt),
					window.days
				)
			},
			{
				key: "projects",
				label: "Projects",
				points: dailyCounts(
					inputs.projectDates.map((row) => row.createdAt),
					window.days
				)
			},
			{
				key: "submissions",
				label: "Submissions",
				points: dailyCounts(
					inputs.submissionDates.map((row) => row.createdAt),
					window.days
				)
			},
			{
				key: "journals",
				label: "Journal entries",
				points: dailyCounts(
					inputs.journalDates.map((row) => row.createdAt),
					window.days
				)
			},
			{
				key: "orders",
				label: "Passport orders",
				points: dailyCounts(
					inputs.orderDates.map((row) => row.createdAt),
					window.days
				)
			}
		],
		funnel: buildFunnel([
			{ label: "Signed up", count: inputs.participants },
			{ label: "Linked Hackatime", count: inputs.hackatimeLinked },
			{ label: "Started a project", count: inputs.projectMakers.length },
			{ label: "Submitted something", count: inputs.submissionMakers.length },
			{
				label: "Had a submission reviewed",
				count: inputs.reviewedMakers.length
			},
			{ label: "Received a passport", count: inputs.passportReceivers.length }
		]),
		submissionStatuses: breakdown(
			tally(inputs.submissionStatusCounts, "status"),
			labelMap(submissionStatusLabels)
		),
		orderStates: breakdown(orderStates, labelMap(orderStateLabels)),
		shopStatuses: breakdown(
			new Map(
				inputs.shopStatusCounts.map(
					(row) => [row.status, row._count._all] as [string, number]
				)
			),
			labelMap(shopStatusLabels)
		),
		roles,
		discoverySources,
		acceptedShare: percentLabel(acceptedInWindow, inputs.reviewed.length)
	};
}
