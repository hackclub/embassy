import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

type StoredUser = { email: string | null; createdAt: Date };
type SentRecord = { fields: Record<string, string> };

let users: StoredUser[];
let pages: string[][];
let sent: SentRecord[][];
let lockResult: string | null;
let userQuery: unknown;
const realFetch = globalThis.fetch;

mock.module('@/lib/prisma', () => ({
	prisma: {
		user: {
			findMany: async (query: unknown) => {
				userQuery = query;
				return users;
			}
		}
	}
}));
mock.module('@/lib/redis', () => ({ redis: { set: async () => lockResult } }));

const { syncSignups } = await import('./signupSync');

const signedUpAt = new Date('2026-11-01T12:00:00Z');

beforeEach(() => {
	users = [];
	pages = [[]];
	sent = [];
	lockResult = 'OK';
	userQuery = null;
	process.env.SIGNUPS_TABLE_ID = 'tblSignups';
	process.env.UNIFIED_AIRTABLE_API_KEY = 'test-key';
	process.env.UNIFIED_AIRTABLE_BASE_ID = 'appTest';
	globalThis.fetch = (async (input: string, init?: RequestInit) => {
		if (init?.method === 'PATCH') {
			const body = JSON.parse(String(init.body)) as {
				performUpsert: unknown;
				records: SentRecord[];
			};
			expect(body.performUpsert).toEqual({ fieldsToMergeOn: ['Email'] });
			sent.push(body.records);
			return Response.json({ records: [] });
		}
		const page = Number(new URL(input).searchParams.get('offset') ?? 0);
		return Response.json({
			records: (pages[page] ?? []).map((email) => ({ fields: { Email: email } })),
			...(page + 1 < pages.length ? { offset: String(page + 1) } : {})
		});
	}) as unknown as typeof fetch;
});

afterAll(() => {
	globalThis.fetch = realFetch;
});

describe('signup sync', () => {
	test('sends only signups that are not in the table yet', async () => {
		pages = [['One@example.test'], ['two@example.test']];
		users = ['one@example.test', 'two@example.test', 'New@example.test'].map((email) => ({
			email,
			createdAt: signedUpAt
		}));
		expect(await syncSignups()).toBe(1);
		expect(sent).toEqual([
			[
				{
					fields: {
						Email: 'new@example.test',
						'Loops - embassySignUpAt': '2026-11-01T12:00:00.000Z'
					}
				}
			]
		]);
	});

	test('leaves out banned people', async () => {
		await syncSignups();
		expect(userQuery).toMatchObject({ where: { bannedAt: null } });
	});

	test('sends in batches of ten and stops at the cap', async () => {
		users = Array.from({ length: 512 }, (_, index) => ({
			email: `maker${index}@example.test`,
			createdAt: signedUpAt
		}));
		expect(await syncSignups()).toBe(500);
		expect(sent).toHaveLength(50);
		expect(sent.every((records) => records.length === 10)).toBe(true);
	});

	test('does nothing while another replica holds the lock', async () => {
		lockResult = null;
		users = [{ email: 'new@example.test', createdAt: signedUpAt }];
		expect(await syncSignups()).toBe(0);
		expect(sent).toEqual([]);
	});

	test('is off without a table id', async () => {
		delete process.env.SIGNUPS_TABLE_ID;
		users = [{ email: 'new@example.test', createdAt: signedUpAt }];
		expect(await syncSignups()).toBe(0);
		expect(userQuery).toBeNull();
	});
});
