import { describe, expect, it, mock } from 'bun:test';

mock.module('@/lib/prisma', () => ({
	prisma: { user: { findMany: async () => [{ id: 'maker', slackId: null }] } }
}));
mock.module('@/lib/hackatime-days', () => ({
	querySecondsByUserDay: async () =>
		new Map([
			[
				'maker',
				new Map([
					['2026-12-21', 3600],
					['2026-12-23', 3600]
				])
			]
		])
}));
mock.module('@/lib/services/streak-freeze.service', () => ({
	freezeDaysByUser: async () => new Map([['maker', new Set(['2026-12-22'])]])
}));
mock.module('@/lib/viewerNames', () => ({
	nameSelectFor: () => ({}),
	slackNamesFor: async () => new Map()
}));

const { getRaffleEntries } = await import('./raffle.service');

describe('raffle tickets', () => {
	it('keep the run that a freeze held open', async () => {
		const entries = await getRaffleEntries(new Date('2026-12-23T12:00:00.000Z'));
		expect(entries[0]?.tickets).toBe(2);
	});
});
