import { beforeEach, describe, expect, it, mock } from 'bun:test';

type FakeUser = { id: string; slackId: string; bannedAt: Date | null; creditsBalance: number };
type FakeDrop = {
	id: string;
	channelId: string;
	amount: number;
	status: string;
	messageTs: string | null;
	claimedAt: Date | null;
	claimedByUserId: string | null;
	claimedBySlackId: string | null;
};

const now = new Date('2026-12-24T12:00:00.000Z');
const users = new Map<string, FakeUser>();
const drops = new Map<string, FakeDrop>();
const grantKeys = new Set<string>();
const ledger: {
	userId: string;
	amount: number;
	type: string;
	description: string | null;
}[] = [];
const audits: Record<string, unknown>[] = [];
let transactionQueue = Promise.resolve();

function restoreMaps() {
	const clonedUsers = new Map(
		[...users].map(([id, user]) => [id, structuredClone(user)] as const),
	);
	const clonedDrops = new Map(
		[...drops].map(([id, drop]) => [id, structuredClone(drop)] as const),
	);
	return () => {
		users.clear();
		for (const [id, user] of clonedUsers) users.set(id, user);
		drops.clear();
		for (const [id, drop] of clonedDrops) drops.set(id, drop);
		grantKeys.clear();
		ledger.length = 0;
		audits.length = 0;
	};
}

const tx = {
	user: {
		findUnique: async ({ where }: { where: { slackId?: string; id?: string } }) => {
			if (where.slackId) {
				return [...users.values()].find((user) => user.slackId === where.slackId) ?? null;
			}
			return [...users.values()].find((user) => user.id === where.id) ?? null;
		},
		update: async ({
			where,
			data,
		}: {
			where: { id: string };
			data: { creditsBalance: { increment: number } };
		}) => {
			const user = [...users.values()].find((candidate) => candidate.id === where.id);
			if (!user) throw new Error('missing user');
			user.creditsBalance += data.creditsBalance.increment;
			return { creditsBalance: user.creditsBalance };
		},
	},
	slackStampDrop: {
		findUnique: async ({ where }: { where: { id: string } }) => drops.get(where.id) ?? null,
		updateMany: async ({
			where,
			data,
		}: {
			where: { id: string; status?: string; claimedAt?: null };
			data: Partial<FakeDrop>;
		}) => {
			const drop = drops.get(where.id);
			if (!drop) return { count: 0 };
			if (where.status !== undefined && drop.status !== where.status) return { count: 0 };
			if (where.claimedAt === null && drop.claimedAt !== null) return { count: 0 };
			Object.assign(drop, data);
			return { count: 1 };
		},
	},
	stampGrant: {
		create: async ({ data }: { data: { messageKey: string } }) => {
			if (grantKeys.has(data.messageKey)) {
				throw Object.assign(new Error('unique'), { code: 'P2002' });
			}
			grantKeys.add(data.messageKey);
		},
	},
	creditTransaction: {
		create: async ({ data }: { data: (typeof ledger)[number] }) => {
			ledger.push(data);
			return { id: `tx${ledger.length}` };
		},
	},
};

const prisma = {
	...tx,
	$transaction: async (run: (client: typeof tx) => Promise<unknown>) => {
		let release: () => void = () => {};
		const previous = transactionQueue;
		transactionQueue = new Promise<void>((resolve) => {
			release = resolve;
		});
		await previous;
		const restore = restoreMaps();
		try {
			return await run(tx);
		} catch (error) {
			restore();
			throw error;
		} finally {
			release();
		}
	},
};

mock.module('@/lib/prisma', () => ({ prisma }));
mock.module('@/lib/audit', () => ({
	auditLog: async (entry: Record<string, unknown>) => {
		audits.push(entry);
	},
}));

const { claimStampDrop } = await import('./slackStampDropClaim.service');

beforeEach(() => {
	users.clear();
	drops.clear();
	grantKeys.clear();
	ledger.length = 0;
	audits.length = 0;
	transactionQueue = Promise.resolve();
	users.set('u1', { id: 'u1', slackId: 'U1', bannedAt: null, creditsBalance: 5 });
	users.set('u2', { id: 'u2', slackId: 'U2', bannedAt: null, creditsBalance: 0 });
	drops.set('drop_1', {
		id: 'drop_1',
		channelId: 'C1',
		amount: 2,
		status: 'SENT',
		messageTs: '111.222',
		claimedAt: null,
		claimedByUserId: null,
		claimedBySlackId: null,
	});
});

describe('claimStampDrop', () => {
	it('awards the drop once and audits the credit', async () => {
		const outcome = await claimStampDrop({
			dropId: 'drop_1',
			slackId: 'U1',
			channelId: 'C1',
			messageTs: '111.222',
			now,
		});
		expect(outcome).toEqual({
			kind: 'claimed',
			dropId: 'drop_1',
			amount: 2,
			balance: 7,
			channelId: 'C1',
			messageTs: '111.222',
			winnerSlackId: 'U1',
		});
		expect(users.get('u1')?.creditsBalance).toBe(7);
		expect(drops.get('drop_1')).toMatchObject({
			claimedByUserId: 'u1',
			claimedBySlackId: 'U1',
			claimedAt: now,
		});
		expect(grantKeys.has('stamp-drop:drop_1')).toBe(true);
		expect(ledger).toEqual([
			{ userId: 'u1', amount: 2, type: 'ADJUSTED', description: 'system: Slack stamp drop' },
		]);
		expect(audits[0]).toMatchObject({
			entityType: 'User',
			entityId: 'u1',
			action: 'CREDITS_ADJUSTED',
			actor: 'system',
			actorType: 'SYSTEM',
			afterValue: {
				amount: 2,
				messageKey: 'stamp-drop:drop_1',
				source: 'slack_stamp_drop',
				dropId: 'drop_1',
			},
		});
	});

	it('lets only the first clicker win when two people click together', async () => {
		const [first, second] = await Promise.all([
			claimStampDrop({ dropId: 'drop_1', slackId: 'U1', now }),
			claimStampDrop({ dropId: 'drop_1', slackId: 'U2', now }),
		]);
		expect(first.kind).toBe('claimed');
		expect(second).toEqual({
			kind: 'alreadyClaimed',
			dropId: 'drop_1',
			amount: 2,
			channelId: 'C1',
			messageTs: '111.222',
			winnerSlackId: 'U1',
		});
		expect(ledger).toHaveLength(1);
		expect(users.get('u1')?.creditsBalance).toBe(7);
		expect(users.get('u2')?.creditsBalance).toBe(0);
	});

	it('does not consume the drop for an unlinked Slack user', async () => {
		expect(await claimStampDrop({ dropId: 'drop_1', slackId: 'U9', now })).toEqual({
			kind: 'unlinked',
			dropId: 'drop_1',
		});
		expect(drops.get('drop_1')?.claimedAt).toBeNull();
		expect(ledger).toHaveLength(0);

		expect((await claimStampDrop({ dropId: 'drop_1', slackId: 'U1', now })).kind).toBe('claimed');
	});

	it('does not consume the drop for a banned linked user', async () => {
		users.set('u2', { id: 'u2', slackId: 'U2', bannedAt: now, creditsBalance: 0 });
		expect(await claimStampDrop({ dropId: 'drop_1', slackId: 'U2', now })).toEqual({
			kind: 'banned',
			dropId: 'drop_1',
		});
		expect(drops.get('drop_1')?.claimedAt).toBeNull();
		expect(users.get('u2')?.creditsBalance).toBe(0);

		expect((await claimStampDrop({ dropId: 'drop_1', slackId: 'U1', now })).kind).toBe('claimed');
	});

	it('rejects a click from another channel or message', async () => {
		expect(
			await claimStampDrop({ dropId: 'drop_1', slackId: 'U1', channelId: 'C2', now }),
		).toEqual({ kind: 'unavailable', dropId: 'drop_1' });
		expect(
			await claimStampDrop({ dropId: 'drop_1', slackId: 'U1', messageTs: '999.000', now }),
		).toEqual({ kind: 'unavailable', dropId: 'drop_1' });
		expect(drops.get('drop_1')?.claimedAt).toBeNull();
	});

	it('rejects a drop that was never posted', async () => {
		drops.set('drop_2', { ...drops.get('drop_1')!, id: 'drop_2', status: 'QUEUED' });
		expect(await claimStampDrop({ dropId: 'drop_2', slackId: 'U1', now })).toEqual({
			kind: 'unavailable',
			dropId: 'drop_2',
		});
	});
});
