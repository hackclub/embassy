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
		if (key === 'project') return matches(row.project ?? {}, value.is);
		if (key === 'user') return true;
		if (value && typeof value === 'object' && !(value instanceof Date)) {
			if ('not' in value) return (row[key] ?? null) !== value.not;
			if ('in' in value) return value.in.includes(row[key]);
			if ('notIn' in value) return !value.notIn.includes(row[key]);
			if ('lt' in value) return row[key] < value.lt;
			if ('lte' in value) return row[key] <= value.lte;
			if ('gt' in value) return row[key] > value.gt;
			if ('hasSome' in value) return value.hasSome.some((v: string) => row[key]?.includes(v));
			if ('isEmpty' in value) return !row[key]?.length === value.isEmpty;
		}
		return (row[key] ?? null) === value;
	});
}

const copyOf = (row: Row | undefined) => (row ? { ...row } : null);

const table = (rows: () => Row[]) => ({
	findFirst: async ({ where }: Row) => copyOf(rows().find((row) => matches(row, where))),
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
	projectHackatimeClaim: table(() => claims),
	submission: {
		...table(() => submissions),
		create: async ({ data }: Row) => {
			const row = {
				id: `s${submissions.length}`,
				status: 'SUBMITTED',
				creditsAwarded: null,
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
			hackatimeUid: linkedUid(where.id)
		})
	},
	orgMember: { findFirst: async () => null },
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

mock.module('@/lib/prisma', () => ({ prisma: db }));
mock.module('@/lib/journal-fetch', () => ({
	fetchJournal: async () => ({ ok: true, markdown: '# journal' })
}));
let dips: Row[];
let linkedUid: (userId: string) => string;
let missingNames: string[];
let unlinked: boolean;
mock.module('@/lib/hackatime', () => ({
	logLinkEvent: async () => {},
	getLinkedAccount: async (userId: string) =>
		unlinked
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
mock.module('@/lib/review', () => ({ sendSubmissionToReview: async () => ({ ok: true }) }));
mock.module('@/lib/review-platform', () => ({ isReviewEnabled: () => false }));
mock.module('@/lib/shoutouts/enqueue', () => ({ enqueueShipShoutout: async () => {} }));
mock.module('next/cache', () => ({ revalidatePath() {}, unstable_cache: <T>(fn: T) => fn }));
mock.module('next/navigation', () => ({
	redirect() {
		throw new Error('unexpected redirect');
	}
}));
process.env.FEATURE_SUBMISSIONS = 'true';

const { submitProjectAction } = await import('@/app/actions/submissions');
const { entriesOfShip } = await import('@/lib/journalWindow');
const { reshipHourLimit } = await import('@/lib/reshipCap');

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

function approve() {
	for (const row of submissions) row.status = 'ACCEPTED';
}

function snapshot() {
	return structuredClone({ submissions, projects, claims });
}

// the double dip check writes its three fields on every ship, also one that then fails
function withoutDoubleDip(state: ReturnType<typeof snapshot>) {
	for (const project of state.projects) {
		delete project.doubleDipYsws;
		delete project.doubleDipMatchedOn;
		delete project.doubleDipCheckedAt;
	}
	return state;
}

beforeEach(() => {
	signedIn = 'maker';
	quotaLeft = true;
	dips = [];
	linkedUid = (userId) => `ht-${userId}`;
	missingNames = [];
	unlinked = false;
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

describe('hours on a reship', () => {
	test('old time on a newly linked project is not new', async () => {
		expect((await ship(['game', 'site']))?.error).toBeUndefined();
		expect(submissions[1]!.hackatimeHours).toBe(4);
		expect(submissions[1]!.reshipBaselineHours).toBe(5);
	});

	test('the later start date still holds on the reship after that', async () => {
		await ship(['game', 'site']);
		approve();
		submissions[1]!.createdAt = new Date('2026-10-01T12:00:00Z');
		expect((await ship())?.error).toContain('at least 2 new hours');
		beats.site!.push(['2026-10-05', 2]);
		expect((await ship())?.error).toBeUndefined();
		expect(submissions[2]!.hackatimeHours).toBe(2);
	});

	test('one failed read fails the whole ship', async () => {
		failedStarts.add('2026-09-02');
		expect((await ship(['game', 'site']))?.error).toContain("Couldn't reach Hackatime");
		expect(submissions).toHaveLength(1);
	});
});

describe('what a reship may change', () => {
	test('a counted project cannot be unlinked', async () => {
		const before = snapshot();
		expect((await ship(['site']))?.error).toContain('has to stay linked');
		expect(snapshot()).toEqual(before);
	});

	test('a ship that fails changes nothing', async () => {
		beats = { game: [['2026-08-10', 5]], site: [['2026-09-10', 1]] };
		const before = snapshot();
		const result = await ship(['game', 'site'], {
			demoUrl: 'https://example.test/new',
			description: 'Changed'
		});
		expect(result?.error).toContain('at least 2 new hours');
		expect(withoutDoubleDip(snapshot())).toEqual(before);
	});

	test('new links wait on the submission', async () => {
		await ship(['game', 'site'], {
			demoUrl: 'https://example.test/new',
			thumbnailUrl: 'https://example.test/new.png',
			description: 'Changed',
			githubUrl: 'https://github.com/example/other',
			noteForReviewer: 'Added levels.'
		});
		expect(submissions[1]!.shippedDemoUrl).toBe('https://example.test/new');
		expect(submissions[1]!.shippedThumbnailUrl).toBe('https://example.test/new.png');
		expect(projects[0]!.demoUrl).toBe('https://example.test/old');
		expect(projects[0]!.thumbnailUrl).toBeNull();
		expect(projects[0]!.description).toBe('A game');
		expect(projects[0]!.githubUrl).toBe('https://github.com/example/game');
		expect(projects[0]!.hackatimeProjects).toEqual(['game', 'site']);
		expect(claims.map((claim) => claim.name)).toEqual(['game', 'site']);
		expect(submissions[1]!.noteForReviewer).toBe('Added levels.');
		expect(submissions[0]!.hackatimeSourceProjects).toEqual(['game']);
	});

	test("a project claimed by another of the maker's projects is refused", async () => {
		claims.push({ userId: 'maker', projectId: 'p2', name: 'Site' });
		const before = snapshot();
		expect((await ship(['game', 'site']))?.error).toContain('already linked');
		expect(withoutDoubleDip(snapshot())).toEqual(before);
	});

	test("a project on another project's submission is refused", async () => {
		submissions.push({
			id: 'other',
			userId: 'maker',
			projectId: 'p2',
			status: 'ACCEPTED',
			hackatimeSourceUid: 'ht-maker',
			hackatimeSourceProjects: ['site'],
			hackatimeSourceStartDate: '2026-07-10'
		});
		expect((await ship(['game', 'site']))?.error).toContain('already reserved');
		expect(submissions).toHaveLength(2);
		expect(claims).toHaveLength(1);
	});

	test('a review that lands between reading the hours and saving is refused', async () => {
		duringRead = () => {
			duringRead = () => {};
			submissions.push({
				...submissions[0],
				id: 'second',
				hackatimeHours: 1,
				ariApprovedHours: 1,
				createdAt: new Date('2026-09-05T12:00:00Z')
			});
		};
		const result = await ship(['game', 'site'], { demoUrl: 'https://example.test/new' });
		expect(result?.error).toContain('A review just came in');
		expect(submissions.map((row) => row.id)).toEqual(['first', 'second']);
		expect(projects[0]!.demoUrl).toBe('https://example.test/old');
		expect(claims).toHaveLength(1);
	});

	test('two ships at once make one', async () => {
		const results = await Promise.all([ship(), ship()]);
		expect(results.filter((result) => result?.error)).toHaveLength(1);
		expect(submissions).toHaveLength(2);
	});
});

describe('teams and hardware', () => {
	test("a teammate's added project goes to their claims only", async () => {
		projects[0]!.members.push({ projectId: 'p1', userId: 'mate', role: 'MEMBER' });
		claims.push({ userId: 'mate', projectId: 'p1', name: 'art' });
		submissions.push({
			...submissions[0],
			id: 'mateFirst',
			userId: 'mate',
			hackatimeSourceUid: 'ht-mate',
			hackatimeSourceProjects: ['art']
		});
		beats.art = [['2026-09-10', 3]];
		beats.sound = [
			['2026-08-10', 9],
			['2026-09-10', 4]
		];
		signedIn = 'mate';
		expect((await ship(['art', 'sound']))?.error).toBeUndefined();
		expect(submissions.at(-1)!.hackatimeHours).toBe(2);
		expect(projects[0]!.hackatimeProjects).toEqual(['game']);
		const mine = claims.filter((claim) => claim.userId === 'mate').map((claim) => claim.name);
		expect(mine).toEqual(['art', 'sound']);
	});

	test('hardware with a journal link types its hours', async () => {
		Object.assign(projects[0]!, {
			track: 'hardware',
			hackatimeProjects: [],
			journalUrl: 'https://github.com/example/game/blob/main/journal.md'
		});
		claims = [];
		submissions[0]!.hackatimeSourceProjects = [];
		expect((await ship(undefined, { journalHours: '1' }))?.error).toBeUndefined();
		expect(submissions[1]!.hackatimeWaived).toBe(true);
	});

	test('unlinking Hackatime does not turn counted hardware into typed hours', async () => {
		Object.assign(projects[0]!, {
			track: 'hardware',
			journalUrl: 'https://github.com/example/game/blob/main/journal.md'
		});
		unlinked = true;
		expect((await ship(undefined, { journalHours: '40' }))?.error).toContain('Link your Hackatime');
		expect(submissions).toHaveLength(1);
	});

});

describe('a member shipping an approved project for the first time', () => {
	beforeEach(() => {
		projects[0]!.members.push({ projectId: 'p1', userId: 'mate', role: 'MEMBER' });
		signedIn = 'mate';
	});
	const changes = {
		githubUrl: 'https://github.com/mate/other',
		demoUrl: 'https://example.test/mate',
		description: 'Mine now'
	};

	test('a ship that fails leaves the project alone', async () => {
		const before = snapshot();
		expect((await ship(undefined, changes))?.error).toBeDefined();
		expect(snapshot()).toEqual(before);
	});

	test('a ship that goes through only brings its new link', async () => {
		claims.push({ userId: 'mate', projectId: 'p1', name: 'art' });
		beats.art = [['2026-08-10', 4]];
		dips = [{ ysws: 'Other Program', matchedOn: 'demo_url' }];
		const before = structuredClone(projects[0]);
		expect((await ship(undefined, changes))?.error).toBeUndefined();
		const [after] = withoutDoubleDip(snapshot()).projects;
		expect({ ...after, unclaimedSeconds: 0 }).toEqual({ ...before!, unclaimedSeconds: 0 });
		const row = submissions[1]!;
		expect(row.hackatimeHours).toBe(4);
		expect(row.shippedDemoUrl).toBe('https://example.test/mate');
		expect(row.noteForReviewer).toBeUndefined();
	});
});

describe('linking another Hackatime account', () => {
	beforeEach(() => {
		linkedUid = (userId) => `other-${userId}`;
	});

	test('names counted under the old account stay locked', async () => {
		expect((await ship(['site']))?.error).toContain('has to stay linked');
	});
	test('a counted name missing on the new account is refused by name', async () => {
		missingNames = ['game'];
		expect((await ship())?.error).toContain("game isn't on your Hackatime account");
	});
	test('old hours are not subtracted from time that starts after them', async () => {
		await ship();
		expect(submissions[1]!.hackatimeHours).toBe(3);
		expect(submissions[1]!.reshipBaselineHours).toBe(5);
		approve();
		submissions[1]!.createdAt = new Date('2026-10-01T12:00:00Z');
		beats.game!.push(['2026-10-05', 2]);
		expect((await ship())?.error).toBeUndefined();
		expect(submissions[2]!.hackatimeHours).toBe(2);
	});
});

describe('journal time', () => {
	beforeEach(() => {
		Object.assign(projects[0]!, { track: 'hardware', hackatimeProjects: [] });
		claims = [];
		Object.assign(submissions[0]!, { hackatimeSourceProjects: [], hackatimeWaived: true });
		journalEntries = [
			{
				userId: 'maker',
				projectId: 'p1',
				createdAt: new Date('2026-09-10T00:00:00Z'),
				updatedAt: new Date('2026-09-10T00:00:00Z'),
				unrecordedSeconds: 9000,
				lapses: []
			}
		];
	});

	test('the measured time is stored with the ship', async () => {
		expect((await ship())?.error).toBeUndefined();
		expect(submissions[1]!.measuredJournalSeconds).toBe(9000);
	});
	test('moving to Hackatime does not subtract the journal hours', async () => {
		journalEntries = [];
		Object.assign(projects[0]!, { track: 'software', hackatimeProjects: ['game'] });
		claims = [{ userId: 'maker', projectId: 'p1', name: 'game' }];
		expect((await ship())?.error).toBeUndefined();
		expect(submissions[1]!.hackatimeHours).toBe(3);
	});
	test('an entry that changes while the ship is saved refuses it', async () => {
		const readEntries = db.journalEntry.findMany;
		let reads = 0;
		db.journalEntry.findMany = async (query: Row) => {
			reads += 1;
			if (reads === 3) journalEntries[0]!.unrecordedSeconds = 7200;
			return readEntries(query);
		};
		try {
			expect((await ship())?.error).toContain('journal changed');
			expect(submissions).toHaveLength(1);
		} finally {
			db.journalEntry.findMany = readEntries;
		}
	});
	test("an entry dated ahead by another server's clock belongs to this ship only", async () => {
		const ahead = new Date(Date.now() + 2000);
		Object.assign(journalEntries[0]!, { createdAt: ahead, updatedAt: ahead });
		expect((await ship())?.error).toBeUndefined();
		const row = submissions[1]!;
		expect(+row.createdAt).toBeGreaterThanOrEqual(+ahead);
		const own = entriesOfShip(journalEntries as never[], submissions as never[], row.id);
		expect(own.counted).toHaveLength(1);
		expect(await reshipHourLimit(db as never, row as never)).toBe(2.5);
		approve();
		expect((await ship())?.error).toBeDefined();
		expect(submissions).toHaveLength(2);
	});
	test('a taken-back ship is counted again, once', async () => {
		journalEntries.unshift({
			...journalEntries[0],
			createdAt: new Date('2026-08-10T00:00:00Z'),
			unrecordedSeconds: 6 * 3600
		});
		await ship();
		approve();
		Object.assign(submissions[1]!, { createdAt: new Date('2026-09-20T12:00:00Z') });
		Object.assign(submissions[0]!, { status: 'REJECTED', creditsAwarded: null });
		expect((await ship())?.error).toBeUndefined();
		expect(submissions[2]!.measuredJournalSeconds).toBe(6 * 3600);
		expect(submissions[2]!.countedShipIds).toEqual(['s1']);
		approve();
		submissions[0]!.status = 'REJECTED';
		expect((await ship())?.error).toBeDefined();
		expect(submissions).toHaveLength(3);
	});
});

describe('an approval that lands during a ship', () => {
	test('an approval landing before the details are saved keeps the project as reviewed', async () => {
		submissions[0]!.status = 'REJECTED';
		const { count } = db.submission;
		db.submission.count = async (query: Row) => {
			const counted = await count(query);
			submissions[0]!.status = 'ACCEPTED';
			return counted;
		};
		try {
			const result = await ship(undefined, { demoUrl: 'https://example.test/new' });
			expect(result?.error).toContain('A review just came in');
			expect(projects[0]!.demoUrl).toBe('https://example.test/old');
		} finally {
			db.submission.count = count;
		}
	});
});
