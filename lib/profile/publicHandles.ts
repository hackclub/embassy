import { prisma } from '../prisma';

export async function publicHandles(userIds: string[]): Promise<Map<string, string>> {
	if (userIds.length === 0) return new Map();
	const rows = await prisma.makerProfile.findMany({
		where: {
			userId: { in: userIds },
			isPublic: true,
			hiddenByStaffAt: null,
			user: { is: { bannedAt: null } }
		},
		select: { userId: true, username: true }
	});
	return new Map(rows.map((row) => [row.userId, row.username]));
}
