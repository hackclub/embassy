import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';

export const presentCookie = 'embassyPresent2026';

const holidayStart = new Date('2026-12-24T00:00:00Z');
const holidayEnd = new Date('2027-01-07T00:00:00Z');

// what is in the box, or null when there is none to open
export async function loadPresent(userId: string, now: Date): Promise<{ freezes: number } | null> {
	if (now < holidayStart || now >= holidayEnd) return null;
	try {
		if ((await cookies()).has(presentCookie)) return null;
		const grants = await prisma.streakFreezeGrant.aggregate({
			where: { userId, createdAt: { gte: holidayStart, lt: holidayEnd } },
			_sum: { count: true }
		});
		return { freezes: Math.max(0, grants._sum.count ?? 0) };
	} catch {
		// a present is never worth a broken homepage
		return null;
	}
}
