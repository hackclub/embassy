import { beforeEach, describe, expect, mock, test } from 'bun:test';

type Goal = Record<string, unknown> & { id: string };

const ranks: Record<string, number> = { PARTICIPANT: 0, ORGANIZER: 1, ADMIN: 2, SUPERADMIN: 3 };
let role = 'ADMIN';
let goals: Goal[] = [];

mock.module('next/navigation', () => ({ redirect: () => undefined }));
mock.module('@/lib/org', () => ({
	getCurrentUserWithRole: async () => ({ id: 'admin-1', role }),
	hasRole: (actual: string, needed: string) => ranks[actual]! >= ranks[needed]!,
	hasPIIAccess: () => false
}));
const auditLog = mock(async () => undefined);
mock.module('@/lib/audit', () => ({ auditLog }));
const updateShopItem = mock(async () => undefined);
mock.module('@/lib/services/shop-admin.service', () => ({
	updateShopItem,
	ShopAdminError: class extends Error {}
}));

const isOpenRow = (row: Goal) =>
	!row.canceledAt && !row.reachedAt && (row.endsOn as Date) >= new Date(Date.now() - 86_400_000);

const fakePrisma = {
	$queryRaw: async () => [{ seconds: BigInt(0) }],
	$executeRaw: mock(async () => 1),
	// runs one at a time, like the advisory lock does
	$transaction: (run: (tx: unknown) => Promise<unknown>) => {
		const result = queue.then(() => run(fakePrisma));
		queue = result.catch(() => undefined);
		return result;
	},
	shopItem: { findUnique: async () => ({ isActive: true }) },
	communityGoal: {
		findMany: async () => goals.map((row) => ({ ...row })),
		findUnique: async (args: { where: { id: string } }) =>
			goals.find((row) => row.id === args.where.id) ?? null,
		findFirst: async () => goals.find(isOpenRow) ?? null,
		create: async (args: { data: Record<string, unknown> }) => {
			const row = { id: `goal-${goals.length + 1}`, ...args.data } as Goal;
			goals.push(row);
			return row;
		},
		updateMany: async (args: { where: { id: string }; data: object }) => {
			const row = goals.find((goal) => goal.id === args.where.id);
			if (!row || !isOpenRow(row)) return { count: 0 };
			Object.assign(row, args.data);
			return { count: 1 };
		}
	}
};
let queue: Promise<unknown> = Promise.resolve();
mock.module('@/lib/prisma', () => ({ prisma: fakePrisma }));

const actions = await import('./communityGoals');

const today = new Date().toISOString().slice(0, 10);

function form(fields: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
}

const newGoal = (overrides: Record<string, string> = {}) =>
	form({
		title: 'Save the snacks',
		itemId: 'item-1',
		targetHours: '500',
		startsOn: today,
		lengthDays: '7',
		...overrides
	});

const missed = (): Goal => ({
	id: 'old',
	title: 'Old',
	itemId: 'item-1',
	item: { name: 'Snacks', imageUrl: null, isActive: true },
	targetHours: 1,
	startsOn: new Date('2020-01-01'),
	endsOn: new Date('2020-01-07'),
	canceledAt: null,
	reachedAt: null
});

beforeEach(() => {
	role = 'ADMIN';
	goals = [];
	auditLog.mockClear();
	updateShopItem.mockClear();
});

describe('community goal actions', () => {
	test('refuses someone who is not an admin', async () => {
		role = 'ORGANIZER';
		goals = [missed()];
		for (const action of [
			actions.createGoalAction,
			actions.updateGoalAction,
			actions.cancelGoalAction,
			actions.takeGoalItemOutOfShopAction,
			actions.openGoalItemAgainAction
		]) {
			expect((await action(undefined, newGoal({ id: 'old' })))?.error).toContain('Only admins');
		}
		expect(updateShopItem).not.toHaveBeenCalled();
		expect(goals).toHaveLength(1);
	});

	test('rejects bad input', async () => {
		const badFields: Record<string, string>[] = [
			{ title: ' ' },
			{ targetHours: '0' },
			{ targetHours: '1.5' },
			{ targetShippedHours: '0' },
			{ targetShippedHours: '2.5' },
			{ startsOn: '2027-02-30' },
			{ startsOn: '2020-01-01' },
			{ lengthDays: '0' },
			{ itemId: '' }
		];
		for (const bad of badFields) {
			expect((await actions.createGoalAction(undefined, newGoal(bad)))?.error).toBeTruthy();
		}
		expect(goals).toHaveLength(0);
	});

	test('makes a goal without a shop item, which can never lock one', async () => {
		const result = await actions.createGoalAction(
			undefined,
			newGoal({ itemId: 'none', locksItem: 'on', title: 'Keep Embassy open' })
		);
		expect(result?.ok).toBeTruthy();
		expect(goals[0]).toMatchObject({ itemId: null, locksItem: false, targetHours: 500 });

		await actions.updateGoalAction(
			undefined,
			form({
				id: goals[0]!.id,
				title: 'Keep Embassy open',
				targetHours: '800',
				endsOn: today,
				locksItem: 'on'
			})
		);
		expect(goals[0]).toMatchObject({ locksItem: false, targetHours: 800 });
	});

	test('keeps shipped hours optional', async () => {
		await actions.createGoalAction(undefined, newGoal({ targetShippedHours: '' }));
		expect(goals[0]?.targetShippedHours).toBeNull();
		goals = [];
		await actions.createGoalAction(undefined, newGoal({ targetShippedHours: '300' }));
		expect(goals[0]?.targetShippedHours).toBe(300);
	});

	test('allows only one open goal when two admins save at once', async () => {
		const results = await Promise.all([
			actions.createGoalAction(undefined, newGoal()),
			actions.createGoalAction(undefined, newGoal())
		]);
		expect(results.filter((result) => result?.ok)).toHaveLength(1);
		expect(goals).toHaveLength(1);
		expect(auditLog).toHaveBeenCalledTimes(1);
	});

	test('a missed goal leaves the item alone until the button is pressed', async () => {
		goals = [missed()];
		const { getMakerGoal } = await import('@/lib/services/communityGoal.service');
		await getMakerGoal('maker-1');
		expect(updateShopItem).not.toHaveBeenCalled();

		const result = await actions.takeGoalItemOutOfShopAction(undefined, form({ id: 'old' }));
		expect(result?.ok).toBeTruthy();
		expect(updateShopItem).toHaveBeenCalledWith({ id: 'admin-1', role: 'ADMIN' }, 'item-1', {
			isActive: false
		});
		expect(auditLog).toHaveBeenCalledTimes(1);
	});

	test('locks the item unless the box is unticked', async () => {
		await actions.createGoalAction(undefined, newGoal({ locksItem: 'on' }));
		expect(goals[0]?.locksItem).toBe(true);
		goals = [];
		await actions.createGoalAction(undefined, newGoal());
		expect(goals[0]?.locksItem).toBe(false);
	});

	test('does not change a goal that is over', async () => {
		goals = [missed()];
		const result = await actions.cancelGoalAction(undefined, form({ id: 'old' }));
		expect(result?.error).toBeTruthy();
		expect(goals[0]?.canceledAt).toBeNull();
	});
});
