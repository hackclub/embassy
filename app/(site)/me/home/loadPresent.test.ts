import { beforeEach, describe, expect, it, mock } from 'bun:test';

let total: number | null = 3;
let broken = false;
let opened = false;
const aggregate = mock(async () => {
	if (broken) throw new Error('down');
	return { _sum: { count: total } };
});

mock.module('@/lib/prisma', () => ({ prisma: { streakFreezeGrant: { aggregate } } }));
mock.module('next/headers', () => ({ cookies: async () => ({ has: () => opened }) }));

const { loadPresent } = await import('./loadPresent');

const at = (time: string) => loadPresent('u1', new Date(time));

describe('loadPresent', () => {
	beforeEach(() => {
		total = 3;
		broken = false;
		opened = false;
		aggregate.mockClear();
	});

	it('holds the freezes given in the holidays', async () => {
		expect(await at('2026-12-24T00:00:00Z')).toEqual({ freezes: 3 });
		expect(await at('2027-01-06T23:59:59Z')).toEqual({ freezes: 3 });
		expect(aggregate).toHaveBeenCalledWith({
			where: {
				userId: 'u1',
				createdAt: {
					gte: new Date('2026-12-24T00:00:00Z'),
					lt: new Date('2027-01-07T00:00:00Z')
				}
			},
			_sum: { count: true }
		});
	});

	it('is there without freezes too', async () => {
		total = null;
		expect(await at('2026-12-25T12:00:00Z')).toEqual({ freezes: 0 });
	});

	it('is gone outside the holidays and once opened, without asking', async () => {
		expect(await at('2026-12-23T23:59:59Z')).toBeNull();
		expect(await at('2027-01-07T00:00:00Z')).toBeNull();
		opened = true;
		expect(await at('2026-12-25T12:00:00Z')).toBeNull();
		expect(aggregate).not.toHaveBeenCalled();
	});

	it('is left out when the lookup fails', async () => {
		broken = true;
		expect(await at('2026-12-25T12:00:00Z')).toBeNull();
	});
});
