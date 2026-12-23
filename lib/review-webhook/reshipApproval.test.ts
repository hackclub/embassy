import { beforeEach, describe, expect, mock, test } from 'bun:test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
let rows: Row[];
let project: Row;
let entries: Row[];
let paid: Row[];

const tx = {
	user: {
		findUnique: async () => ({ bannedAt: null }),
		update: async () => ({ creditsBalance: 0 })
	},
	creditTransaction: { create: async ({ data }: Row) => paid.push(data) },
	auditLog: { findFirst: async () => null, create: async () => ({}) },
	appSetting: { findUnique: async () => null },
	$queryRaw: async () => [],
	project: {
		findUnique: async () => ({ ...project }),
		update: async ({ data }: Row) => Object.assign(project, data)
	},
	submission: {
		// the source checks look for clashes; the link checks ask for approvals around a date
		findFirst: async ({ where }: Row) =>
			(where.createdAt?.gt &&
				rows.find((row) => row.status === 'ACCEPTED' && row.createdAt > where.createdAt.gt)) ||
			null,
		findMany: async ({ where }: Row) =>
			rows
				.filter((row) => row.id !== where.id?.not)
				.filter((row) => typeof where.projectId !== 'string' || row.projectId === where.projectId)
				.filter((row) => !where.status || row.status === where.status)
				.filter((row) => !where.createdAt || row.createdAt < where.createdAt.lt)
				.reverse(),
		update: async ({ where, data }: Row) =>
			Object.assign(
				rows.find((row) => row.id === where.id)!,
				data
			),
		updateMany: async ({ where, data }: Row) => {
			const [field] = Object.keys(data) as [string];
			const earlier = rows.filter(
				(row) =>
					row.id !== where.id.not &&
					row.teamLeadSubmissionId !== where.id.not &&
					row.status === 'ACCEPTED' &&
					row[field] === null
			);
			earlier.forEach((row) => Object.assign(row, data));
			return { count: earlier.length };
		}
	},
	journalEntry: {
		findMany: async ({ where }: Row) =>
			entries.filter((entry) => entry.createdAt <= where.createdAt.lte)
	}
};
mock.module('@/lib/prisma', () => ({ prisma: {} }));
mock.module('@/lib/appSettings', () => ({ getZineBonusEnabled: async () => false }));
mock.module('@/lib/services/credits.service', () => ({
	addCredits: async (input: Row) => {
		paid.push(input);
	}
}));
const { applyEvent } = await import('./apply');
const { assertSubmissionCanBeAwarded } = await import('@/lib/submission-accounting');

const hour = 3600;
const base = {
	userId: 'maker',
	projectId: 'p1',
	title: 'Game',
	creditsAwarded: null,
	teamLeadSubmissionId: null,
	hackatimeWaived: false,
	hackatimeHours: null,
	ariApprovedHours: null,
	hackatimeSourceUid: 'uid',
	hackatimeSourceProjects: ['game'],
	hackatimeSourceStartDate: '2026-07-10',
	reshipBaselineHours: null,
	countedShipIds: [],
	journalHours: null,
	measuredJournalSeconds: null,
	shippedDemoUrl: null,
	shippedThumbnailUrl: null
};

// thesis sends the breakdown already lowered to what was approved
function send(event: string, approvedHours = 3, id = 'reship', programHours = 0) {
	const seconds = approvedHours * hour;
	const program = programHours * hour;
	const payload = {
		event,
		id: 'TH-1',
		external_id: id,
		review: {
			note_to_maker: 'nice',
			approved_seconds: seconds,
			approved_hours: approvedHours,
			seconds_breakdown: { hackatime: seconds - program, journals: 0, lapse: 0, program },
			fields: {},
			justification: null
		}
	};
	const quiet = { warn: () => {}, error: () => {}, info: () => {} };
	const source = { platform: 'thesis', actor: 'thesis', label: 'Thesis', log: quiet };
	const row = rows.find((candidate) => candidate.id === id)!;
	return applyEvent(tx as never, payload as never, row as never, 'd1', null, source as never);
}

const reship = () => rows[1]!;

beforeEach(() => {
	paid = [];
	entries = [];
	project = {
		demoUrl: 'https://example.test/old',
		thumbnailUrl: 'https://example.test/old.png',
		doubleDipMatchedOn: null,
		permanentlyRejectedAt: null,
		flaggedAt: null
	};
	rows = [
		{
			...base,
			id: 'first',
			status: 'ACCEPTED',
			creditsAwarded: 100,
			createdAt: new Date('2026-09-01T12:00:00Z'),
			hackatimeHours: 10
		},
		{
			...base,
			id: 'reship',
			status: 'SUBMITTED',
			createdAt: new Date('2026-09-20T12:00:00Z'),
			hackatimeHours: 3,
			reshipBaselineHours: 10,
			shippedDemoUrl: 'https://example.test/new',
			shippedThumbnailUrl: 'https://example.test/new.png'
		}
	];
});

describe('what a Thesis approval pays on a reship with 10h counted and 3h new', () => {
	for (const [approved, expected] of [
		[3, 3],
		[13, 3],
		[1.5, 1.5]
	] as const) {
		test(`${approved}h of 13h approved pays ${expected}h`, async () => {
			await send('review.approved', approved);
			expect(reship().ariApprovedHours).toBe(expected);
		});
	}
});

describe('new links', () => {
	test('go on the project when approved, and the earlier ship keeps its own', async () => {
		project.doubleDipMatchedOn = 'demo_url';
		project.doubleDipYsws = 'Other Program';
		await send('review.approved');
		expect(project.demoUrl).toBe('https://example.test/new');
		expect(project.thumbnailUrl).toBe('https://example.test/new.png');
		expect(project.doubleDipYsws).toBeNull();
		expect(rows[0]!.shippedDemoUrl).toBe('https://example.test/old');
		expect(rows[0]!.shippedThumbnailUrl).toBe('https://example.test/old.png');
	});

	test('a second approval of the same ship neither pays nor publishes again', async () => {
		await send('review.approved');
		project.demoUrl = 'https://example.test/newer';
		await send('review.approved');
		expect(paid).toHaveLength(1);
		expect(project.demoUrl).toBe('https://example.test/newer');
	});

	for (const event of ['review.rejected', 'review.changes']) {
		test(`${event} leaves the project alone and keeps the link on the ship`, async () => {
			await send(event);
			expect(reship().status).toBe('REJECTED');
			expect(project.demoUrl).toBe('https://example.test/old');
			expect(reship().shippedDemoUrl).toBe('https://example.test/new');
		});
	}
});

describe('a journal-timed reship', () => {
	beforeEach(() => {
		Object.assign(reship(), { hackatimeWaived: true, hackatimeHours: null });
		entries = [
			{
				createdAt: new Date('2026-08-01T00:00:00Z'),
				updatedAt: new Date('2026-08-01T00:00:00Z'),
				unrecordedSeconds: 6 * hour,
				lapses: []
			},
			{
				createdAt: new Date('2026-09-10T00:00:00Z'),
				updatedAt: new Date('2026-09-10T00:00:00Z'),
				unrecordedSeconds: 2.5 * hour,
				lapses: []
			},
			{
				createdAt: new Date('2026-09-22T00:00:00Z'),
				updatedAt: new Date('2026-09-22T00:00:00Z'),
				unrecordedSeconds: 4 * hour,
				lapses: []
			}
		];
	});

	test('is paid the stored time at most', async () => {
		reship().measuredJournalSeconds = 2 * hour;
		await send('review.approved', 8.5);
		expect(reship().ariApprovedHours).toBe(2);
	});
	test('is paid in full while its entries still hold the stored time', async () => {
		reship().measuredJournalSeconds = 2.5 * hour;
		await send('review.approved', 8.5);
		expect(reship().ariApprovedHours).toBe(2.5);
	});
	for (const left of [hour, 0]) {
		test(`is held when its entries hold ${left / hour}h of it now`, async () => {
			reship().measuredJournalSeconds = 2.5 * hour;
			entries[1]!.unrecordedSeconds = left;
			expect((await send('review.approved', 8.5))?.action).toBe('SUBMISSION_APPROVAL_HELD');
			expect(paid).toHaveLength(0);
			expect(reship().hoursHold.reason).toContain('Reject this ship. The maker can ship again');
		});
	}
	test('is held, not partly paid, when one of its two clips moved away', async () => {
		reship().measuredJournalSeconds = 2 * hour;
		const clip = { durationSeconds: hour, createdAt: new Date('2026-09-10T00:00:00Z') };
		Object.assign(entries[1]!, { unrecordedSeconds: 0, lapses: [clip] });
		expect((await send('review.approved', 2))?.action).toBe('SUBMISSION_APPROVAL_HELD');
		expect(paid).toHaveLength(0);
		entries[1]!.lapses.push(clip);
		expect((await send('review.approved', 2))?.action).toBe('SUBMISSION_ACCEPTED');
		expect(reship().ariApprovedHours).toBe(2);
	});
	test('is held when an entry was saved after it shipped, even with the same hours', async () => {
		reship().measuredJournalSeconds = 2.5 * hour;
		entries[1]!.updatedAt = new Date('2026-09-20T12:00:06Z');
		expect((await send('review.approved', 2.5))?.action).toBe('SUBMISSION_APPROVAL_HELD');
		expect(reship().hoursHold.reason).toContain('changed after it shipped');
		expect(paid).toHaveLength(0);
	});
	for (const [when, saved] of [
		['days before', '2026-09-15T00:00:00Z'],
		['seconds around', '2026-09-20T12:00:03Z']
	] as const) {
		test(`is paid when an entry was saved ${when} the ship`, async () => {
			reship().measuredJournalSeconds = 2.5 * hour;
			entries[1]!.updatedAt = new Date(saved);
			await send('review.approved', 2.5);
			expect(reship().ariApprovedHours).toBe(2.5);
		});
	}
	test("another ship's entry saved later does not hold this one", async () => {
		reship().measuredJournalSeconds = 2.5 * hour;
		entries[0]!.updatedAt = new Date('2026-09-22T00:00:00Z');
		await send('review.approved', 2.5);
		expect(reship().ariApprovedHours).toBe(2.5);
	});
	test('is worked out from the entry dates when nothing was stored', async () => {
		await send('review.approved', 8.5);
		expect(reship().ariApprovedHours).toBe(2.5);
	});
	test('is held when it cannot be worked out', async () => {
		entries = [];
		const audit = await send('review.approved', 8.5);
		expect(audit?.action).toBe('SUBMISSION_APPROVAL_HELD');
		expect(paid).toHaveLength(0);
		expect(reship().status).toBe('SUBMITTED');
		expect(project.demoUrl).toBe('https://example.test/old');
	});
});

describe('a ship reopened after a later one took over its hours', () => {
	// the reship was sent back, then shipped again with one more hour
	beforeEach(() => {
		Object.assign(reship(), { status: 'REJECTED', ariDecision: 'changes' });
		rows.push({
			...base,
			id: 'later',
			status: 'SUBMITTED',
			createdAt: new Date('2026-09-25T12:00:00Z'),
			hackatimeHours: 4,
			reshipBaselineHours: 10
		});
	});
	const later = () => rows[2]!;
	const reopen = () => Object.assign(reship(), { status: 'SUBMITTED', ariDecision: null });

	test('is held while the later one is pending, and the later one still pays', async () => {
		await send('review.requeued');
		expect(reship().status).toBe('REJECTED');
		expect(reship().reviewReason).toBe("We're checking the hours on this ship.");
		reopen();
		expect((await send('review.approved'))?.action).toBe('SUBMISSION_APPROVAL_HELD');
		expect((await send('review.approved', 4, 'later'))?.action).toBe('SUBMISSION_ACCEPTED');
		expect((await send('review.approved'))?.action).toBe('SUBMISSION_APPROVAL_HELD');
		expect(paid).toHaveLength(1);
	});

	test('pays once the later one is rejected, and then the later one is held', async () => {
		reopen();
		await send('review.rejected', 0, 'later');
		expect((await send('review.approved'))?.action).toBe('SUBMISSION_ACCEPTED');
		later().status = 'SUBMITTED';
		expect((await send('review.approved', 4, 'later'))?.action).toBe('SUBMISSION_APPROVAL_HELD');
		expect(paid).toHaveLength(1);
	});

	test('is held for typed and journal time too', async () => {
		reopen();
		for (const row of rows) Object.assign(row, { hackatimeWaived: true, hackatimeHours: null });
		Object.assign(rows[0]!, { journalHours: 10, ariApprovedHours: 10 });
		Object.assign(reship(), { measuredJournalSeconds: 3 * hour });
		Object.assign(later(), { journalHours: 4 });
		expect((await send('review.approved'))?.action).toBe('SUBMISSION_APPROVAL_HELD');
	});

	test('pays when the later one left its hours out', async () => {
		reopen();
		Object.assign(later(), {
			hackatimeHours: 2,
			reshipBaselineHours: 13,
			countedShipIds: ['first', 'reship']
		});
		expect((await send('review.approved'))?.action).toBe('SUBMISSION_ACCEPTED');
	});

	test('an old ship without ids is held unless its total matches exactly', async () => {
		reopen();
		Object.assign(later(), { hackatimeHours: 2, reshipBaselineHours: 14 });
		expect((await send('review.approved'))?.action).toBe('SUBMISSION_APPROVAL_HELD');
		later().reshipBaselineHours = 13;
		expect((await send('review.approved'))?.action).toBe('SUBMISSION_ACCEPTED');
	});

	test('the hold names the other ship for admins and marks only the hours check', async () => {
		reopen();
		await send('review.approved');
		expect(reship().hoursCheckAt).toBeInstanceOf(Date);
		expect(reship().hoursHold).toMatchObject({ kind: 'sharedHours', ships: [{ id: 'later' }] });
		expect(reship().hoursHold.reason).toContain('settle:approved for reship');
		expect(reship().hoursHold.reason).toContain('already paid, reject this one');
	});

	test('a ban or a flag holds without a mark the maker could see', async () => {
		reopen();
		rows.pop();
		tx.project.findUnique = async () => ({ ...project, flaggedAt: new Date() });
		try {
			expect((await send('review.approved'))?.action).toBe('SUBMISSION_APPROVAL_HELD');
			expect(reship().hoursCheckAt).toBeUndefined();
			expect(reship().hoursHold).toBeUndefined();
		} finally {
			tx.project.findUnique = async () => ({ ...project });
		}
	});
});

describe('the same check on other ways back to an award', () => {
	const later = {
		...base,
		id: 'later',
		status: 'ACCEPTED',
		createdAt: new Date('2026-09-25T12:00:00Z'),
		hackatimeHours: 4
	};
	const award = (row: Row) => assertSubmissionCanBeAwarded(tx as never, row as never);

	test('an admin revert, which clears the approved hours', async () => {
		Object.assign(reship(), { status: 'SUBMITTED', ariApprovedHours: null });
		rows.push({ ...later, reshipBaselineHours: 10 });
		await expect(award(reship())).rejects.toThrow('same hours');
		rows[2]!.reshipBaselineHours = 13;
		await award(reship());
	});

	test('a double dip rejection being reinstated', async () => {
		Object.assign(reship(), { status: 'REJECTED', ariApprovedHours: 3 });
		rows.push({ ...later, reshipBaselineHours: 10 });
		await expect(award(reship())).rejects.toThrow('same hours');
		rows[2]!.reshipBaselineHours = 13;
		await award(reship());
	});

	test('a normal reship passes even with a sent-back ship of equal hours', async () => {
		rows.push({
			...base,
			id: 'sentBack',
			status: 'REJECTED',
			createdAt: new Date('2026-09-15T12:00:00Z'),
			hackatimeHours: 10
		});
		await award(reship());
	});
});

describe('what the review approved, on a ship held for work paid another way', () => {
	const url = 'https://github.com/example/game';

	beforeEach(() => {
		const typed = { hackatimeWaived: true, hackatimeSourceProjects: [], journalHours: 13 };
		Object.assign(rows[0]!, typed, { projectId: 'p0', url, creditsAwarded: 10 });
		Object.assign(reship(), { reshipBaselineHours: null, countedShipIds: [], url });
	});

	const typedOnTop = {
		hackatimeHours: 1,
		journalHours: 12,
		journalMarkdown: 'my journal',
		journalFetchedAt: new Date('2026-09-20T00:00:00Z')
	};

	for (const [approved, program] of [
		[13, 12],
		[5, 4]
	] as const) {
		test(`1h tracked and 12h typed keep the ${approved}h of the reviewer`, async () => {
			Object.assign(reship(), typedOnTop);
			const result = await send('review.approved', approved, 'reship', program);
			expect(result?.action).toBe('SUBMISSION_APPROVAL_HELD');
			expect(reship().hoursHold).toMatchObject({
				kind: 'otherSource',
				ownHours: 13,
				approvedHours: approved
			});
			expect(reship().hoursHold.reason).toContain(`The review approved ${approved}h.`);
			expect(paid).toHaveLength(0);
		});
	}

	test('a ship with Hackatime alone still stops at its tracked hours', async () => {
		reship().hackatimeHours = 5;
		expect((await send('review.approved', 13))?.action).toBe('SUBMISSION_APPROVAL_HELD');
		expect(reship().hoursHold).toMatchObject({ ownHours: 5, approvedHours: 5 });
	});

	test('what is paid without a hold still stops at the tracked hours', async () => {
		rows[0]!.url = 'https://github.com/example/other';
		Object.assign(reship(), typedOnTop);
		expect((await send('review.approved', 13, 'reship', 12))?.action).toBe('SUBMISSION_ACCEPTED');
		expect(reship().ariApprovedHours).toBe(1);
	});
});

describe('a reship with typed hours', () => {
	beforeEach(() => {
		Object.assign(reship(), { hackatimeWaived: true, hackatimeHours: null, journalHours: 14 });
	});

	test('is never paid from the typed total', async () => {
		expect((await send('review.approved', 14))?.action).toBe('SUBMISSION_APPROVAL_HELD');
		expect(paid).toHaveLength(0);
		expect(reship().hoursHold).toMatchObject({
			kind: 'typedHours',
			paidHours: 10,
			typedHours: 14,
			suggestedHours: 4
		});
	});
	test('never suggests more than the review approved, typed ship alone', async () => {
		await send('review.approved', 1.5);
		expect(reship().hoursHold).toMatchObject({ approvedHours: 1.5, suggestedHours: 1.5 });
	});
	test('never suggests less than zero', async () => {
		reship().journalHours = 6;
		await send('review.approved', 6);
		expect(reship().hoursHold.suggestedHours).toBe(0);
	});
	test('a first ship with typed hours is paid as before', async () => {
		rows.shift();
		Object.assign(rows[0]!, { reshipBaselineHours: null });
		expect((await send('review.approved', 5))?.action).toBe('SUBMISSION_ACCEPTED');
	});
});

describe('an approval that is taken back', () => {
	beforeEach(async () => {
		await send('review.approved');
	});

	for (const event of ['review.reverted', 'review.requeued']) {
		test(`${event} puts the earlier links back`, async () => {
			await send(event);
			expect(project.demoUrl).toBe('https://example.test/old');
			expect(project.thumbnailUrl).toBe('https://example.test/old.png');
		});
	}
	test('leaves a link that is not the one it published', async () => {
		project.demoUrl = 'https://example.test/newer';
		await send('review.reverted');
		expect(project.demoUrl).toBe('https://example.test/newer');
	});
	test('leaves the project alone when no earlier link is known', async () => {
		rows[0]!.shippedDemoUrl = null;
		await send('review.reverted');
		expect(project.demoUrl).toBe('https://example.test/new');
	});
	test('leaves the project alone when a later ship was approved with the link', async () => {
		rows.push({ ...base, id: 'third', status: 'ACCEPTED', createdAt: new Date('2026-10-10') });
		await send('review.reverted');
		expect(project.demoUrl).toBe('https://example.test/new');
	});
	test('takes the credits back too', async () => {
		await send('review.reverted');
		expect(paid.reduce((sum, entry) => sum + entry.amount, 0)).toBe(0);
		expect(reship().creditsAwarded).toBeNull();
	});
	test('publishes again when it is approved again', async () => {
		await send('review.requeued');
		await send('review.approved');
		expect(project.demoUrl).toBe('https://example.test/new');
	});
});
