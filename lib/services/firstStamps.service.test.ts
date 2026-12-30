import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';

const person = { userId: 'user1', slackId: 'U1', hackatimeUid: '42', deliveryId: 'delivery1' };
let due: (typeof person)[] = [];
let lookupFails = false;
const paidUsers = new Set<string>();
const paidAccounts = new Set<string>();
const credited: { userId: string; amount: number }[] = [];
const sendDirectDm = mock(async (_input: { slackId: string; message: string }) => ({ ok: true }));

const tx = {
	firstStampsReward: {
		create: async ({ data }: { data: { userId: string; hackatimeUid: string } }) => {
			if (paidUsers.has(data.userId) || paidAccounts.has(data.hackatimeUid)) {
				throw Object.assign(new Error('unique'), { code: 'P2002' });
			}
			paidUsers.add(data.userId);
			paidAccounts.add(data.hackatimeUid);
		}
	}
};

mock.module('@/lib/prisma', () => ({
	prisma: {
		$queryRaw: async () => {
			if (lookupFails) throw new Error('database down');
			return due;
		},
		$transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx)
	}
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => undefined }));
mock.module('@/lib/services/credits.service', () => ({
	adjustCreditsWithEntry: async (userId: string, amount: number) => {
		credited.push({ userId, amount });
	}
}));
mock.module('@/lib/services/slack-direct.service', () => ({ sendDirectDm }));

const { firstStampsAmount, payFirstStamps, payMissedFirstStamps } =
	await import('./firstStamps.service');

beforeEach(() => {
	due = [person];
	lookupFails = false;
	paidUsers.clear();
	paidAccounts.clear();
	credited.length = 0;
	sendDirectDm.mockClear();
	sendDirectDm.mockImplementation(async () => ({ ok: true }));
});

afterAll(() => mock.restore());

describe('first stamps', () => {
	it('pays once when two requests race', async () => {
		const paid = await Promise.all([payFirstStamps('user1'), payFirstStamps('user1')]);
		expect(paid.sort()).toEqual([0, 1]);
		expect(credited).toEqual([{ userId: 'user1', amount: firstStampsAmount }]);
		expect(sendDirectDm).toHaveBeenCalledTimes(1);
	});

	it('pays one hackatime account once across two embassy accounts', async () => {
		due = [person, { ...person, userId: 'user2', slackId: 'U2', deliveryId: 'delivery2' }];
		expect(await payMissedFirstStamps()).toBe(1);
		expect(credited).toHaveLength(1);
	});

	it('keeps the stamps and carries on when the message fails', async () => {
		due = [person, { ...person, userId: 'user2', slackId: 'U2', hackatimeUid: '43' }];
		sendDirectDm.mockImplementation(async () => {
			throw new Error('slack down');
		});
		expect(await payMissedFirstStamps()).toBe(2);
	});

	it('never throws at the person making a project', async () => {
		lookupFails = true;
		expect(await payFirstStamps('user1')).toBe(0);
	});
});
