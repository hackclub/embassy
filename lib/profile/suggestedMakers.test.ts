import { beforeEach, describe, expect, it, mock } from 'bun:test';

const ship = (username: string, hiddenBy: string[] = []) => ({
	project: {
		title: `${username}'s ship`,
		userId: `id-${username}`,
		profileHiddenBy: hiddenBy.map((userId) => ({ userId })),
		user: { makerProfile: { username, accent: 'nonsense', banner: 'stars' } }
	}
});

let ships: ReturnType<typeof ship>[] = [];
let asked: { where: unknown; orderBy: unknown; take: number }[] = [];

mock.module('../prisma', () => ({
	prisma: {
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

	it('gives three different makers, skipping ships hidden from their page', async () => {
		ships = [
			ship('tucked', ['id-tucked']),
			ship('a'),
			ship('a'),
			ship('b', ['someone']),
			...['c', 'd', 'e', 'f', 'g'].map((name) => ship(name))
		];
		const makers = await suggestedMakers('viewer');
		const names = makers.map((maker) => maker.username);
		expect(new Set(names).size).toBe(3);
		expect(['a', 'b', 'c', 'd', 'e', 'f', 'g']).toEqual(expect.arrayContaining(names));
	});

	it('changes the makers between loads and shows each of them sooner or later', async () => {
		ships = ['a', 'b', 'c', 'd', 'e'].map((name) => ship(name));
		const seen = new Set<string>();
		for (let load = 0; load < 200; load += 1) {
			for (const maker of await suggestedMakers('viewer')) seen.add(maker.username);
		}
		expect([...seen].sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
	});

	it('gives the browser no user id', async () => {
		ships = [ship('a')];
		expect((await suggestedMakers('viewer'))[0]).toEqual({
			username: 'a',
			accent: 'violet',
			banner: 'stars',
			ship: "a's ship"
		});
	});
});
