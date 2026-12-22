import { beforeEach, describe, expect, mock, test } from 'bun:test';

const adjust = mock(async () => ({ balance: 5, transactionId: 'entry' }));

mock.module('@/lib/prisma', () => ({
	prisma: {
		user: { findUnique: async () => ({ id: 'target', email: 'target@example.test' }) },
		$transaction: async (run: (tx: unknown) => unknown) => run({})
	}
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));
mock.module('@/lib/services/credits.service', () => ({ adjustCreditsWithEntry: adjust }));

const { adjustUserCredits } = await import('./creditAdjustment.service');
const { MAX_CREDIT_ADJUSTMENT } = await import('@/lib/constants');

function run(actorId: string, amount: number, actorIsSuperadmin = false) {
	return adjustUserCredits({
		actor: { userId: actorId, auditActor: actorId, actorType: 'ADMIN' },
		actorIsSuperadmin,
		targetId: 'target',
		amount,
		reason: 'test'
	});
}

beforeEach(() => adjust.mockClear());

describe('manual credit adjustments', () => {
	test('an admin cannot grant themselves credits, a superadmin can', async () => {
		await expect(run('target', 5)).rejects.toMatchObject({ kind: 'conflict' });
		expect(adjust).not.toHaveBeenCalled();
		await run('target', 5, true);
		expect(adjust).toHaveBeenCalledTimes(1);
	});

	test('the cap applies in both directions', async () => {
		for (const amount of [MAX_CREDIT_ADJUSTMENT + 1, -MAX_CREDIT_ADJUSTMENT - 1, 0]) {
			await expect(run('admin', amount)).rejects.toMatchObject({ kind: 'invalid' });
		}
		expect(adjust).not.toHaveBeenCalled();
	});
});
