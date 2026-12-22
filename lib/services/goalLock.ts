import type { Prisma } from '@/generated/prisma/client';
import { dayKeyUTC } from '@/lib/daily-streak';

// a missed goal keeps its item locked until an admin takes it out or opens it again
export function lockWhere(now: Date) {
	return {
		locksItem: true,
		canceledAt: null,
		reachedAt: null,
		startsOn: { lte: new Date(`${dayKeyUTC(now)}T00:00:00.000Z`) }
	};
}

export async function isItemLocked(
	tx: Pick<Prisma.TransactionClient, 'communityGoal'>,
	itemId: string,
	now: Date = new Date()
): Promise<boolean> {
	return (await tx.communityGoal.count({ where: { ...lockWhere(now), itemId } })) > 0;
}
