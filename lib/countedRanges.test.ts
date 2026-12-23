import { expect, mock, test } from 'bun:test';

const beats: Record<string, string[]> = {
	game: ['2026-07-15', '2026-09-20'],
	site: ['2026-07-15', '2026-09-10', '2026-09-20'],
	idle: ['2026-07-15']
};
mock.module('@/lib/hackatime', () => ({
	getLinkedAccount: async () => null,
	readTrackedTime: null,
	fetchProjectDateRanges: async (_token: string, _uid: string, names: string[], start: string) => ({
		ok: true,
		ranges: new Map(
			names.map((name) => {
				const days = beats[name]!.filter((day) => day >= start);
				return [name, { first: `${days[0]}T10:00:00Z`, last: `${days.at(-1)}T10:00:00Z` }];
			})
		)
	})
}));
mock.module('@/lib/prisma', () => ({
	prisma: {
		project: { findUnique: async () => ({ githubUrl: null }) },
		submission: {
			findMany: async () => [
				{
					createdAt: new Date('2026-09-01T12:00:00Z'),
					hackatimeSourceUid: 'uid',
					hackatimeSourceProjects: ['game'],
					hackatimeHours: 5,
					ariApprovedHours: 5
				}
			]
		}
	}
}));
const { fetchCountedRanges } = await import('@/lib/countedRanges');

const ship = { userId: 'maker', projectId: 'p1', createdAt: new Date('2026-09-25T00:00:00Z') };
const names = ['game', 'site', 'idle'];

test('an added project is dated from the day it counts from', async () => {
	const counted = await fetchCountedRanges('token', 'uid', names, '2026-07-10', {
		...ship,
		reshipBaselineHours: 5
	});
	if (!counted.result.ok) throw new Error(counted.result.error);
	expect(counted.names).toEqual(['game', 'site']);
	expect(counted.result.ranges.get('game')?.first).toStartWith('2026-07-15');
	expect(counted.result.ranges.get('site')?.first).toStartWith('2026-09-10');
});

test('a first ship is dated as before', async () => {
	const counted = await fetchCountedRanges('token', 'uid', names, '2026-07-10', {
		...ship,
		reshipBaselineHours: null
	});
	if (!counted.result.ok) throw new Error(counted.result.error);
	expect(counted.names).toEqual(names);
	expect(counted.result.ranges.get('site')?.first).toStartWith('2026-07-15');
});
