import { beforeEach, describe, expect, it, mock } from 'bun:test';

interface FakeUser {
	bannedAt: Date | null;
	creditsBalance: number;
}

const users = new Map<string, FakeUser>();
const grantKeys = new Set<string>();
const ledger: {
	userId: string;
	amount: number;
	type: string;
	description: string | null;
}[] = [];
const audits: Record<string, unknown>[] = [];

const tx = {
	user: {
		findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
		update: async ({
			where,
			data
		}: {
			where: { id: string };
			data: { creditsBalance: { increment: number } };
		}) => {
			const user = users.get(where.id);
			if (!user) throw new Error('missing');
			user.creditsBalance += data.creditsBalance.increment;
			return { creditsBalance: user.creditsBalance };
		}
	},
	stampGrant: {
		create: async ({ data }: { data: { messageKey: string } }) => {
			if (grantKeys.has(data.messageKey)) {
				throw Object.assign(new Error('unique'), { code: 'P2002' });
			}
			grantKeys.add(data.messageKey);
		}
	},
	creditTransaction: {
		create: async ({ data }: { data: (typeof ledger)[number] }) => {
			ledger.push(data);
			return { id: `tx${ledger.length}` };
		}
	}
};

const db = {
	...tx,
	$transaction: async (run: (client: typeof tx) => Promise<unknown>) => {
		const snapshot = new Map([...users].map(([id, user]) => [id, { ...user }]));
		const keys = new Set(grantKeys);
		const ledgerSize = ledger.length;
		const auditSize = audits.length;
		try {
			return await run(tx);
		} catch (error) {
			users.clear();
			for (const [id, user] of snapshot) users.set(id, user);
			grantKeys.clear();
			for (const key of keys) grantKeys.add(key);
			ledger.length = ledgerSize;
			audits.length = auditSize;
			throw error;
		}
	}
};

mock.module('@/lib/prisma', () => ({ prisma: db }));
mock.module('@/lib/audit', () => ({
	auditLog: async (entry: Record<string, unknown>) => {
		audits.push(entry);
	}
}));

const { grantStamps } = await import('./stamp-grant.service');

const input = {
	userId: 'u1',
	amount: 3,
	messageKey: 'C1:1.2',
	grantedByUserId: 'boss',
	grantedBySlackId: 'UBOSS'
};

beforeEach(() => {
	users.clear();
	grantKeys.clear();
	ledger.length = 0;
	audits.length = 0;
	users.set('u1', { bannedAt: null, creditsBalance: 5 });
});

describe('grantStamps', () => {
	it('writes one ledger entry, bumps the balance and audits the granter', async () => {
		expect(await grantStamps(input)).toEqual({
			ok: true,
			duplicate: false,
			balance: 8
		});
		expect(ledger).toEqual([
			{
				userId: 'u1',
				amount: 3,
				type: 'ADJUSTED',
				description: 'boss: Slack stamp grant'
			}
		]);
		expect(audits).toHaveLength(1);
		expect(audits[0]).toMatchObject({
			actor: 'boss',
			action: 'CREDITS_ADJUSTED',
			entityId: 'u1'
		});
	});

	it('never pays twice for the same message', async () => {
		await grantStamps(input);
		expect(await grantStamps(input)).toEqual({
			ok: true,
			duplicate: true,
			balance: 8
		});
		expect(ledger).toHaveLength(1);
		expect(users.get('u1')?.creditsBalance).toBe(8);
	});

	it('refuses a banned account without moving anything', async () => {
		users.set('u1', { bannedAt: new Date(), creditsBalance: 5 });
		const result = await grantStamps(input);
		expect(result.ok).toBe(false);
		expect(ledger).toHaveLength(0);
		expect(users.get('u1')?.creditsBalance).toBe(5);
	});

	it('refuses a missing account and a non positive amount', async () => {
		expect((await grantStamps({ ...input, userId: 'ghost' })).ok).toBe(false);
		expect((await grantStamps({ ...input, amount: 0 })).ok).toBe(false);
		expect(ledger).toHaveLength(0);
	});
});
