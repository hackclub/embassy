import { beforeEach, describe, expect, it, mock } from 'bun:test';

const ship = (username: string, hiddenBy: string[] = []) => ({
	project: {
		title: `${username}'s ship`,
		userId: `id-${username}`,
		profileHiddenBy: hiddenBy.map((userId) => ({ userId })),
		user: { makerProfile: { username, accent: 'nonsense', banner: 'stars' } }
	}
});

let following = 0;
let ships: ReturnType<typeof ship>[] = [];
let asked: { where: unknown; orderBy: unknown; take: number }[] = [];

mock.module('../prisma', () => ({
	prisma: {
		makerFollow: { count: async () => following },
		submission: {
			findMany: async (args: (typeof asked)[number]) => {
				asked.push(args);
				return ships;
			}
		}
	}
}));

const { suggestedMakers } = await import('./suggestedMakers');

beforeEach(() => {
	following = 0;
	ships = [];
	asked = [];
});

describe('suggestedMakers', () => {
	it('asks only for public makers the viewer does not follow, newest ship first', async () => {
		await suggestedMakers('viewer');
		expect(asked).toHaveLength(1);
		expect(asked[0]!.orderBy).toEqual({ createdAt: 'desc' });
		expect(asked[0]!.take).toBe(200);
		expect(asked[0]!.where).toEqual({
			status: { in: ['SUBMITTED', 'FRAUD_REVIEW', 'ACCEPTED'] },
			project: {
				is: {
					deletedAt: null,
					permanentlyRejectedAt: null,
					user: {
						id: { not: 'viewer' },
						bannedAt: null,
						makerProfile: { is: { isPublic: true, hiddenByStaffAt: null } },
						followers: { none: { followerId: 'viewer' } }
					}
				}
			}
		});
	});

	it('gives six different makers, skipping ships hidden from their page', async () => {
		ships = [
			ship('tucked', ['id-tucked']),
			ship('a'),
			ship('a'),
			ship('b', ['someone']),
			...['c', 'd', 'e', 'f', 'g'].map((name) => ship(name))
		];
		const makers = await suggestedMakers('viewer');
		expect(makers.map((maker) => maker.username)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
		// exactly what the browser gets: no user id
		expect(makers[0]).toEqual({
			username: 'a',
			accent: 'violet',
			banner: 'stars',
			ship: "a's ship"
		});
	});

	it('stops suggesting once three makers are followed', async () => {
		following = 3;
		ships = [ship('a')];
		expect(await suggestedMakers('viewer')).toEqual([]);
		expect(asked).toHaveLength(0);
	});
});
