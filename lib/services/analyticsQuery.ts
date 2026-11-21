import { prisma } from "@/lib/prisma";
import {
	activeWindowDays,
	addDays,
	analyticsWindowDays,
	lastDayKeys,
	startOfDay
} from "@/lib/analytics";

export type AnalyticsWindow = {
	windowStart: Date;
	previousStart: Date;
	days: string[];
	weekStartKey: string;
	scope: string[] | null;
};

export function analyticsWindow(
	scope: string[] | null,
	now = new Date()
): AnalyticsWindow {
	const windowStart = startOfDay(addDays(now, -analyticsWindowDays));

	return {
		windowStart,
		previousStart: addDays(windowStart, -analyticsWindowDays),
		days: lastDayKeys(analyticsWindowDays, now),
		weekStartKey: lastDayKeys(activeWindowDays, now)[0] ?? "",
		scope
	};
}

export async function loadAnalyticsInputs(scope: string[] | null) {
	const window = analyticsWindow(scope);
	const { windowStart, previousStart, weekStartKey } = window;
	const orderScope = scope === null ? {} : { orgId: { in: scope } };
	const submissionScope = orderScope;

	const [
		participants,
		newParticipants,
		previousParticipants,
		hackatimeLinked,
		emailVerified,
		roleCounts,
		discoveryCounts,
		participantDates,
		projects,
		newProjects,
		projectDates,
		submissions,
		newSubmissions,
		previousSubmissions,
		submissionStatusCounts,
		submissionDates,
		journals,
		newJournals,
		journalDates,
		loggedSeconds,
		recentLoggedSeconds,
		approvedHours,
		activeMakers,
		orders,
		newOrders,
		orderStateCounts,
		orderDates,
		orderRecipients,
		shopStatusCounts,
		creditsByType,
		waitlist,
		newWaitlist,
		projectMakers,
		submissionMakers,
		reviewedMakers,
		passportReceivers,
		reviewed,
		pendingReviews
	] = await Promise.all([
		prisma.user.count(),
		prisma.user.count({ where: { createdAt: { gte: windowStart } } }),
		prisma.user.count({
			where: { createdAt: { gte: previousStart, lt: windowStart } }
		}),
		prisma.user.count({ where: { hackatimeUid: { not: null } } }),
		prisma.user.count({ where: { emailVerified: { not: null } } }),
		prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
		prisma.user.findMany({
			where: { discoverySource: { not: null } },
			select: { discoverySource: true }
		}),
		prisma.user.findMany({
			where: { createdAt: { gte: windowStart } },
			select: { createdAt: true }
		}),
		prisma.project.count(),
		prisma.project.count({ where: { createdAt: { gte: windowStart } } }),
		prisma.project.findMany({
			where: { createdAt: { gte: windowStart } },
			select: { createdAt: true }
		}),
		prisma.submission.count({ where: submissionScope }),
		prisma.submission.count({
			where: { ...submissionScope, createdAt: { gte: windowStart } }
		}),
		prisma.submission.count({
			where: {
				...submissionScope,
				createdAt: { gte: previousStart, lt: windowStart }
			}
		}),
		prisma.submission.findMany({
			where: submissionScope,
			select: { status: true }
		}),
		prisma.submission.findMany({
			where: { ...submissionScope, createdAt: { gte: windowStart } },
			select: { createdAt: true }
		}),
		prisma.journalEntry.count(),
		prisma.journalEntry.count({ where: { createdAt: { gte: windowStart } } }),
		prisma.journalEntry.findMany({
			where: { createdAt: { gte: windowStart } },
			select: { createdAt: true }
		}),
		prisma.hackatimeDay.aggregate({ _sum: { seconds: true } }),
		prisma.hackatimeDay.aggregate({
			where: { day: { gte: weekStartKey } },
			_sum: { seconds: true }
		}),
		prisma.submission.aggregate({
			where: submissionScope,
			_sum: { ariApprovedHours: true, hackatimeHours: true }
		}),
		prisma.hackatimeDay.findMany({
			where: { day: { gte: weekStartKey } },
			distinct: ["userId"],
			select: { userId: true }
		}),
		prisma.passportOrder.count({ where: orderScope }),
		prisma.passportOrder.count({
			where: { ...orderScope, createdAt: { gte: windowStart } }
		}),
		prisma.passportOrder.findMany({
			where: orderScope,
			select: { currentState: true }
		}),
		prisma.passportOrder.findMany({
			where: { ...orderScope, createdAt: { gte: windowStart } },
			select: { createdAt: true }
		}),
		prisma.passportOrder.findMany({
			where: { ...orderScope, recipientUserId: { not: null } },
			distinct: ["recipientUserId"],
			select: { recipientUserId: true }
		}),
		prisma.shopOrder.groupBy({ by: ["status"], _count: { _all: true } }),
		prisma.creditTransaction.groupBy({ by: ["type"], _sum: { amount: true } }),
		prisma.waitlistSignup.count(),
		prisma.waitlistSignup.count({ where: { createdAt: { gte: windowStart } } }),
		prisma.project.findMany({ distinct: ["userId"], select: { userId: true } }),
		prisma.submission.findMany({
			where: submissionScope,
			distinct: ["userId"],
			select: { userId: true }
		}),
		prisma.submission.findMany({
			where: { ...submissionScope, reviewedAt: { not: null } },
			distinct: ["userId"],
			select: { userId: true }
		}),
		prisma.passportOrder.findMany({
			where: { ...orderScope, currentState: "DELIVERED" },
			distinct: ["recipientUserId"],
			select: { recipientUserId: true }
		}),
		prisma.submission.findMany({
			where: { ...submissionScope, reviewedAt: { gte: windowStart } },
			select: { createdAt: true, reviewedAt: true, status: true }
		}),
		prisma.submission.count({
			where: { ...submissionScope, status: "SUBMITTED" }
		})
	]);

	return {
		window,
		participants,
		newParticipants,
		previousParticipants,
		hackatimeLinked,
		emailVerified,
		roleCounts,
		discoveryCounts,
		participantDates,
		projects,
		newProjects,
		projectDates,
		submissions,
		newSubmissions,
		previousSubmissions,
		submissionStatusCounts,
		submissionDates,
		journals,
		newJournals,
		journalDates,
		loggedSeconds,
		recentLoggedSeconds,
		approvedHours,
		activeMakers,
		orders,
		newOrders,
		orderStateCounts,
		orderDates,
		orderRecipients,
		shopStatusCounts,
		creditsByType,
		waitlist,
		newWaitlist,
		projectMakers,
		submissionMakers,
		reviewedMakers,
		passportReceivers,
		reviewed,
		pendingReviews
	};
}

export type AnalyticsInputs = Awaited<ReturnType<typeof loadAnalyticsInputs>>;
