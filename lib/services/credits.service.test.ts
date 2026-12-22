import { beforeEach, describe, expect, mock, test } from 'bun:test';

let balance = 0;
let banned = false;
const ledger: { amount: number; type: string }[] = [];

const db = {
	user: {
		updateMany: async ({
			where,
			data
		}: {
			where: { creditsBalance?: { gte: number } };
			data: { creditsBalance: { decrement: number } };
		}) => {
			if (where.creditsBalance && balance < where.creditsBalance.gte) return { count: 0 };
			balance -= data.creditsBalance.decrement;
			return { count: 1 };
		},
		update: async ({ data }: { data: { creditsBalance: { increment: number } } }) => {
			balance += data.creditsBalance.increment;
			return { creditsBalance: balance };
		},
		findUnique: async () => ({ creditsBalance: balance, bannedAt: banned ? new Date() : null }),
		findUniqueOrThrow: async () => ({ creditsBalance: balance })
	},
	creditTransaction: {
		create: async ({ data }: { data: { amount: number; type: string } }) => {
			ledger.push({ amount: data.amount, type: data.type });
			return { id: 'entry' };
		}
	}
};

mock.module('@/lib/prisma', () => ({
	prisma: { ...db, $transaction: async (run: (tx: typeof db) => unknown) => run(db) }
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));

const { addCredits, adjustCredits, spendCredits } = await import('./credits.service');

beforeEach(() => {
	balance = 10;
	banned = false;
	ledger.length = 0;
});

describe('credit ledger', () => {
	test('two purchases at once cannot spend the same credits', async () => {
		const results = await Promise.allSettled([
			spendCredits({ userId: 'maker', amount: 8 }),
			spendCredits({ userId: 'maker', amount: 8 })
		]);
		expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(balance).toBe(2);
		expect(ledger).toEqual([{ amount: -8, type: 'SPENT' }]);
	});

	test('a purchase over the balance is refused without a ledger entry', async () => {
		await expect(spendCredits({ userId: 'maker', amount: 11 })).rejects.toMatchObject({
			code: 'INSUFFICIENT_CREDITS'
		});
		expect(balance).toBe(10);
		expect(ledger).toEqual([]);
	});

	test('a negative amount cannot turn a purchase into a grant or a grant into a debit', async () => {
		await expect(spendCredits({ userId: 'maker', amount: -5 })).rejects.toThrow();
		await expect(addCredits({ userId: 'maker', amount: -5, type: 'REFUNDED' })).rejects.toThrow();
		expect(balance).toBe(10);
	});

	test('a refund goes back to the balance and the ledger', async () => {
		expect(await addCredits({ userId: 'maker', amount: 4, type: 'REFUNDED' })).toBe(14);
		expect(ledger).toEqual([{ amount: 4, type: 'REFUNDED' }]);
	});

	test('a banned maker is not paid', async () => {
		banned = true;
		expect(await addCredits({ userId: 'maker', amount: 4, type: 'EARNED' })).toBe(10);
		expect(balance).toBe(10);
		expect(ledger).toEqual([]);
	});

	test('an admin adjustment may go negative but not be zero or fractional', async () => {
		expect(await adjustCredits('maker', -15)).toBe(-5);
		await expect(adjustCredits('maker', 0)).rejects.toThrow();
		await expect(adjustCredits('maker', 1.5)).rejects.toThrow();
		expect(ledger).toEqual([{ amount: -15, type: 'ADJUSTED' }]);
	});
});
