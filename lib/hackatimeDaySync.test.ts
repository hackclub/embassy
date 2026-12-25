import { describe, expect, it, mock } from 'bun:test';

const writes: unknown[][] = [];
let stored: { day: string; hackatimeUid: string; settled: boolean }[] = [];
mock.module('pg', () => ({
	Pool: class {
		async query(text: string, params: unknown[] = []) {
			if (text.startsWith('INSERT')) writes.push(params);
			return { rows: text.includes('"settled"') ? stored : [] };
		}
		async end() {}
	}
}));
mock.module('./hackatime', () => ({
	getLinkedAccount: async () => ({ hackatimeUid: 'uid', accessToken: 'token' }),
	fetchClaimedDaySeconds: async () => 7200
}));

const { syncUserHackatimeDays } = await import('./hackatime-days');

describe('a sync that was away for days', () => {
	it('rereads a day it last saw before that day ended', async () => {
		const day = (name: string, settled: boolean) => ({ day: name, hackatimeUid: 'uid', settled });
		stored = [
			day('2026-12-20', true),
			day('2026-12-21', false),
			day('2026-12-22', true),
			day('2026-12-23', false)
		];
		await syncUserHackatimeDays('maker', {
			since: '2026-12-20',
			now: new Date('2026-12-23T12:00:00.000Z')
		});
		expect(writes.map((params) => params[3])).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
		// only the late reread is kept from lowering what is stored
		expect(writes.map((params) => params[6])).toEqual([true, false, false]);
		expect(writes[0]?.[5]).toBe('2026-12-23T12:00:00.000Z');
	});
});
