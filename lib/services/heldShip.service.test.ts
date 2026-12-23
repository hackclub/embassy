import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { StoredHoursHold } from '@/lib/hoursHold';

type Row = Record<string, unknown>;

let row: Row;
let first: Row;
let more: Row[];
let role: string;
let liveReads: number;
let asked: string[] = [];
let paid: Row[];
let audits: Row[];

const hold: StoredHoursHold = {
	kind: 'typedHours',
	reason: 'typed',
	ships: [],
	paidHours: 10,
	typedHours: 14,
	suggestedHours: 4,
	source: 'platform',
	validZine: false
};
const submission = {
	findUnique: async () => ({ ...row }),
	findFirst: async () => null,
	findMany: async ({ where }: { where: { projectId?: unknown } }) =>
		[first, ...more].filter(
			(ship) => typeof where.projectId !== 'string' || ship.projectId === where.projectId
		),
	update: async ({ data }: { data: Row }) => Object.assign(row, data),
	updateMany: async () => ({ count: 0 })
};
let queue: Promise<unknown> = Promise.resolve();
const db = {
	submission,
	user: { findUnique: async () => ({ bannedAt: null }) },
	project: { findUnique: async () => ({ flaggedAt: null, demoUrl: null, thumbnailUrl: null }) },
	$queryRaw: async () => [],
	$transaction: (run: (tx: unknown) => Promise<unknown>) => {
		const result = queue.then(() => run(db));
		queue = result.catch(() => {});
		return result;
	}
};
mock.module('@/lib/prisma', () => ({ prisma: db }));
mock.module('@/lib/appSettings', () => ({ getZineBonusEnabled: async () => false }));
mock.module('@/lib/audit', () => ({ auditLog: async (entry: Row) => audits.push(entry) }));
mock.module('@/lib/services/credits.service', () => ({
	addCredits: async (input: Row) => paid.push(input)
}));
mock.module('@/lib/services/review-notify.service', () => ({
	notifyMakerOfReview: async () => {}
}));
mock.module('@/lib/unified', () => ({ pushFinalSubmission: async () => ({ ok: true }) }));
mock.module('@/lib/review-platform', () => ({
	clientForPlatform: () => ({
		ships: {
			status: async ({ external_id }: { external_id: string }) => {
				asked.push(external_id);
				liveReads += 1;
				return { id: 'TH-1', phase: 'reviewed', decision: 'approved', approved_hours: 14 };
			}
		}
	}),
	platformHolding: () => 'thesis',
	platformForNewShip: () => 'thesis',
	platformLabel: () => 'Thesis'
}));
mock.module('next/cache', () => ({ revalidatePath: () => {} }));
mock.module('@/lib/rate-limit', () => ({
	rateLimitIdentifier: async () => ({ allowed: true }),
	RATE_LIMITS: { adminWrite: 'adminWrite' }
}));
mock.module('@/lib/org', () => ({
	getCurrentUserWithRole: async () => ({ id: 'admin', role }),
	hasRole: (actual: string, needed: string) =>
		actual === needed || (needed === 'ADMIN' && actual === 'SUPERADMIN')
}));

const { payHeldShipAction } = await import('@/app/actions/heldShips');

function pay(hours: string) {
	const form = new FormData();
	form.set('submissionId', 'held');
	form.set('hours', hours);
	return payHeldShipAction(undefined, form);
}

beforeEach(() => {
	role = 'ADMIN';
	liveReads = 0;
	paid = [];
	audits = [];
	more = [];
	first = {
		id: 'first',
		projectId: 'p1',
		title: 'Lamp',
		status: 'ACCEPTED',
		creditsAwarded: 50,
		createdAt: new Date('2026-09-01T00:00:00Z'),
		countedShipIds: [],
		reshipBaselineHours: null
	};
	row = {
		id: 'held',
		userId: 'maker',
		projectId: 'p1',
		title: 'Lamp',
		status: 'SUBMITTED',
		creditsAwarded: null,
		createdAt: new Date('2026-10-01T00:00:00Z'),
		hackatimeWaived: true,
		hackatimeHours: null,
		measuredJournalSeconds: null,
		journalHours: 14,
		reshipBaselineHours: 10,
		countedShipIds: ['first'],
		hoursCheckAt: new Date(),
		hoursHold: hold
	};
});

describe('paying a held ship', () => {
	test('pays the confirmed number and records who did it', async () => {
		expect((await pay('4'))?.ok).toContain('Paid 4h');
		expect(row.status).toBe('ACCEPTED');
		expect(row.ariApprovedHours).toBe(4);
		expect(paid).toHaveLength(1);
		expect(audits[0]).toMatchObject({ actor: 'admin', afterValue: { confirmedHours: 4 } });
	});

	test('two clicks at once pay once', async () => {
		const results = await Promise.all([pay('4'), pay('4')]);
		expect(results.filter((result) => result?.ok)).toHaveLength(1);
		expect(paid).toHaveLength(1);
		expect((await pay('4'))?.error).toContain('already decided');
	});

	test('refuses more than was typed, zero and nonsense', async () => {
		for (const hours of ['14.5', '0', '-1', 'NaN', '1e3', '']) {
			expect((await pay(hours))?.error).toBeDefined();
		}
		expect(paid).toHaveLength(0);
	});

	test('refuses anyone below admin', async () => {
		for (const lower of ['PARTICIPANT', 'ORGANIZER']) {
			role = lower;
			expect((await pay('4'))?.error).toContain('Admins');
		}
		expect(paid).toHaveLength(0);
	});

	test('an admin cannot pay their own ship, a superadmin can', async () => {
		row.userId = 'admin';
		expect((await pay('4'))?.error).toContain('your own ship');
		expect(paid).toHaveLength(0);
		expect(row.status).toBe('SUBMITTED');
		role = 'SUPERADMIN';
		expect((await pay('4'))?.ok).toContain('Paid 4h');
	});

	test('a ship held for shared hours cannot be paid by number', async () => {
		row.hoursHold = { ...hold, kind: 'sharedHours' };
		expect((await pay('4'))?.error).toContain("isn't waiting");
	});

	test('a tracked ship held for time paid another way is paid up to its own hours', async () => {
		Object.assign(row, {
			hackatimeWaived: false,
			hackatimeHours: 13,
			journalHours: null,
			hackatimeSourceUid: 'ht-maker',
			hackatimeSourceProjects: ['lamp'],
			hackatimeSourceStartDate: '2026-07-10',
			hoursHold: { ...hold, kind: 'otherSource', typedHours: null, ownHours: 13 }
		});
		expect((await pay('13.5'))?.error).toContain('at most the 13h on this ship');
		expect(paid).toHaveLength(0);
		expect((await pay('5'))?.ok).toContain('Paid 5h');
		expect(row.ariApprovedHours).toBe(5);
	});

	test("a teammate row is paid on the lead's review, which holds its ship", async () => {
		row.teamLeadSubmissionId = 'leadRow';
		asked = [];
		expect((await pay('4'))?.ok).toContain('Paid 4h');
		expect(asked).toEqual(['leadRow']);
		expect(row.ariSubmissionId).toBeUndefined();
	});

	test('the shared hours check still applies', async () => {
		row.countedShipIds = ['another'];
		expect((await pay('4'))?.error).toContain('same hours');
		expect(paid).toHaveLength(0);
		expect(row.status).toBe('SUBMITTED');
	});

	test('a hold from our own journal review needs no platform', async () => {
		row.hoursHold = { ...hold, source: 'journalReview' };
		expect((await pay('4'))?.ok).toContain('Paid 4h');
		expect(liveReads).toBe(0);
	});

	test('a number from before another ship was paid is not used', async () => {
		const url = 'https://github.com/example/lamp';
		const typedShip = {
			...first,
			url,
			journalHours: 18,
			hackatimeHours: null,
			project: { title: 'Lamp', githubUrl: url, createdAt: new Date(0), deletedAt: null }
		};
		first = { ...typedShip, ariApprovedHours: 13 };
		const ships = [{ id: 'first', title: 'Lamp', shippedAt: '2026-09-01', hours: 13 }];
		Object.assign(row, {
			projectId: 'p3',
			url,
			journalHours: 18,
			reshipBaselineHours: null,
			countedShipIds: [],
			hoursHold: { ...hold, paidHours: 13, typedHours: 18, suggestedHours: 5, ships }
		});
		more = [{ ...typedShip, id: 'second', projectId: 'p2', ariApprovedHours: 5 }];

		expect((await pay('5'))?.error).toContain('Another ship was paid in the meantime');
		expect(paid).toHaveLength(0);
		expect(row.status).toBe('SUBMITTED');
		expect(row.hoursHold).toMatchObject({ paidHours: 18, suggestedHours: 0 });

		expect((await pay('1'))?.ok).toContain('Paid 1h');
	});

	test('a new number after the click is still within what the review approved', async () => {
		row.hoursHold = { ...hold, paidHours: 3, approvedHours: 2 };
		expect((await pay('2'))?.error).toContain('Another ship was paid in the meantime');
		expect(row.hoursHold).toMatchObject({ paidHours: 10, suggestedHours: 2, approvedHours: 2 });
	});

});
