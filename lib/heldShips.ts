import { hasRole } from '@/lib/org';
import { prisma } from '@/lib/prisma';
import type { HeldShip } from '@/lib/heldShipTypes';
import { mostPayableHours, readHoursHold } from '@/lib/hoursHold';
import { awaitingReviewStatuses } from '@/lib/submission-status';

const heldShipLimit = 50;

export async function loadHeldShips(actor: {
	role: Parameters<typeof hasRole>[0];
}): Promise<HeldShip[]> {
	if (!hasRole(actor.role, 'ADMIN')) return [];
	const rows = await prisma.submission.findMany({
		where: { hoursCheckAt: { not: null }, status: { in: [...awaitingReviewStatuses] } },
		orderBy: { hoursCheckAt: 'asc' },
		take: heldShipLimit,
		select: {
			id: true,
			projectId: true,
			title: true,
			createdAt: true,
			hoursHold: true,
			user: { select: { slackId: true } }
		}
	});
	const held = rows.flatMap((row) => {
		const hold = readHoursHold(row.hoursHold);
		return hold ? [{ row, hold }] : [];
	});
	const otherIds = held.flatMap(({ hold }) => hold.ships.map((ship) => ship.id));
	const others = await prisma.submission.findMany({
		where: { id: { in: otherIds } },
		select: { id: true, status: true }
	});
	const statusOf = new Map(others.map((other) => [other.id, other.status]));
	return held.map(({ row, hold }) => ({
		submissionId: row.id,
		projectId: row.projectId,
		title: row.title,
		shippedAt: row.createdAt.toISOString(),
		makerSlackId: row.user.slackId,
		reason: hold.reason,
		others: hold.ships.map((ship) => ({
			...ship,
			status: statusOf.get(ship.id) ?? 'DELETED',
			// ships are only ever compared with the same maker's
			makerSlackId: row.user.slackId
		})),
		paidHours: hold.paidHours,
		typedHours: hold.typedHours,
		suggestedHours: hold.suggestedHours,
		ownHours: hold.ownHours ?? null,
		mostHours: mostPayableHours(hold),
		approvedHours: hold.approvedHours ?? null,
		lookupNote: null,
		canPay: mostPayableHours(hold) !== null
	}));
}
