// long on purpose: every rule here shares the one in-memory database
import { beforeEach, describe, expect, mock, test } from 'bun:test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
let submissions: Row[];
let projects: Row[];
let claims: Row[];
let journalEntries: Row[];
let beats: Record<string, [day: string, hours: number][]>;
let failedStarts: Set<string>;
let signedIn: string;
let quotaLeft: boolean;
let duringRead: () => void;
let queue = Promise.resolve();

function matches(row: Row, where: Row = {}): boolean {
	return Object.entries(where).every(([key, value]) => {
		if (value === undefined) return true;
		if (key === 'OR') return value.some((part: Row) => matches(row, part));
		if (key === 'AND') return value.every((part: Row) => matches(row, part));
		if (key === 'members') {
			return row.members.some((member: Row) => matches(member, value.some));
		}
		if (key === 'submissions') {
			return !submissions.some((ship) => ship.projectId === row.id && matches(ship, value.none));
		}
		if (key === 'NOT') return !matches(row, value);
		if (key === 'project') return matches(projectOf(row) ?? {}, value.is);
		if (key === 'user') return true;
		if (value && typeof value === 'object' && !(value instanceof Date)) {
			if ('not' in value) return (row[key] ?? null) !== value.not;
			if ('in' in value) return value.in.includes(row[key]);
			if ('notIn' in value) return !value.notIn.includes(row[key]);
			if ('gt' in value || 'lt' in value || 'lte' in value)
				return (
					('gt' in value ? row[key] > value.gt : true) &&
					('lt' in value ? row[key] < value.lt : true) &&
					('lte' in value ? row[key] <= value.lte : true)
				);
			if ('has' in value) return Boolean(row[key]?.includes(value.has));
			if ('hasSome' in value) return value.hasSome.some((v: string) => row[key]?.includes(v));
			if ('isEmpty' in value) return !row[key]?.length === value.isEmpty;
		}
		return (row[key] ?? null) === value;
	});
}

const projectOf = (row: Row) =>
	row.project ?? projects.find((project) => project.id === row.projectId) ?? null;

const copyOf = (row: Row | undefined) => (row ? { ...row } : null);

const table = (rows: () => Row[]) => ({
	findFirst: async ({ where, orderBy }: Row) => {
		const hit = rows().filter((row) => matches(row, where));
		if (orderBy?.createdAt === 'desc')
			hit.sort((first, second) => +second.createdAt - +first.createdAt);
		return copyOf(hit[0]);
	},
	findUnique: async ({ where }: Row) => copyOf(rows().find((row) => matches(row, where))),
	findMany: async ({ where }: Row) => rows().filter((row) => matches(row, where)),
	count: async ({ where }: Row) => rows().filter((row) => matches(row, where)).length
});

function sql(strings: TemplateStringsArray, ...values: unknown[]) {
	const text = strings.join('?');
	const [first, second, third] = values as [string, string, string[]];
	if (text.includes('FROM "ProjectHackatimeClaim" c')) {
		return claims
			.filter((claim) => claim.userId === first && claim.projectId !== second)
			.filter((claim) => third.includes(claim.name.toLowerCase()))
			.map((claim) => ({ name: claim.name, title: 'Other project' }));
	}
	if (text.includes('DELETE FROM "ProjectHackatimeClaim"')) {
		claims = claims.filter((claim) => claim.projectId !== first || claim.userId !== second);
	}
	if (text.includes('INSERT INTO "ProjectHackatimeClaim"')) {
		claims.push(...third.map((name) => ({ userId: first, projectId: second, name })));
	}
	return [];
}

const members = () => projects.flatMap((project) => project.members);
const db: Row = {
	project: {
		...table(() => projects),
		update: async ({ where, data }: Row) => {
			const row = projects.find((project) => matches(project, where))!;
			Object.assign(row, data);
			return { ...row };
		},
		updateMany: async ({ where, data }: Row) => {
			const rows = projects.filter((project) => matches(project, where));
			rows.forEach((row) => Object.assign(row, data));
			return { count: rows.length };
		}
	},
	projectMember: {
		...table(members),
		findMany: async ({ where }: Row) =>
			members()
				.filter((member) => matches(member, where))
				.map((member) => ({
					...member,
					user: { slackId: `U_${member.userId}`, email: `${member.userId}@example.test` }
				}))
	},
	projectHackatimeClaim: {
		...table(() => claims),
		deleteMany: async ({ where }: Row) => {
			claims = claims.filter((claim) => !matches(claim, where));
		}
	},
	auditLog: { findFirst: async () => null, create: async () => ({}) },
	submission: {
		...table(() => submissions),
		findFirst: async (query: Row) => {
			const hit = await table(() => submissions).findFirst(query);
			return hit && { ...hit, project: projectOf(hit) };
		},
		findMany: async ({ where }: Row) =>
			submissions
				.filter((row) => matches(row, where))
				.map((row) => ({ ...row, project: projectOf(row) })),
		update: async ({ where, data }: Row) =>
			Object.assign(
				submissions.find((row) => row.id === where.id)!,
				data
			),
		updateMany: async ({ where, data }: Row) => {
			const hit = submissions.filter((row) => matches(row, where));
			hit.forEach((row) => Object.assign(row, data));
			return { count: hit.length };
		},
		create: async ({ data }: Row) => {
			const row = {
				id: `s${submissions.length}`,
				status: 'SUBMITTED',
				creditsAwarded: null,
				countedShipIds: [],
				createdAt: new Date(),
				...data
			};
			submissions.push(row);
			return row;
		}
	},
	user: {
		findUnique: async ({ where }: Row) => ({
			email: `${where.id}@example.test`,
			slackId: `U_${where.id}`,
			hackatimeUid: accountLinked ? linkedUid(where.id) : null,
			bannedAt: null
		}),
		update: async () => ({ credits: 0 })
	},
	orgMember: { findFirst: async () => null },
	creditTransaction: {
		create: async ({ data }: Row) => {
			paid.push([data.submissionId, data.amount]);
		}
	},
	journalEntry: {
		...table(() => journalEntries),
		aggregate: async () => ({ _sum: { capturedSeconds: 0 } })
	},
	$queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => sql(strings, ...values),
	$executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) =>
		sql(strings, ...values),
	$transaction: async (run: (tx: Row) => Promise<unknown>) => {
		const previous = queue;
		let release = () => {};
		queue = new Promise<void>((resolve) => (release = resolve));
		await previous;
		const before = structuredClone({ submissions, projects, claims });
		try {
			return await run(db);
		} catch (error) {
			({ submissions, projects, claims } = before);
			throw error;
		} finally {
			release();
		}
	}
};

let paid: [string, number][] = [];
mock.module('@/lib/appSettings', () => ({
	getZineBonusEnabled: async () => false
}));
mock.module('@/lib/services/credits.service', () => ({
	addCredits: async (credit: Row) => {
		paid.push([credit.submissionId, credit.amount]);
	}
}));
mock.module('@/lib/journal-fetch', () => ({
	fetchJournal: async () => ({ ok: true, markdown: '# all my journal' })
}));
mock.module('@/lib/lapse', () => ({
	lapseMaxClipsPerEntry: 10,
	listOwnTimelapses: async () => {
		return { kind: 'ok', timelapses: [{ id: 'c1', name: 'c1', durationSeconds: 3600 }] };
	}
}));
let accountLinked = true;
mock.module('@/lib/prisma', () => ({ prisma: db }));
let dips: Row[];
let linkedUid: (userId: string) => string;
let missingNames: string[];
mock.module('@/lib/hackatime', () => ({
	logLinkEvent: async () => {},
	getLinkedAccount: async (userId: string) =>
		!accountLinked
			? null
			: {
					hackatimeUid: linkedUid(userId),
					accessToken: userId
				},
	readTrackedTime: async (_token: string, names: string[], start: string) => {
		duringRead();
		if (failedStarts.has(start)) return { kind: 'unavailable' };
		const seconds = names.map((name) => {
			const hours = (beats[name] ?? [])
				.filter(([day]) => day >= start)
				.reduce((sum, [, spent]) => sum + spent, 0);
			return [name, hours * 3600] as const;
		});
		return {
			kind: 'ok',
			seconds: new Map(seconds),
			missing: names.filter((name) => missingNames.includes(name)),
			archived: []
		};
	}
}));
mock.module('@/lib/active-user', () => ({ getActiveUser: async () => ({ id: signedIn }) }));
mock.module('@/lib/rate-limit', () => ({
	rateLimitIdentifier: async () => ({ allowed: quotaLeft }),
	RATE_LIMITS: {}
}));
mock.module('@/lib/repoConflict', () => ({ findRepoConflictMessage: async () => null }));
const actualDoubleDip = await import('@/lib/double-dip');
mock.module('@/lib/double-dip', () => ({ ...actualDoubleDip, findDoubleDip: async () => dips }));
mock.module('@/lib/review', () => ({
	sendSubmissionToReview: async () => ({ ok: true }),
	withdrawSubmissionFromReview: async () => ({ ok: true })
}));
const noPlatform = () => {
	throw new Error('a confirmed journal review reads no platform');
};
mock.module('@/lib/review-platform', () => ({
	isReviewEnabled: () => false,
	clientForPlatform: noPlatform,
	platformForNewShip: noPlatform,
	platformHolding: noPlatform,
	platformLabel: noPlatform
}));
mock.module('@/lib/shoutouts/enqueue', () => ({ enqueueShipShoutout: async () => {} }));
mock.module('@/lib/services/review-notify.service', () => ({
	notifyMakerOfReview: async () => {},
	notifyMakerOfRevert: async () => {}
}));
mock.module('@/lib/unified', () => ({
	isUnifiedEnabled: () => false,
	pushFinalSubmission: async () => ({ ok: true }),
	removeFromUnified: async () => ({ ok: true })
}));
mock.module('next/cache', () => ({
	revalidatePath() {},
	revalidateTag() {},
	unstable_cache: <T>(fn: T) => fn
}));
mock.module('next/navigation', () => ({
	redirect() {
		throw new Error('unexpected redirect');
	}
}));
process.env.FEATURE_SUBMISSIONS = 'true';

const { submitProjectAction } = await import('@/app/actions/submissions');

function ship(names?: string[], fields: Record<string, string> = {}) {
	const form = new FormData();
	form.set('projectId', 'p1');
	form.set('progressAttested', 'true');
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	if (names) {
		form.set('hackatimeProjectsReady', '1');
		names.forEach((name) => form.append('hackatimeProject', name));
	}
	return submitProjectAction(undefined, form);
}

beforeEach(() => {
	signedIn = 'maker';
	quotaLeft = true;
	dips = [];
	linkedUid = (userId) => `ht-${userId}`;
	missingNames = [];
	duringRead = () => {};
	failedStarts = new Set();
	journalEntries = [];
	projects = [
		{
			id: 'p1',
			title: 'Game',
			description: 'A game',
			githubUrl: 'https://github.com/example/game',
			demoUrl: 'https://example.test/old',
			journalUrl: null,
			thumbnailUrl: null,
			track: 'software',
			deletedAt: null,
			permanentlyRejectedAt: null,
			hackatimeProjects: ['game'],
			userId: 'maker',
			members: [{ projectId: 'p1', userId: 'maker', role: 'OWNER' }]
		}
	];
	claims = [{ userId: 'maker', projectId: 'p1', name: 'game' }];
	submissions = [
		{
			id: 'first',
			userId: 'maker',
			projectId: 'p1',
			status: 'ACCEPTED',
			creditsAwarded: 50,
			createdAt: new Date('2026-09-01T12:00:00Z'),
			hackatimeHours: 5,
			ariApprovedHours: 5,
			hackatimeSourceUid: 'ht-maker',
			hackatimeSourceProjects: ['game'],
			hackatimeSourceStartDate: '2026-07-10'
		}
	];
	beats = {
		game: [
			['2026-08-10', 5],
			['2026-09-10', 3]
		],
		site: [
			['2026-08-10', 10],
			['2026-09-10', 1]
		]
	};
});

const { awardHourLimit, changedQuestionHold } = await import('@/lib/reshipCap');
const { closeMembershipLeftovers } = await import('@/lib/project-member-cleanup');
const { claimHackatimeNames } = await import('@/lib/hackatimeClaims');
const { payHeldShip } = await import('@/lib/services/heldShip.service');
const { applyEvent } = await import('@/lib/review-webhook/apply');
const { revertSubmission } = await import('@/lib/services/adminSubmissions.service');
const { assertSubmissionSourceAvailable } = await import('@/lib/submission-accounting');
const quiet = { warn() {}, error() {}, info() {} };
async function decide(id: string, event: string, hours = 0) {
	const row = submissions.find((row) => row.id === id)!;
	const review = {
		note_to_maker: 'n',
		approved_seconds: hours * 3600,
		approved_hours: hours,
		seconds_breakdown: { hackatime: hours * 3600, journals: 0, lapse: 0, program: 0 },
		fields: {},
		justification: null
	};
	try {
		const audit = await applyEvent(
			db as never,
			{ event, id: 'TH', external_id: id, review } as never,
			{ ...row } as never,
			'd',
			null,
			{ platform: 'thesis', actor: 'thesis', label: 'Thesis', log: quiet } as never
		);
		return `${audit?.action} status=${row.status} hours=${row.ariApprovedHours ?? '-'} limitNote=${row.reviewReason ?? ''}`.slice(
			0,
			260
		);
	} catch (error) {
		return 'threw ' + (error as Error).message;
	}
}
const at = (id: string, day: string) =>
	(submissions.find((row) => row.id === id)!.createdAt = new Date(day + 'T12:00:00Z'));
const entry = (day: string, hours: number) =>
	journalEntries.push({
		userId: 'maker',
		projectId: 'p1',
		createdAt: new Date(day + 'T00:00:00Z'),
		updatedAt: new Date(day + 'T00:00:00Z'),
		unrecordedSeconds: hours * 3600,
		lapses: []
	});
const journalProject = () => {
	Object.assign(projects[0]!, { track: 'hardware', hackatimeProjects: [] });
	claims = [];
	Object.assign(submissions[0]!, {
		hackatimeSourceProjects: [],
		hackatimeSourceUid: null,
		hackatimeWaived: true,
		hackatimeHours: null,
		ariApprovedHours: 6
	});
};
beforeEach(() => {
	paid = [];
	accountLinked = true;
});

const total = () => paid.reduce((sum, [, amount]) => sum + amount, 0);
// one hour's credits, so the cases do not depend on the rate
const { creditsForHours } = await import('@/lib/helpers');

// ship 1: 5h paid. ship 2: 3h new. ship 3: 5h new, ship 2's 3h among them
async function twoSentBackShips() {
	await ship();
	at('s1', '2026-09-20');
	await decide('s1', 'review.changes');
	beats.game!.push(['2026-09-25', 2]);
	await ship();
	at('s2', '2026-10-01');
	expect(submissions.slice(1).map((row) => row.hackatimeHours)).toEqual([3, 5]);
}

test('an older ship reopened after the next one was paid is not paid', async () => {
	await twoSentBackShips();
	await decide('s2', 'review.approved', 10);
	submissions[1]!.status = 'SUBMITTED';
	await decide('s1', 'review.approved', 8);
	expect(total()).toBe(creditsForHours(5));
});
describe('a paid first ship that is reviewed again after the next one was paid', () => {
	async function twoPaidShips() {
		Object.assign(submissions[0]!, { status: 'SUBMITTED', creditsAwarded: null });
		await decide('first', 'review.approved', 5);
		await ship();
		at('s1', '2026-09-20');
		await decide('s1', 'review.approved', 3);
		expect(total()).toBe(creditsForHours(8));
	}

	async function expectPaidOnce() {
		await decide('first', 'review.approved', 5);
		expect(submissions.map((row) => row.status)).toEqual(['ACCEPTED', 'ACCEPTED']);
		expect(total()).toBe(creditsForHours(8));
	}

	test('requeued by the platform', async () => {
		await twoPaidShips();
		await decide('first', 'review.requeued');
		expect(submissions[0]!.status).toBe('SUBMITTED');
		expect(total()).toBe(creditsForHours(3));
		await expectPaidOnce();
	});

	test('sent back by an admin', async () => {
		await twoPaidShips();
		await revertSubmission({
			actor: { userId: 'admin', auditActor: 'admin', actorType: 'ADMIN' },
			submissionId: 'first',
			reason: 'again',
			reverseCredits: true,
			removeUnified: false
		});
		expect(submissions[0]!.status).toBe('SUBMITTED');
		expect(total()).toBe(creditsForHours(3));
		await expectPaidOnce();
	});

	const later = {
		id: 'later',
		userId: 'maker',
		projectId: 'p1',
		status: 'ACCEPTED',
		creditsAwarded: 30,
		countedShipIds: ['first'],
		hackatimeSourceUid: 'ht-maker',
		hackatimeSourceProjects: ['game'],
		hackatimeSourceStartDate: '2026-07-10'
	};
	test.each([
		['that does not list it', { countedShipIds: [] }],
		['of another maker', { userId: 'mate' }],
		['on another project that does not list it', { projectId: 'p2', countedShipIds: ['x'] }]
	])('a ship %s still has the time', async (_name, change) => {
		submissions.push({ ...later, ...change });
		const source = {
			hackatimeSourceUid: 'ht-maker',
			hackatimeSourceProjects: ['game'],
			hackatimeSourceStartDate: '2026-07-10'
		};
		await expect(
			assertSubmissionSourceAvailable(db as never, 'maker', source, { submissionId: 'first' })
		).rejects.toThrow('already reserved');
	});
});

test('the newer ship is not paid once the older one was', async () => {
	await twoSentBackShips();
	await decide('s2', 'review.changes');
	submissions[1]!.status = 'SUBMITTED';
	await decide('s1', 'review.approved', 8);
	submissions[2]!.status = 'SUBMITTED';
	await decide('s2', 'review.approved', 10);
	expect(total()).toBe(creditsForHours(3));
});
test('with both open on Hackatime, approving the older one holds it instead of rejecting it', async () => {
	await twoSentBackShips();
	submissions[1]!.status = 'SUBMITTED';
	await decide('s1', 'review.approved', 8);
	expect(submissions[1]!.status).toBe('SUBMITTED');
	expect(paid).toEqual([]);
});
test('a first journal ship put back in review stays within its own measured time', async () => {
	journalProject();
	submissions[0]!.measuredJournalSeconds = 6 * 3600;
	entry('2026-08-10', 6);
	entry('2026-09-10', 2.5);
	await ship();
	at('s1', '2026-09-20');
	await decide('s1', 'review.approved', 2.5);
	Object.assign(submissions[0]!, {
		status: 'SUBMITTED',
		creditsAwarded: null,
		ariApprovedHours: null
	});
	await decide('first', 'review.approved', 8.5);
	expect(total()).toBeLessThanOrEqual(creditsForHours(2.5) + creditsForHours(6));
});

describe('6h of clips moved to another project after a send-back', () => {
	const written = new Date('2026-08-10T00:00:00Z');
	const clip = { durationSeconds: 6 * 3600, createdAt: written };
	const entryOn = (projectId: string, fields: Row) => ({
		userId: 'maker',
		projectId,
		createdAt: written,
		updatedAt: written,
		unrecordedSeconds: 0,
		lapses: [],
		...fields
	});

	// what is left on the first project's entry once its clips are gone
	for (const [left, fields] of [
		['nothing', {}],
		['6h typed by hand', { unrecordedSeconds: 6 * 3600 }]
	] as const) {
		test(`are paid once with ${left} in their place`, async () => {
			journalProject();
			submissions = [];
			projects.push({
				...projects[0],
				id: 'p2',
				githubUrl: 'https://github.com/example/second',
				members: [{ projectId: 'p2', userId: 'maker', role: 'OWNER' }]
			});
			journalEntries = [entryOn('p1', { lapses: [clip] })];
			expect((await ship())?.error).toBeUndefined();
			await decide('s0', 'review.changes');

			const savedLater = new Date(Date.now() + 60_000);
			journalEntries = [
				entryOn('p1', { ...fields, updatedAt: savedLater }),
				entryOn('p2', { lapses: [clip] })
			];
			expect((await ship(undefined, { projectId: 'p2' }))?.error).toBeUndefined();
			await decide('s1', 'review.approved', 6);
			expect(total()).toBe(creditsForHours(6));

			submissions[0]!.status = 'SUBMITTED';
			expect(await decide('s0', 'review.approved', 6)).toContain('SUBMISSION_APPROVAL_HELD');
			expect(total()).toBe(creditsForHours(6));
		});
	}
});

describe('a deleted project made again with the same repo', () => {
	beforeEach(() => {
		Object.assign(submissions[0]!, {
			hackatimeHours: 10,
			ariApprovedHours: 10,
			releasedHackatimeNames: [],
			project: {
				id: 'old',
				title: 'Game',
				githubUrl: projects[0]!.githubUrl,
				deletedAt: new Date('2026-09-15T00:00:00Z')
			},
			projectId: 'old'
		});
		beats.game = [
			['2026-08-10', 10],
			['2026-09-20', 3]
		];
	});

	test('13h tracked after 10h paid pays 3h', async () => {
		expect((await ship())?.error).toBeUndefined();
		expect(submissions[1]).toMatchObject({
			projectId: 'p1',
			hackatimeHours: 3,
			reshipBaselineHours: 10,
			countedShipIds: ['first']
		});
		await decide('s1', 'review.approved', 13);
		expect(submissions[1]!.status).toBe('ACCEPTED');
		expect(total()).toBe(creditsForHours(3));
	});

	test('needs the box ticked, as any ship after an approved one', async () => {
		expect((await ship(undefined, { progressAttested: 'false' }))?.error).toContain('Tick the box');
		expect(submissions).toHaveLength(1);
	});

	test('another repo cannot count the same time again', async () => {
		projects[0]!.githubUrl = 'https://github.com/example/another';
		expect((await ship())?.error).toContain('already paid on an earlier project');
		expect(submissions).toHaveLength(1);
		expect(paid).toEqual([]);
	});

	test('adding a name paid on it to another approved project says what to do', async () => {
		projects[0]!.githubUrl = 'https://github.com/example/another';
		projects[0]!.hackatimeProjects = ['site'];
		claims = [{ userId: 'maker', projectId: 'p1', name: 'site' }];
		submissions.push({
			...submissions[0],
			id: 'other',
			projectId: 'p1',
			project: { id: 'p1', title: 'Other', githubUrl: projects[0]!.githubUrl, deletedAt: null },
			hackatimeSourceProjects: ['site']
		});
		beats.site = [['2026-09-20', 3]];
		expect((await ship(['game', 'site']))?.error).toContain('already paid on an earlier');
	});
});

describe("today's form, which sends the project, typed hours and the tick", () => {
	async function shipsAgain(journalHours?: string) {
		const form = new FormData();
		form.set('projectId', 'p1');
		if (journalHours) form.set('journalHours', journalHours);
		form.set('progressAttested', 'true');
		expect((await submitProjectAction(undefined, form))?.error).toBeUndefined();
		return submissions[1]!;
	}

	test('with Hackatime', async () => {
		expect(await shipsAgain()).toMatchObject({ hackatimeHours: 3, reshipBaselineHours: 5 });
	});

	test('with journal clips', async () => {
		journalProject();
		entry('2026-09-10', 3);
		expect(await shipsAgain()).toMatchObject({
			measuredJournalSeconds: 3 * 3600,
			reshipBaselineHours: 6
		});
	});

	test('with typed hours', async () => {
		journalProject();
		projects[0]!.journalUrl = 'https://github.com/example/game/blob/main/journal.md';
		expect(await shipsAgain('9')).toMatchObject({
			hackatimeWaived: true,
			reshipBaselineHours: 6
		});
	});

	test('on a project that was deleted and made again', async () => {
		Object.assign(submissions[0]!, {
			releasedHackatimeNames: [],
			projectId: 'old',
			project: {
				id: 'old',
				title: 'Game',
				githubUrl: projects[0]!.githubUrl,
				deletedAt: new Date('2026-09-15T00:00:00Z')
			}
		});
		beats.game = [
			['2026-08-10', 5],
			['2026-09-20', 3]
		];
		expect(await shipsAgain()).toMatchObject({
			hackatimeHours: 3,
			countedShipIds: ['first']
		});
	});
});

describe('a name already paid on a deleted project', () => {
	beforeEach(() => {
		projects[0]!.members.push({ projectId: 'p1', userId: 'mate', role: 'MEMBER' });
		claims.push({ userId: 'mate', projectId: 'p1', name: 'art' });
		beats.art = [['2026-09-20', 3]];
	});

	function paidBefore(userId: string, name: string) {
		submissions.push({
			...submissions[0],
			id: 'paidBefore',
			userId,
			projectId: 'old',
			project: {
				id: 'old',
				title: 'Old',
				githubUrl: 'https://github.com/example/old',
				deletedAt: new Date('2026-09-15T00:00:00Z')
			},
			hackatimeSourceUid: `ht-${userId}`,
			hackatimeSourceProjects: [name],
			releasedHackatimeNames: []
		});
	}

	test("is not named to the team when it is a teammate's", async () => {
		paidBefore('mate', 'art');
		const error = (await ship())?.error;
		expect(error).toContain('already reserved');
		expect(error).not.toContain('art”');
		expect(error).not.toContain('already paid on an earlier');
	});

	test('is named to the maker whose own it is', async () => {
		paidBefore('maker', 'game');
		submissions[0]!.hackatimeSourceProjects = [];
		const error = (await ship())?.error;
		expect(error).toContain('“game”');
		expect(error).toContain('already paid on an earlier');
	});
});

describe('13h without a usable Hackatime name on a project that is deleted and made again', () => {
	const journalUrl = 'https://github.com/example/game/blob/main/journal.md';
	const written = new Date('2026-08-10T00:00:00Z');
	const journalOn = (projectId: string) => ({
		userId: 'maker',
		projectId,
		createdAt: written,
		updatedAt: written,
		unrecordedSeconds: 13 * 3600,
		lapses: []
	});
	const kinds = {
		typed: () => {
			Object.assign(projects[0]!, { track: 'hardware', hackatimeProjects: [], journalUrl });
		},
		'journal time': () => {
			Object.assign(projects[0]!, { track: 'hardware', hackatimeProjects: [] });
			journalEntries = [journalOn('p1'), journalOn('p2')];
		},
		'a renamed Hackatime project': () => {
			beats = { game: [['2026-08-10', 13]], renamed: [['2026-08-10', 13]] };
		}
	};

	function remake(kind: keyof typeof kinds) {
		const names = kind === 'a renamed Hackatime project' ? ['renamed'] : [];
		projects.push({
			...structuredClone(projects[0]!),
			id: 'p2',
			hackatimeProjects: names,
			members: [{ projectId: 'p2', userId: 'maker', role: 'OWNER' }]
		});
		projects[0]!.deletedAt = new Date();
		claims = names.map((name) => ({ userId: 'maker', projectId: 'p2', name }));
	}

	async function shipOn(projectId: string) {
		expect((await ship(undefined, { projectId, journalHours: '13' }))?.error).toBeUndefined();
		// two ships made in the same millisecond have no order
		if (projectId === 'p1') at('s0', '2026-09-01');
	}

	beforeEach(() => {
		submissions = [];
	});

	for (const kind of Object.keys(kinds) as (keyof typeof kinds)[]) {
		for (const sentBack of [false, true]) {
			test(`${kind}, ${sentBack ? 'sent back' : 'still waiting'}: paid once`, async () => {
				kinds[kind]();
				if (kind !== 'a renamed Hackatime project') claims = [];
				await shipOn('p1');
				if (sentBack) await decide('s0', 'review.changes');
				remake(kind);
				await shipOn('p2');
				await decide('s1', 'review.approved', 13);
				expect(total()).toBe(creditsForHours(13));

				submissions[0]!.status = 'SUBMITTED';
				expect(await decide('s0', 'review.approved', 13)).toContain('SUBMISSION_APPROVAL_HELD');
				expect(submissions[0]!.hoursHold.reason).toContain('on the project "Game"');
				expect(total()).toBe(creditsForHours(13));
			});
		}
	}

	async function typedTwice(change: () => void) {
		kinds.typed();
		claims = [];
		await shipOn('p1');
		remake('typed');
		await shipOn('p2');
		change();
		await decide('s1', 'review.approved', 13);
		return decide('s0', 'review.approved', 13);
	}

	test('the older ship is also held while the newer one waits', async () => {
		kinds.typed();
		claims = [];
		await shipOn('p1');
		remake('typed');
		await shipOn('p2');
		expect(await decide('s0', 'review.approved', 13)).toContain('SUBMISSION_APPROVAL_HELD');
		expect(paid).toEqual([]);
	});
	test("another maker's ship of the same repo is not compared", async () => {
		const result = await typedTwice(() => (submissions[1]!.userId = 'mate'));
		expect(result).toContain('SUBMISSION_ACCEPTED');
	});
	test('a project with another repo and journal is not compared', async () => {
		const result = await typedTwice(() => {
			at('s0', '2026-08-01');
			at('s1', '2026-09-01');
			projects[1]!.createdAt = new Date('2026-08-15T00:00:00Z');
			projects[1]!.githubUrl = 'https://github.com/example/another';
			Object.assign(submissions[1]!, { url: projects[1]!.githubUrl, journalUrl: null });
		});
		expect(result).toContain('SUBMISSION_ACCEPTED');
	});
});

describe('the same typed hours on a second project', () => {
	const journalUrl = 'https://github.com/example/game/blob/main/journal.md';
	const second = () => projects[1]!;

	beforeEach(async () => {
		submissions = [];
		claims = [];
		Object.assign(projects[0]!, { track: 'hardware', hackatimeProjects: [], journalUrl });
		projects.push({
			...structuredClone(projects[0]!),
			id: 'p2',
			members: [{ projectId: 'p2', userId: 'maker', role: 'OWNER' }]
		});
		await shipTyped('p1', '13');
	});

	async function shipTyped(projectId: string, journalHours: string) {
		expect((await ship(undefined, { projectId, journalHours }))?.error).toBeUndefined();
	}

	test('the first typed ship is paid as before', async () => {
		expect(await decide('s0', 'review.approved', 13)).toContain('SUBMISSION_ACCEPTED');
		expect(total()).toBe(creditsForHours(13));
	});

	for (const [hours, suggested] of [
		['13', 0],
		['20', 7]
	] as const) {
		test(`${hours}h on a live project with the same repo is held, suggesting ${suggested}h`, async () => {
			await decide('s0', 'review.approved', 13);
			await shipTyped('p2', hours);
			const result = await decide('s1', 'review.approved', Number(hours));
			expect(result).toContain('SUBMISSION_APPROVAL_HELD');
			expect(submissions[1]!.hoursHold).toMatchObject({
				kind: 'typedHours',
				paidHours: 13,
				suggestedHours: suggested,
				ships: [{ id: 's0' }]
			});
			expect(total()).toBe(creditsForHours(13));
		});
	}

	test('an admin can confirm the new hours', async () => {
		await decide('s0', 'review.approved', 13);
		await shipTyped('p2', '20');
		const row = submissions[1]!;
		await expect(awardHourLimit(db as never, row as never)).rejects.toThrow('confirm how much');
		await awardHourLimit(db as never, row as never, { hoursConfirmed: true });
	});

	test('with both waiting the first pays and the second is held', async () => {
		await shipTyped('p2', '13');
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_ACCEPTED');
		expect(await decide('s0', 'review.approved', 13)).toContain('SUBMISSION_APPROVAL_HELD');
		expect(total()).toBe(creditsForHours(13));
	});

	test('the same journal link with another repo is held', async () => {
		await decide('s0', 'review.approved', 13);
		second().githubUrl = 'https://github.com/example/another';
		second().journalUrl = 'https://GitHub.com/example/game/blob/main/journal.md?plain=1#top';
		await shipTyped('p2', '13');
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_APPROVAL_HELD');
	});

	function makeDifferent(startedAt: Date, githubUrl: string | null) {
		projects[0]!.createdAt = new Date('2026-08-01T00:00:00Z');
		second().createdAt = startedAt;
		Object.assign(second(), {
			githubUrl: githubUrl ?? 'https://github.com/example/another',
			journalUrl: 'https://github.com/example/another/blob/main/journal.md'
		});
	}
	const longAgo = new Date('2026-08-02T00:00:00Z');

	test('another repo in later weeks is paid as before', async () => {
		await decide('s0', 'review.approved', 13);
		at('s0', '2026-09-01');
		makeDifferent(new Date('2026-09-05T00:00:00Z'), null);
		await shipTyped('p2', '13');
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_ACCEPTED');
	});

	for (const missing of [false, true]) {
		test(`${missing ? 'a missing' : 'another'} repo in the same weeks is a question with the full number`, async () => {
			await decide('s0', 'review.approved', 13);
			makeDifferent(longAgo, null);
			await shipTyped('p2', '9');
			if (missing) {
				second().githubUrl = null;
				submissions[1]!.url = null;
			}
			expect(await decide('s1', 'review.approved', 9)).toContain('SUBMISSION_APPROVAL_HELD');
			const { hoursHold } = submissions[1]!;
			expect(hoursHold).toMatchObject({ kind: 'typedHours', suggestedHours: 9, typedHours: 9 });
			expect(hoursHold.ships).toMatchObject([{ id: 's0', hours: 13 }]);
			expect(hoursHold.reason).toContain('Pay this if it is different work.');
		});
	}

	test('other ways to write the same repo link still match', async () => {
		await decide('s0', 'review.approved', 13);
		for (const link of [
			'http://github.com/example/game',
			'https://www.github.com/example/game/',
			'https://github.com/Example/GAME.git'
		]) {
			makeDifferent(longAgo, link);
			submissions.splice(1);
			await shipTyped('p2', '20');
			await decide('s1', 'review.approved', 20);
			expect(submissions[1]!.hoursHold.suggestedHours).toBe(7);
		}
	});

	test('time tracked on another repo is not asked about', async () => {
		await decide('s0', 'review.approved', 13);
		makeDifferent(longAgo, null);
		await shipTyped('p2', '9');
		Object.assign(submissions[1]!, {
			hackatimeWaived: false,
			hackatimeHours: 9,
			journalHours: null,
			hackatimeSourceUid: 'ht-maker',
			hackatimeSourceProjects: ['another'],
			hackatimeSourceStartDate: '2026-07-10'
		});
		expect(await decide('s1', 'review.approved', 9)).toContain('SUBMISSION_ACCEPTED');
	});

	const trackedFirst = {
		Hackatime: {
			hackatimeWaived: false,
			hackatimeHours: 13,
			journalHours: null,
			journalUrl: null,
			hackatimeSourceUid: 'ht-maker',
			hackatimeSourceProjects: ['other'],
			hackatimeSourceStartDate: '2026-07-10'
		},
		clips: { journalHours: null, journalUrl: null, measuredJournalSeconds: 13 * 3600 }
	};

	for (const [source, fields] of Object.entries(trackedFirst)) {
		for (const [hours, suggested] of [
			['13', 0],
			['18', 5]
		] as const) {
			test(`13h paid through ${source}, then ${hours}h typed on the same repo: suggests ${suggested}h`, async () => {
				await decide('s0', 'review.approved', 13);
				Object.assign(submissions[0]!, fields);
				await shipTyped('p2', hours);
				expect(await decide('s1', 'review.approved', Number(hours))).toContain(
					'SUBMISSION_APPROVAL_HELD'
				);
				expect(submissions[1]!.hoursHold).toMatchObject({
					kind: 'typedHours',
					paidHours: 13,
					typedHours: Number(hours),
					suggestedHours: suggested,
					ships: [{ id: 's0', hours: 13 }]
				});
				expect(total()).toBe(creditsForHours(13));
			});
		}

		test(`two different works in one repo, one paid through ${source}: the admin pays all 13h`, async () => {
			await decide('s0', 'review.approved', 13);
			Object.assign(submissions[0]!, fields);
			await shipTyped('p2', '13');
			await decide('s1', 'review.approved', 13);
			const row = submissions[1]! as never;
			expect(await changedQuestionHold(db as never, row)).toBeNull();
			expect(await awardHourLimit(db as never, row, { hoursConfirmed: true })).toBeNull();
		});
	}

	test('a tracked ship paid between the hold and the click makes the number old', async () => {
		await decide('s0', 'review.approved', 13);
		await shipTyped('p2', '20');
		await decide('s1', 'review.approved', 20);
		submissions.push({
			...submissions[0]!,
			...trackedFirst.Hackatime,
			id: 'extra',
			projectId: 'p3',
			hackatimeHours: 4,
			ariApprovedHours: 4
		});
		expect(await changedQuestionHold(db as never, submissions[1] as never)).toMatchObject({
			paidHours: 17,
			suggestedHours: 3
		});
	});

	test('a tracked ship on another repo is not subtracted, whatever the weeks', async () => {
		await decide('s0', 'review.approved', 13);
		Object.assign(submissions[0]!, trackedFirst.Hackatime);
		makeDifferent(longAgo, null);
		await shipTyped('p2', '13');
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_ACCEPTED');
	});

	const sources = {
		typed: (hours: number) => ({
			hackatimeWaived: true,
			hackatimeHours: null,
			journalHours: hours,
			measuredJournalSeconds: null
		}),
		Hackatime: (hours: number, name: string) => ({
			...trackedFirst.Hackatime,
			hackatimeHours: hours,
			hackatimeSourceProjects: [name]
		}),
		clips: (hours: number) => ({ ...trackedFirst.clips, measuredJournalSeconds: hours * 3600 })
	};
	type Source = keyof typeof sources;

	// s0 is paid as one source, then s1 is approved as another
	async function paidThenHeld(first: Source, then: Source, hours: number) {
		await decide('s0', 'review.approved', 13);
		Object.assign(submissions[0]!, sources[first](13, 'first'));
		await shipTyped('p2', String(hours));
		Object.assign(submissions[1]!, sources[then](hours, 'second'));
		if (then === 'clips') {
			journalEntries = [
				{
					userId: 'maker',
					projectId: 'p2',
					createdAt: new Date('2026-09-10T00:00:00Z'),
					updatedAt: new Date('2026-09-10T00:00:00Z'),
					unrecordedSeconds: hours * 3600,
					lapses: []
				}
			];
		}
		return decide('s1', 'review.approved', hours);
	}

	const payHeld = (hours: number) => {
		submissions[1]!.hoursHold.source = 'journalReview';
		return payHeldShip({ actorId: 'admin', actorIsSuperadmin: false, submissionId: 's1', hours });
	};

	for (const [first, then] of [
		['typed', 'Hackatime'],
		['typed', 'clips'],
		['Hackatime', 'clips'],
		['clips', 'Hackatime']
	] as const) {
		test(`13h paid from ${first}, then 13h from ${then}: held, 13h stays paid`, async () => {
			expect(await paidThenHeld(first, then, 13)).toContain('SUBMISSION_APPROVAL_HELD');
			expect(submissions[1]!.hoursHold).toMatchObject({
				kind: 'otherSource',
				paidHours: 13,
				ownHours: 13,
				typedHours: null,
				suggestedHours: 0,
				ships: [{ id: 's0', hours: 13 }]
			});
			expect(total()).toBe(creditsForHours(13));
		});

		test(`13h paid from ${first}, then 18h from ${then}: the admin pays the 5h suggested`, async () => {
			await paidThenHeld(first, then, 18);
			expect(submissions[1]!.hoursHold).toMatchObject({ kind: 'otherSource', suggestedHours: 5 });
			expect(await payHeld(19)).toMatchObject({ ok: false });
			expect(await payHeld(5)).toMatchObject({ ok: true });
			expect(total()).toBe(creditsForHours(13) + creditsForHours(5));
		});

		test(`two works in one repo, ${first} then ${then}: the admin pays all 13h`, async () => {
			await paidThenHeld(first, then, 13);
			expect(await payHeld(13)).toMatchObject({ ok: true });
			expect(total()).toBe(creditsForHours(13) * 2);
		});
	}

	for (const source of ['Hackatime', 'clips'] as const) {
		test(`two ${source} ships are not asked about`, async () => {
			expect(await paidThenHeld(source, source, 13)).toContain('SUBMISSION_ACCEPTED');
		});
	}

	test('another ship paid between the hold and the click pays nothing', async () => {
		await paidThenHeld('typed', 'Hackatime', 20);
		submissions.push({
			...submissions[0]!,
			id: 'extra',
			projectId: 'p3',
			journalHours: 4,
			ariApprovedHours: 4
		});
		expect(await payHeld(7)).toMatchObject({ ok: false });
		expect(total()).toBe(creditsForHours(13));
		expect(submissions[1]!.hoursHold).toMatchObject({ paidHours: 17, suggestedHours: 3 });
	});

	test('a confirmed number does not pay past the hours shared on one project', async () => {
		await paidThenHeld('typed', 'Hackatime', 18);
		submissions.push({
			...submissions[1]!,
			id: 'sameProject',
			status: 'ACCEPTED',
			creditsAwarded: 1,
			createdAt: new Date('2026-09-01T00:00:00Z'),
			hackatimeSourceProjects: ['older']
		});
		expect(await payHeld(5)).toMatchObject({ ok: false });
		expect(total()).toBe(creditsForHours(13));
		expect(submissions[1]!.hoursHold.kind).toBe('sharedHours');
	});

	test('typed hours on top of Hackatime can still be paid for different work', async () => {
		await decide('s0', 'review.approved', 13);
		await shipTyped('p2', '12');
		Object.assign(submissions[1]!, sources.Hackatime(1, 'second'), { journalHours: 12 });
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_APPROVAL_HELD');
		expect(submissions[1]!.hoursHold).toMatchObject({ ownHours: 13, suggestedHours: 0 });
		expect(await payHeld(13)).toMatchObject({ ok: true });
	});

	test("a teammate's ship is not held because of the owner's", async () => {
		await decide('s0', 'review.approved', 13);
		await shipTyped('p2', '13');
		Object.assign(submissions[1]!, sources.Hackatime(13, 'second'), { userId: 'mate' });
		submissions[1]!.hackatimeSourceUid = 'ht-mate';
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_ACCEPTED');
	});

	for (const [approved, suggested] of [
		[10, 10],
		[25, 17]
	] as const) {
		test(`13h paid elsewhere, ${approved} of 30h approved: suggests ${suggested}h`, async () => {
			await decide('s0', 'review.approved', 13);
			await shipTyped('p2', '30');
			await decide('s1', 'review.approved', approved);
			expect(submissions[1]!.hoursHold).toMatchObject({
				typedHours: 30,
				approvedHours: approved,
				suggestedHours: suggested
			});
			expect(submissions[1]!.hoursHold.reason).toContain(`The review approved ${approved}h.`);
		});
	}

	for (const first of Object.keys(sources) as Source[]) {
		for (const then of Object.keys(sources) as Source[]) {
			if (first === then && first !== 'typed') continue;
			test(`third ship, ${first} then ${then}: the 3 new hours are suggested`, async () => {
				await paidThenHeld(first, then, 18);
				expect(await payHeld(5)).toMatchObject({ ok: true });
				at('s0', '2026-08-20');
				at('s1', '2026-09-05');
				const second = submissions[1]!;
				submissions.push({
					...second,
					id: 's2',
					status: 'SUBMITTED',
					creditsAwarded: null,
					hoursHold: null,
					ariApprovedHours: null,
					// a typed number is the total, tracked and clip time is only what is new
					reshipBaselineHours: then === 'typed' ? 5 : 18,
					countedShipIds: ['s1'],
					createdAt: new Date('2026-10-01T00:00:00Z'),
					...(then === 'typed' ? { journalHours: 21 } : {}),
					...(then === 'Hackatime' ? { hackatimeHours: 3 } : {}),
					...(then === 'clips' ? { measuredJournalSeconds: 3 * 3600 } : {})
				});
				if (then === 'clips') {
					const [written] = journalEntries;
					written!.createdAt = written!.updatedAt = new Date('2026-09-01T00:00:00Z');
					const later = new Date('2026-09-20T00:00:00Z');
					journalEntries.push({
						...written!,
						createdAt: later,
						updatedAt: later,
						unrecordedSeconds: 3 * 3600
					});
				}
				expect(await decide('s2', 'review.approved', 21)).toContain('SUBMISSION_APPROVAL_HELD');
				expect(submissions[2]!.hoursHold).toMatchObject({ suggestedHours: 3 });
				if (then !== 'typed') {
					expect(submissions[2]!.hoursHold).toMatchObject({ paidHours: 0, ownHours: 3 });
					expect(submissions[2]!.hoursHold.reason).toContain("before this project's last paid ship");
				}
			});
		}
	}

	for (const then of ['typed', 'Hackatime'] as const) {
		test(`13h paid elsewhere, 10 of 30h ${then} approved: 10h is suggested and paid`, async () => {
			await decide('s0', 'review.approved', 13);
			Object.assign(submissions[0]!, sources[then === 'typed' ? 'Hackatime' : 'typed'](13, 'first'));
			await shipTyped('p2', '30');
			Object.assign(submissions[1]!, sources[then](30, 'second'));
			await decide('s1', 'review.approved', 10);
			expect(submissions[1]!.hoursHold).toMatchObject({ approvedHours: 10, suggestedHours: 10 });
			expect(submissions[1]!.hoursHold.reason).toContain('The review approved 10h.');
			expect(await payHeld(10)).toMatchObject({ ok: true });
			expect(total()).toBe(creditsForHours(13) + creditsForHours(10));
		});
	}

	// a teammate's row on a journal link team ship: no hours until the review gives them
	const noTimeOfItsOwn = {
		hackatimeWaived: true,
		hackatimeHours: null,
		journalHours: null,
		journalUrl: null,
		measuredJournalSeconds: null,
		teamLeadSubmissionId: 's0'
	};

	for (const source of ['Hackatime', 'clips', 'typed'] as const) {
		test(`13h paid from ${source}, then 13h approved on a row without time: held`, async () => {
			await decide('s0', 'review.approved', 13);
			Object.assign(submissions[0]!, sources[source](13, 'first'));
			await shipTyped('p2', '13');
			Object.assign(submissions[1]!, noTimeOfItsOwn);
			expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_APPROVAL_HELD');
			expect(submissions[1]!.hoursHold).toMatchObject({
				kind: 'otherSource',
				ownHours: 13,
				approvedHours: 13,
				paidHours: 13,
				suggestedHours: 0
			});
			expect(total()).toBe(creditsForHours(13));
		});
	}

	test('a row without time paid earlier is taken off later clips', async () => {
		await decide('s0', 'review.approved', 13);
		Object.assign(submissions[0]!, noTimeOfItsOwn, { teamLeadSubmissionId: 'lead' });
		await shipTyped('p2', '18');
		Object.assign(submissions[1]!, sources.clips(18));
		await decide('s1', 'review.approved', 18);
		expect(submissions[1]!.hoursHold).toMatchObject({ paidHours: 13, suggestedHours: 5 });
	});

	test('two rows without time on the same repo are compared, and only with a figure', async () => {
		await decide('s0', 'review.approved', 13);
		Object.assign(submissions[0]!, noTimeOfItsOwn, { teamLeadSubmissionId: 'lead' });
		await shipTyped('p2', '13');
		Object.assign(submissions[1]!, noTimeOfItsOwn);
		const row = submissions[1]! as never;
		expect(await awardHourLimit(db as never, row)).toBeNull();
		await expect(awardHourLimit(db as never, row, { approvedHours: 13 })).rejects.toMatchObject({
			hold: { kind: 'otherSource', paidHours: 13, suggestedHours: 0 }
		});
	});

	test('a row without time and no paid ship elsewhere is paid as before', async () => {
		await decide('s0', 'review.changes');
		await shipTyped('p2', '13');
		Object.assign(submissions[1]!, noTimeOfItsOwn);
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_ACCEPTED');
	});

	test("another maker's paid hours are not compared", async () => {
		await decide('s0', 'review.approved', 13);
		submissions[0]!.userId = 'mate';
		await shipTyped('p2', '13');
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_ACCEPTED');
	});

	test('changing the repo link before deleting does not hide the older ship', async () => {
		await decide('s0', 'review.changes');
		Object.assign(projects[0]!, {
			githubUrl: 'https://github.com/example/renamed',
			deletedAt: new Date()
		});
		await shipTyped('p2', '13');
		await decide('s1', 'review.approved', 13);
		submissions[0]!.status = 'SUBMITTED';
		submissions[0]!.journalUrl = null;
		expect(await decide('s0', 'review.approved', 13)).toContain('SUBMISSION_APPROVAL_HELD');
		expect(total()).toBe(creditsForHours(13));
	});

	test('a stored demo link never counts as a repo', async () => {
		await decide('s0', 'review.approved', 13);
		at('s0', '2026-09-01');
		makeDifferent(new Date('2026-09-05T00:00:00Z'), null);
		await shipTyped('p2', '13');
		for (const row of submissions) row.url = 'https://example.test/games/demo';
		expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_ACCEPTED');
	});
});

describe('a first journal ship from before the time was stored', () => {
	beforeEach(() => {
		journalProject();
		journalEntries = [];
		Object.assign(submissions[0]!, {
			status: 'SUBMITTED',
			creditsAwarded: null,
			ariApprovedHours: null,
			journalHours: null,
			measuredJournalSeconds: null
		});
	});

	test('is paid in full while its entries are untouched', async () => {
		entry('2026-08-10', 6);
		expect(await decide('first', 'review.approved', 6)).toContain('SUBMISSION_ACCEPTED');
		expect(total()).toBe(creditsForHours(6));
	});
	test('is never paid above what its entries hold', async () => {
		entry('2026-08-10', 6);
		await decide('first', 'review.approved', 9);
		expect(total()).toBe(creditsForHours(6));
	});
	for (const [left, hours] of [
		['are gone', 0],
		['were replaced by typed time', 6]
	] as const) {
		test(`is held when its clips ${left}`, async () => {
			entry('2026-08-10', hours);
			journalEntries[0]!.updatedAt = new Date('2026-09-10T00:00:00Z');
			expect(await decide('first', 'review.approved', 6)).toContain('SUBMISSION_APPROVAL_HELD');
			expect(paid).toEqual([]);
		});
	}
	test('is paid as before when it has no entries at all', async () => {
		expect(await decide('first', 'review.approved', 6)).toContain('SUBMISSION_ACCEPTED');
	});
	describe('on a team', () => {
		beforeEach(() => {
			submissions.push({
				...submissions[0]!,
				id: 'mateRow',
				userId: 'mate',
				teamLeadSubmissionId: 'first'
			});
			entry('2026-08-10', 1);
			journalEntries[0]!.userId = 'mate';
		});

		test("a teammate's own entry does not cap hours from the lead's journal link", async () => {
			submissions[0]!.journalUrl = 'https://github.com/example/game/blob/main/journal.md';
			await decide('mateRow', 'review.approved', 5);
			expect(submissions[1]!.ariApprovedHours).toBe(5);
		});
		test('nor does an entry without time hold it', async () => {
			submissions[0]!.journalUrl = 'https://github.com/example/game/blob/main/journal.md';
			journalEntries[0]!.unrecordedSeconds = 0;
			expect(await decide('mateRow', 'review.approved', 5)).toContain('SUBMISSION_ACCEPTED');
			expect(submissions[1]!.ariApprovedHours).toBe(5);
		});
		test('entries that never held time do not hold a teammate', async () => {
			journalEntries[0]!.unrecordedSeconds = 0;
			expect(await decide('mateRow', 'review.approved', 4)).toContain('SUBMISSION_ACCEPTED');
			expect(submissions[1]!.ariApprovedHours).toBe(4);
		});
		test('a teammate timed by their entries is still capped', async () => {
			await decide('mateRow', 'review.approved', 5);
			expect(submissions[1]!.ariApprovedHours).toBe(1);
		});
	});
});

describe('a paid project made again with a link into the same repo', () => {
	const repo = 'https://github.com/example/game';
	const folder = `${repo}/tree/main/src`;
	const journalUrl = `${repo}/blob/main/journal.md`;
	const links = [
		['whole repo, then a folder', repo, folder],
		['a folder, then the whole repo', folder, repo],
		['whole repo, then a file', repo, `${repo}/blob/main/README.md`],
		['a file, then a folder', `${repo}/blob/main/README.md`, folder],
		['a folder, then one inside it', folder, `${folder}/levels`],
		['a folder, then a file in it', folder, `${folder}/main.ts`.replace('tree', 'blob')]
	] as const;

	const journalOf = (projectId: string, day: string, hours: number) => ({
		userId: 'maker',
		projectId,
		createdAt: new Date(`${day}T00:00:00Z`),
		updatedAt: new Date(`${day}T00:00:00Z`),
		unrecordedSeconds: hours * 3600,
		lapses: []
	});

	beforeEach(() => {
		submissions = [];
		beats = {
			game: [
				['2026-08-10', 8],
				['2026-09-10', 3]
			],
			renamed: [
				['2026-08-10', 8],
				['2026-09-10', 3]
			]
		};
	});

	async function payFirst(link: string, fields: Row = {}, hours = 8) {
		Object.assign(projects[0]!, { githubUrl: link, ...fields });
		if (fields.track) claims = [];
		const sent = await ship(undefined, { projectId: 'p1', journalHours: String(hours) });
		expect(sent?.error).toBeUndefined();
		// only what was tracked by then
		if (!fields.track) submissions[0]!.hackatimeHours = hours;
		await decide('s0', 'review.approved', hours);
		at('s0', '2026-09-01');
		expect(total()).toBe(creditsForHours(hours));
	}

	function again(link: string, names: string[], deleted = true) {
		projects.push({
			...structuredClone(projects[0]!),
			id: 'p2',
			githubUrl: link,
			createdAt: new Date('2026-09-02T00:00:00Z'),
			hackatimeProjects: names,
			members: [{ projectId: 'p2', userId: 'maker', role: 'OWNER' }]
		});
		if (deleted) projects[0]!.deletedAt = new Date('2026-09-02T00:00:00Z');
		claims = names.map((name) => ({ userId: 'maker', projectId: 'p2', name }));
	}

	const shipSecond = (journalHours = '18') => ship(undefined, { projectId: 'p2', journalHours });

	for (const [name, before, now] of links) {
		for (const hackatimeName of ['game', 'renamed']) {
			test(`${name}, tracked as ${hackatimeName}: only the 3 new hours are paid`, async () => {
				await payFirst(before);
				again(now, [hackatimeName]);
				if (hackatimeName === 'renamed') beats.game!.pop();
				expect((await shipSecond())?.error).toBeUndefined();
				expect(submissions[1]).toMatchObject({ reshipBaselineHours: 8, countedShipIds: ['s0'] });
				expect(await decide('s1', 'review.approved', 11)).toContain('SUBMISSION_ACCEPTED');
				expect(total()).toBe(creditsForHours(8) + creditsForHours(3));
			});
		}

		test(`${name}, journal clips: only the new entries are paid`, async () => {
			journalEntries = [journalOf('p1', '2026-08-10', 8), journalOf('p2', '2026-09-10', 3)];
			await payFirst(before, { track: 'hardware', hackatimeProjects: [] });
			again(now, []);
			expect((await shipSecond())?.error).toBeUndefined();
			expect(await decide('s1', 'review.approved', 11)).toContain('SUBMISSION_ACCEPTED');
			expect(total()).toBe(creditsForHours(8) + creditsForHours(3));
		});

		for (const deleted of [true, false]) {
			test(`${name}, typed, ${deleted ? 'deleted' : 'both live'}: an admin is asked for the 5 new hours`, async () => {
				await payFirst(before, { track: 'hardware', hackatimeProjects: [], journalUrl }, 13);
				again(now, [], deleted);
				projects[1]!.journalUrl = `${repo}/blob/main/second.md`;
				expect((await shipSecond())?.error).toBeUndefined();
				expect(await decide('s1', 'review.approved', 18)).toContain('SUBMISSION_APPROVAL_HELD');
				expect(submissions[1]!.hoursHold).toMatchObject({
					kind: 'typedHours',
					paidHours: 13,
					suggestedHours: 5
				});
				expect(total()).toBe(creditsForHours(13));
			});
		}
	}

	test('held once, it can be rejected and shipped again for the new hours', async () => {
		await payFirst(repo);
		submissions[0]!.status = 'SUBMITTED';
		submissions[0]!.creditsAwarded = null;
		again(folder, ['renamed']);
		beats.game!.pop();
		expect((await shipSecond())?.error).toBeUndefined();
		submissions[0]!.status = 'ACCEPTED';
		submissions[0]!.creditsAwarded = 1;
		expect(await decide('s1', 'review.approved', 11)).toContain('SUBMISSION_APPROVAL_HELD');
		await decide('s1', 'review.rejected');
		expect((await shipSecond())?.error).toBeUndefined();
		expect(await decide('s2', 'review.approved', 11)).toContain('SUBMISSION_ACCEPTED');
		expect(total()).toBe(creditsForHours(8) + creditsForHours(3));
	});

	for (const [first, second] of [
		['firmware', 'pcb'],
		['game', 'game2']
	]) {
		test(`${first} then ${second}, typed: a question with the full number, whatever the weeks`, async () => {
			const inFolder = (name: string) => `${repo}/tree/main/${name}`;
			const hardware = { track: 'hardware', hackatimeProjects: [], journalUrl };
			await payFirst(inFolder(first!), hardware, 13);
			again(inFolder(second!), []);
			projects[1]!.journalUrl = `${repo}/blob/main/second.md`;
			expect((await shipSecond('13'))?.error).toBeUndefined();
			expect(submissions[1]!.reshipBaselineHours).toBeUndefined();
			expect(await decide('s1', 'review.approved', 13)).toContain('SUBMISSION_APPROVAL_HELD');
			const { hoursHold } = submissions[1]!;
			expect(hoursHold).toMatchObject({ kind: 'typedHours', paidHours: 0, suggestedHours: 13 });
			expect(hoursHold.ships).toMatchObject([{ id: 's0', hours: 13 }]);
			expect(hoursHold.reason).toContain('another folder of the same repo');
			expect(hoursHold.reason).not.toContain('in the same weeks');
			await awardHourLimit(db as never, submissions[1] as never, { hoursConfirmed: true });
		});
	}

	test('two folders tracked on Hackatime under their own names are both paid', async () => {
		await payFirst(folder);
		again(`${repo}/tree/main/other`, ['renamed']);
		expect((await shipSecond())?.error).toBeUndefined();
		expect(await decide('s1', 'review.approved', 11)).toContain('SUBMISSION_ACCEPTED');
	});

	test('one paid repo split into two folder projects: both can ship their new hours', async () => {
		await payFirst(repo);
		again(folder, ['game']);
		expect((await shipSecond())?.error).toBeUndefined();
		await decide('s1', 'review.approved', 11);
		projects.push({
			...structuredClone(projects[1]!),
			id: 'p3',
			githubUrl: `${repo}/tree/main/other`,
			hackatimeProjects: ['tools'],
			members: [{ projectId: 'p3', userId: 'maker', role: 'OWNER' }]
		});
		claims.push({ userId: 'maker', projectId: 'p3', name: 'tools' });
		beats.tools = [['2026-09-12', 4]];
		expect((await ship(undefined, { projectId: 'p3' }))?.error).toBeUndefined();
		expect(await decide('s2', 'review.approved', 4)).toContain('SUBMISSION_ACCEPTED');
		expect(total()).toBe(creditsForHours(8) + creditsForHours(3) + creditsForHours(4));
	});

	test('unlinking Hackatime on the remade project does not allow typed hours', async () => {
		await payFirst(repo);
		again(folder, []);
		Object.assign(projects[1]!, { track: 'hardware', journalUrl });
		const result = await ship([], { projectId: 'p2', journalHours: '8' });
		expect(result?.error).toBeDefined();
		expect(submissions).toHaveLength(1);
	});

	test('a repo link changed after shipping is still a ship again', async () => {
		await payFirst(repo);
		again(folder, ['game']);
		projects[0]!.githubUrl = 'https://github.com/example/moved';
		expect((await shipSecond())?.error).toBeUndefined();
		expect(await decide('s1', 'review.approved', 11)).toContain('SUBMISSION_ACCEPTED');
		expect(total()).toBe(creditsForHours(8) + creditsForHours(3));
	});

	test('a paid name is refused for another folder and another repo', async () => {
		await payFirst(folder);
		again(`${repo}/tree/main/other`, ['game']);
		expect((await shipSecond())?.error).toContain('already paid on an earlier project');
		projects[1]!.githubUrl = 'https://github.com/example/another';
		expect((await shipSecond())?.error).toContain('already paid on an earlier project');
		expect(submissions).toHaveLength(1);
	});

	test('a name linked with the folder link is refused once the repo is changed', async () => {
		await payFirst(repo);
		again(folder, ['game']);
		projects[1]!.githubUrl = 'https://github.com/example/another';
		expect((await shipSecond())?.error).toContain('already paid on an earlier project');
		expect(total()).toBe(creditsForHours(8));
	});

	test('a paid ship that is not approved still keeps its name', async () => {
		await payFirst(repo);
		submissions[0]!.status = 'REJECTED';
		again(folder, ['game']);
		expect((await shipSecond())?.error).toContain('already paid on an earlier project');
	});
});

describe('names of a member taken off a team', () => {
	const linked = () => claims.map((claim) => claim.name).sort();
	const leave = () => closeMembershipLeftovers(db as never, 'p1', 'maker');

	// taken off p1, then ships the same name on a project of their own
	const shipElsewhere = async () => {
		projects.push({
			...structuredClone(projects[0]!),
			id: 'p2',
			githubUrl: 'https://github.com/example/own',
			members: [{ projectId: 'p2', userId: 'maker', role: 'OWNER' }]
		});
		projects[0]!.members = [];
		await claimHackatimeNames(db as never, 'maker', 'p2', ['game']);
		return ship(undefined, { projectId: 'p2' });
	};

	beforeEach(() => {
		claims.push({ userId: 'maker', projectId: 'p1', name: 'spare' });
	});

	test('linked while the team ship waited: freed, shipped elsewhere and paid once', async () => {
		submissions = [];
		beats.game = [['2026-08-10', 8]];
		await leave();
		expect(linked()).toEqual([]);
		expect(projects[0]!.hackatimeProjects).toEqual(['game']);
		expect((await shipElsewhere())?.error).toBeUndefined();
		await decide('s0', 'review.approved', 8);
		expect(total()).toBe(creditsForHours(8));
	});

	test('a name their paid ship counted stays theirs on this project', async () => {
		submissions[0]!.hackatimeSourceProjects = ['Game'];
		await leave();
		expect(linked()).toEqual(['game']);
		await expect(shipElsewhere()).rejects.toThrow('already linked');
	});

	test('a name their waiting ship counted stays', async () => {
		Object.assign(submissions[0]!, { status: 'SUBMITTED', creditsAwarded: null });
		await leave();
		expect(linked()).toEqual(['game']);
	});

	test('a sent back ship frees its name, and the two are never both paid', async () => {
		Object.assign(submissions[0]!, { status: 'REJECTED', creditsAwarded: null });
		await leave();
		expect(linked()).toEqual([]);
		expect((await shipElsewhere())?.error).toBeUndefined();
		submissions[0]!.status = 'SUBMITTED';
		await decide('first', 'review.approved', 5);
		await decide('s1', 'review.approved', 8);
		await decide('first', 'review.approved', 5);
		expect(paid.length).toBe(1);
	});

	test('once paid elsewhere, the sent back ship is not paid on top', async () => {
		Object.assign(submissions[0]!, { status: 'REJECTED', creditsAwarded: null });
		await leave();
		await shipElsewhere();
		await decide('s1', 'review.approved', 8);
		submissions[0]!.status = 'SUBMITTED';
		await decide('first', 'review.approved', 5);
		expect(paid.map(([id]) => id)).toEqual(['s1']);
	});

	test('an old ship that does not say what it counted keeps every name', async () => {
		submissions[0]!.hackatimeSourceProjects = [];
		await leave();
		expect(linked()).toEqual(['game', 'spare']);
	});
});
