import { beforeEach, describe, expect, it, mock } from 'bun:test';

let seconds = new Map<string, number>();
let freezes: { id: string; userId: string; day: string; type: string; isAutoApplied: boolean }[] =
	[];
const spendCredits = mock(async () => 0);

const streakFreeze = {
	findMany: async ({ where }: { where: { isAutoApplied?: boolean; type?: string } }) =>
		freezes.filter(
			(row) =>
				(where.isAutoApplied === undefined || row.isAutoApplied === where.isAutoApplied) &&
				(where.type === undefined || row.type === where.type)
		),
	deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
		freezes = freezes.filter((row) => !where.id.in.includes(row.id));
	},
	create: async () => ({})
};
mock.module('@/lib/prisma', () => ({
	prisma: {
		streakFreeze,
		$transaction: async (run: (tx: unknown) => unknown) => run({ streakFreeze })
	}
}));
mock.module('@/lib/hackatime-days', () => ({
	queryUserSecondsByDay: async () => seconds,
	querySecondsByUserDay: async () => new Map([['maker', seconds]])
}));
mock.module('@/lib/services/credits.service', () => ({ spendCredits }));
mock.module('@/lib/audit', () => ({ auditLog: async () => undefined }));

const { applyFreeFreezes, buyStreakFreeze } = await import('./streak-freeze.service');

const now = new Date('2026-12-24T01:00:00.000Z');

beforeEach(() => {
	seconds = new Map();
	freezes = [];
	spendCredits.mockClear();
});

describe('a freeze for a day that already counts', () => {
	it('is not sold', async () => {
		seconds.set('2026-12-24', 3600);
		const result = await buyStreakFreeze('maker', now);
		expect(result.ok).toBe(false);
		expect(spendCredits).not.toHaveBeenCalled();
	});

	it('is still sold while the day is short of an hour', async () => {
		seconds.set('2026-12-24', 3599);
		expect(await buyStreakFreeze('maker', now)).toEqual({ ok: true });
		expect(spendCredits).toHaveBeenCalledTimes(1);
	});

	it('is given back when it was applied before the hour synced', async () => {
		freezes = [
			{ id: 'auto', userId: 'maker', day: '2026-12-23', type: 'free', isAutoApplied: true },
			{ id: 'bought', userId: 'maker', day: '2026-12-22', type: 'purchased', isAutoApplied: false }
		];
		seconds.set('2026-12-23', 3600).set('2026-12-22', 3600);
		await applyFreeFreezes(now);
		expect(freezes.map((row) => row.id)).toEqual(['bought']);
	});
});
