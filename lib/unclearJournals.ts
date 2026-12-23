import type { Prisma } from '@/generated/prisma/client';
import { entriesOfShip } from '@/lib/journalWindow';
import { hasRole } from '@/lib/org';
import { prisma } from '@/lib/prisma';
import type { HoursChecks } from '@/lib/services/attentionHours';
import type { CountedShip } from '@/lib/shipOverlap';
import { awaitingReviewStatuses, isAwaitingReview } from '@/lib/submission-status';

const oldShipLimit = 500;

export type UnclearJournal = {
	projectId: string;
	title: string;
	userId: string;
	makerSlackId: string | null;
	entries: number;
	since: string;
};

const shipSelect = {
	id: true,
	userId: true,
	projectId: true,
	createdAt: true,
	status: true,
	creditsAwarded: true,
	reshipBaselineHours: true,
	countedShipIds: true,
	hackatimeHours: true,
	ariApprovedHours: true
} satisfies Record<keyof CountedShip | 'userId' | 'projectId', true>;

// only a ship from before the ids were stored can leave an entry unclear
const oldShipWhere = {
	reshipBaselineHours: { not: null },
	countedShipIds: { isEmpty: true },
	user: { is: { bannedAt: null } },
	project: {
		is: {
			track: 'hardware',
			deletedAt: null,
			permanentlyRejectedAt: null,
			OR: [{ journalUrl: null }, { journalUrl: '' }]
		}
	}
} satisfies Prisma.SubmissionWhereInput;

async function findUnclearJournals(): Promise<UnclearJournal[]> {
	const oldShips = await prisma.submission.findMany({
		where: oldShipWhere,
		orderBy: { createdAt: 'desc' },
		take: oldShipLimit,
		select: {
			userId: true,
			projectId: true,
			user: { select: { slackId: true } },
			project: { select: { title: true, members: { select: { userId: true } } } }
		}
	});
	if (oldShips.length === 0) return [];
	const ofThese = {
		userId: { in: [...new Set(oldShips.map((ship) => ship.userId))] },
		projectId: { in: [...new Set(oldShips.flatMap((ship) => ship.projectId ?? []))] }
	};
	const [ships, entries] = await Promise.all([
		prisma.submission.findMany({ where: ofThese, select: shipSelect }),
		prisma.journalEntry.findMany({
			where: ofThese,
			select: {
				userId: true,
				projectId: true,
				createdAt: true,
				unrecordedSeconds: true,
				lapses: { select: { durationSeconds: true } }
			}
		})
	]);

	const found = new Map<string, UnclearJournal>();
	for (const { userId, projectId, user, project } of oldShips) {
		if (!projectId || !project?.members.some((member) => member.userId === userId)) continue;
		const isTheirs = (row: { userId: string; projectId: string | null }) =>
			row.userId === userId && row.projectId === projectId;
		const ownShips = ships.filter(isTheirs);
		// a waiting ship is on the review and hold lists already
		if (ownShips.some((ship) => isAwaitingReview(ship.status))) continue;
		const { unclear } = entriesOfShip(entries.filter(isTheirs), ownShips, null);
		if (unclear.length === 0) continue;
		found.set(`${userId} ${projectId}`, {
			projectId,
			title: project.title,
			userId,
			makerSlackId: user.slackId,
			entries: unclear.length,
			since: new Date(Math.min(...unclear.map((entry) => +entry.createdAt))).toISOString()
		});
	}
	return [...found.values()].sort((first, second) => first.since.localeCompare(second.since));
}

export async function loadUnclearJournals(actor: {
	role: Parameters<typeof hasRole>[0];
}): Promise<UnclearJournal[]> {
	return hasRole(actor.role, 'ADMIN') ? findUnclearJournals() : [];
}

// numbers and dates only: this goes into the shared attention cache
export async function countHoursChecks(): Promise<HoursChecks> {
	const [held, unclear] = await Promise.all([
		prisma.submission.aggregate({
			where: { hoursCheckAt: { not: null }, status: { in: [...awaitingReviewStatuses] } },
			_count: true,
			_min: { hoursCheckAt: true }
		}),
		findUnclearJournals()
	]);
	return {
		heldShips: { count: held._count, since: held._min.hoursCheckAt?.toISOString() ?? null },
		unclearJournals: { count: unclear.length, since: unclear[0]?.since ?? null }
	};
}
