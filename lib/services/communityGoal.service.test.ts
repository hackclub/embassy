import { beforeEach, describe, expect, mock, test } from 'bun:test';

type Goal = Record<string, unknown> & { id: string };

let goals: Goal[] = [];
let days: { userId: string; day: string; seconds: number; banned?: boolean }[] = [];
let ships: { userId: string; createdAt: string; hours: number }[] = [];
let sql = '';
let shipSql = '';

const stamp = mock(async (args: { where: { id: string }; data: { reachedAt: Date } }) => {
	const goal = goals.find((row) => row.id === args.where.id);
	if (!goal || goal.reachedAt || goal.canceledAt) return { count: 0 };
	goal.reachedAt = args.data.reachedAt;
	return { count: 1 };
});
const findUsers = mock(async (args: { include: { createdBy: unknown } }) => args);

mock.module('@/lib/org', () => ({
	hasPIIAccess: (role: string) => role === 'SUPERADMIN'
}));
mock.module('@/lib/slack-avatar', () => ({
	fetchSlackDisplayName: async () => 'slack name'
}));
mock.module('@/lib/prisma', () => ({
	prisma: {
		$queryRaw: async (strings: TemplateStringsArray, ...values: (string | null)[]) => {
			const text = strings.join('?');
			const [startsOn, endsOn, userId] = values;
			if (text.includes('"Submission"')) {
				shipSql = text;
				const hours = ships
					.filter((row) => row.createdAt >= startsOn! && row.createdAt < endsOn!)
					.filter((row) => !userId || row.userId === userId)
					.reduce((sum, row) => sum + row.hours, 0);
				return [{ hours }];
			}
			sql = text;
			const seconds = days
				.filter((row) => row.day >= startsOn! && row.day <= endsOn! && !row.banned)
				.filter((row) => !userId || row.userId === userId)
				.reduce((sum, row) => sum + row.seconds, 0);
			return [{ seconds: BigInt(seconds) }];
		},
		communityGoal: {
			findMany: async (args: { include: { createdBy?: unknown } }) => {
				if (args.include.createdBy) await findUsers(args as never);
				return goals.filter((row) => !row.canceledAt || args.include.createdBy);
			},
			updateMany: stamp
		}
	}
}));

const service = await import('./communityGoal.service');

const now = new Date('2026-12-22T12:00:00Z');

function goal(overrides: Record<string, unknown> = {}): Goal {
	return {
		id: 'goal-1',
		title: 'Save the snacks',
		itemId: 'item-1',
		item: { name: 'Snacks', imageUrl: null, isActive: true },
		targetHours: 10,
		targetShippedHours: null,
		startsOn: new Date('2026-12-20'),
		endsOn: new Date('2026-12-26'),
		createdBy: { slackId: 'slack-1' },
		canceledAt: null,
		reachedAt: null,
		...overrides
	};
}

beforeEach(() => {
	goals = [goal()];
	days = [];
	ships = [];
	shipSql = '';
	service.clearGoalTotalCache();
	stamp.mockClear();
	findUsers.mockClear();
});

describe('community goal totals', () => {
	test('counts both edge days and leaves out other days and banned makers', async () => {
		days = [
			{ userId: 'a', day: '2026-12-19', seconds: 1000 },
			{ userId: 'a', day: '2026-12-20', seconds: 100 },
			{ userId: 'b', day: '2026-12-26', seconds: 20 },
			{ userId: 'c', day: '2026-12-22', seconds: 500, banned: true },
			{ userId: 'a', day: '2026-12-27', seconds: 1000 }
		];
		const result = await service.getMakerGoal('a', undefined, now);
		expect(result?.totalSeconds).toBe(120);
		expect(result?.viewerSeconds).toBe(100);
		expect(sql).toContain('"bannedAt" IS NULL');
		expect(sql).toContain('maker."hackatimeUid" = days."hackatimeUid"');
	});

	test('stays reached after the hours are corrected away', async () => {
		days = [{ userId: 'a', day: '2026-12-21', seconds: 36_000 }];
		expect((await service.getMakerGoal('a', undefined, now))?.state).toBe('reached');
		days = [];
		service.clearGoalTotalCache();
		expect((await service.getMakerGoal('a', undefined, now))?.state).toBe('reached');
		expect(stamp).toHaveBeenCalledTimes(1);
	});

	test('needs both targets when shipped hours are set', async () => {
		goals = [goal({ targetShippedHours: 5 })];
		days = [{ userId: 'a', day: '2026-12-21', seconds: 36_000 }];
		ships = [
			{ userId: 'a', createdAt: '2026-12-26T23:59', hours: 3 },
			{ userId: 'b', createdAt: '2026-12-27T00:01', hours: 9 }
		];
		const waiting = await service.getMakerGoal('a', undefined, now);
		expect(waiting?.state).toBe('running');
		expect(waiting?.shippedSeconds).toBe(3 * 3600);
		expect(stamp).not.toHaveBeenCalled();

		ships.push({ userId: 'b', createdAt: '2026-12-22T10:00', hours: 2 });
		service.clearGoalTotalCache();
		const done = await service.getMakerGoal('a', undefined, now);
		expect(done?.state).toBe('reached');
		expect(done?.viewerShippedSeconds).toBe(3 * 3600);
		expect(shipSql).toContain("NOT IN ('DRAFT', 'REJECTED')");
		expect(shipSql).toContain('"bannedAt" IS NULL');
		expect(shipSql).not.toContain('journalHours');
	});

	test('does not reach the goal on shipped hours alone', async () => {
		goals = [goal({ targetShippedHours: 5 })];
		ships = [{ userId: 'a', createdAt: '2026-12-21T10:00', hours: 50 }];
		expect((await service.getMakerGoal('a', undefined, now))?.state).toBe('running');
	});

	test('moves from upcoming to running to missed', async () => {
		const stateAt = async (day: string) =>
			(await service.getMakerGoal('a', undefined, new Date(`${day}T23:00:00Z`)))?.state;
		expect(await stateAt('2026-12-19')).toBe('upcoming');
		expect(await stateAt('2026-12-20')).toBe('running');
		expect(await stateAt('2026-12-26')).toBe('running');
		expect(await stateAt('2026-12-27')).toBe('missed');
	});

	test('only offers the shop tag while the goal is open', async () => {
		expect(await service.getShopGoalItemId(now)).toBe('item-1');
		expect(await service.getShopGoalItemId(new Date('2026-12-27T01:00:00Z'))).toBeNull();
	});
});

describe('admin goal list', () => {
	test('does not select or return real names below superadmin', async () => {
		const [row] = await service.listAdminGoals('ADMIN', now);
		expect(row?.createdByName).toBe('slack name');
		expect(findUsers.mock.calls[0]?.[0].include.createdBy).toEqual({
			select: { slackId: true, name: false, displayName: false }
		});
	});
});
