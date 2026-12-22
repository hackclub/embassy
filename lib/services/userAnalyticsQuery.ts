import { prisma } from "@/lib/prisma";
import { addDays, lastDayKeys, startOfDay } from "@/lib/analytics";
import { lastMonthKeys } from "@/lib/userCohorts";

export const cohortMonths = 6;
export const activityWindowDays = 14;

export function userAnalyticsWindow(now = new Date()) {
	return {
		months: lastMonthKeys(cohortMonths, now),
		cohortStart: new Date(
			Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (cohortMonths - 1), 1)
		),
		activityCutoff: lastDayKeys(activityWindowDays, now)[0] ?? "",
		streakWindowStart: startOfDay(addDays(now, -30))
	};
}

export async function loadUserAnalyticsInputs(now = new Date()) {
	const window = userAnalyticsWindow(now);
	const { cohortStart, activityCutoff, streakWindowStart } = window;

	const [
		participants,
		roleCounts,
		slackLinked,
		channelJoined,
		dmsOff,
		unreachable,
		creditTotals,
		creditHolders,
		creditBuckets,
		stamps,
		frozenUsers,
		celebrations,
		cohortUsers,
		loggedUserIds,
		submittedUserIds
	] = await Promise.all([
		prisma.user.count({ where: { role: "PARTICIPANT" } }),
		prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
		prisma.user.count({ where: { slackId: { not: null } } }),
		prisma.user.count({ where: { slackChannelJoinedAt: { not: null } } }),
		prisma.user.count({ where: { slackDmConsent: "DENIED" } }),
		prisma.user.count({ where: { slackUnreachableAt: { not: null } } }),
		prisma.user.aggregate({ _sum: { creditsBalance: true } }),
		prisma.user.count({ where: { creditsBalance: { gt: 0 } } }),
		Promise.all([
			prisma.user.count({ where: { creditsBalance: 0 } }),
			prisma.user.count({
				where: { creditsBalance: { gte: 1, lte: 99 } }
			}),
			prisma.user.count({
				where: { creditsBalance: { gte: 100, lte: 499 } }
			}),
			prisma.user.count({
				where: { creditsBalance: { gte: 500, lte: 1999 } }
			}),
			prisma.user.count({ where: { creditsBalance: { gte: 2000 } } })
		]),
		prisma.userStamps.aggregate({
			_sum: { balance: true },
			_count: { _all: true }
		}),
		prisma.streakFreeze.findMany({
			distinct: ["userId"],
			select: { userId: true }
		}),
		prisma.slackShoutout.count({
			where: { kind: "STREAK", createdAt: { gte: streakWindowStart } }
		}),
		prisma.user.findMany({
			where: { createdAt: { gte: cohortStart } },
			select: { id: true, createdAt: true }
		}),
		prisma.hackatimeDay.findMany({
			where: { day: { gte: activityCutoff } },
			distinct: ["userId"],
			select: { userId: true }
		}),
		prisma.submission.findMany({
			distinct: ["userId"],
			select: { userId: true }
		})
	]);

	return {
		window,
		participants,
		roleCounts,
		slackLinked,
		channelJoined,
		dmsOff,
		unreachable,
		creditTotals,
		creditHolders,
		creditBuckets,
		stamps,
		frozenUsers,
		celebrations,
		cohortUsers,
		loggedUserIds,
		submittedUserIds
	};
}

export type UserAnalyticsInputs = Awaited<
	ReturnType<typeof loadUserAnalyticsInputs>
>;
