import { describe, expect, it, mock } from 'bun:test';

const profiles = [
	{ userId: 'u1', username: 'open', isPublic: true, hiddenByStaffAt: null, bannedAt: null },
	{ userId: 'u2', username: 'private', isPublic: false, hiddenByStaffAt: null, bannedAt: null },
	{ userId: 'u3', username: 'hidden', isPublic: true, hiddenByStaffAt: new Date(), bannedAt: null },
	{ userId: 'u4', username: 'banned', isPublic: true, hiddenByStaffAt: null, bannedAt: new Date() }
];

type Where = {
	userId: { in: string[] };
	isPublic: boolean;
	hiddenByStaffAt: null;
	user: { is: { bannedAt: null } };
};
let queries = 0;

mock.module('../prisma', () => ({
	prisma: {
		makerProfile: {
			findMany: async ({ where }: { where: Where }) => {
				queries++;
				return profiles.filter(
					(row) =>
						where.userId.in.includes(row.userId) &&
						row.isPublic === where.isPublic &&
						row.hiddenByStaffAt === where.hiddenByStaffAt &&
						row.bannedAt === where.user.is.bannedAt
				);
			}
		}
	}
}));

const { publicHandles } = await import('./publicHandles');

describe('publicHandles', () => {
	it('names only public pages of makers neither hidden by staff nor banned', async () => {
		const handles = await publicHandles(['u1', 'u2', 'u3', 'u4', 'nobody']);
		expect([...handles]).toEqual([['u1', 'open']]);
	});

	it('asks nothing for nobody', async () => {
		queries = 0;
		expect((await publicHandles([])).size).toBe(0);
		expect(queries).toBe(0);
	});
});
