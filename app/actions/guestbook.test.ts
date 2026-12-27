import { beforeEach, describe, expect, it, mock } from 'bun:test';

type Row = {
	id: string;
	profileUserId: string;
	visitorId: string;
	art: string;
	x: number;
	y: number;
	removedAt: Date | null;
	removedById?: string;
};
type Where = Partial<Omit<Row, 'visitorId'>> & { visitorId?: string | { not: string } };

let rows: Row[] = [];
let viewer: { id: string } | null = null;
let role = 'PARTICIPANT';
let maker: { userId: string; username: string; isPrivate: boolean } | null = null;
let enabled = true;
let allowed = true;
let named = new Map<string, string>();
const audits: string[] = [];
const settings: unknown[] = [];

const matching = (where: Where) =>
	rows.filter((row) =>
		Object.entries(where).every(([key, value]) =>
			value && typeof value === 'object' && 'not' in value
				? row[key as keyof Row] !== value.not
				: row[key as keyof Row] === value
		)
	);

const guestbookSticker = {
	count: async ({ where }: { where: Where }) => matching(where).length,
	findMany: async ({ where, skip, take }: { where: Where; skip: number; take: number }) =>
		matching(where)
			.toReversed()
			.slice(skip, skip + take),
	findUnique: async ({
		where
	}: {
		where: { id?: string; profileUserId_visitorId?: { profileUserId: string; visitorId: string } };
	}) => matching(where.profileUserId_visitorId ?? { id: where.id })[0] ?? null,
	updateMany: async ({ where, data }: { where: Where; data: Partial<Row> }) => {
		const found = matching(where);
		for (const row of found) Object.assign(row, data);
		return { count: found.length };
	},
	createMany: async ({ data }: { data: Omit<Row, 'id' | 'removedAt'>[] }) => {
		const fresh = data.filter(
			({ profileUserId, visitorId }) => matching({ profileUserId, visitorId }).length === 0
		);
		rows.push(...fresh.map((row) => ({ removedAt: null, ...row, id: `s${rows.length}` })));
		return { count: fresh.length };
	},
	deleteMany: async ({ where }: { where: Where }) => {
		const gone = matching(where);
		rows = rows.filter((row) => !gone.includes(row));
		return { count: gone.length };
	}
};
const database = {
	prisma: {
		guestbookSticker,
		makerProfile: {
			findUnique: async () => ({ guestbookEnabled: enabled }),
			updateMany: async (args: unknown) => settings.push(args)
		}
	}
};

mock.module('next/cache', () => ({ revalidatePath: () => {} }));
mock.module('@/lib/active-user', () => ({ getActiveUser: async () => viewer }));
mock.module('@/lib/audit', () => ({
	auditLog: async ({ action }: { action: string }) => audits.push(action)
}));
mock.module('@/lib/org', () => ({
	getCurrentUserWithRole: async () => viewer && { ...viewer, role },
	hasRole: (held: string) => held === 'ADMIN'
}));
mock.module('@/lib/rate-limit', () => ({
	RATE_LIMITS: { guestbook: {}, profileSwitch: {} },
	rateLimitIdentifier: async () => ({ allowed })
}));
mock.module('@/lib/profile/publicProfile', () => ({ findVisibleMaker: async () => maker }));
mock.module('@/lib/prisma', () => database);
mock.module('../prisma', () => database);
mock.module('@/lib/profile/publicHandles', () => ({ publicHandles: async () => named }));

const {
	leaveStickerAction,
	removeStickerAction,
	setGuestbookEnabledAction,
	takeStickerBackAction
} = await import('./guestbook');
const { guestbookPageSize, loadGuestbook } = await import('@/lib/profile/guestbook');

const stamp = { art: 'stamp', x: 10, y: 20 } as const;

beforeEach(() => {
	rows = [];
	viewer = { id: 'visitor' };
	role = 'PARTICIPANT';
	maker = { userId: 'owner', username: 'pixel', isPrivate: false };
	enabled = true;
	allowed = true;
	named = new Map([['visitor', 'mossyfrog']]);
	audits.length = 0;
	settings.length = 0;
});

describe('leaving a sticker', () => {
	const refused = async () => {
		expect((await leaveStickerAction('pixel', stamp)).error).toBeDefined();
		expect(rows).toHaveLength(0);
	};

	it('refuses signed out and banned callers, your own page and a quota that is used up', async () => {
		viewer = null;
		await refused();
		viewer = { id: 'owner' };
		await refused();
		viewer = { id: 'visitor' };
		allowed = false;
		await refused();
	});

	it('refuses private, banned and unknown pages and a guestbook that is off', async () => {
		maker!.isPrivate = true;
		await refused();
		maker!.isPrivate = false;
		enabled = false;
		await refused();
		enabled = true;
		maker = null;
		await refused();
	});

	it('keeps one per visitor: leaving again moves it', async () => {
		expect(await leaveStickerAction('pixel', stamp)).toEqual({});
		expect(await leaveStickerAction('pixel', { art: 'shark', x: 90, y: 5 })).toEqual({});
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ art: 'shark', x: 90, y: 5, visitorId: 'visitor' });
		viewer = { id: 'another' };
		await leaveStickerAction('pixel', stamp);
		expect(rows).toHaveLength(2);
	});

	it('takes only our own art, inside the wall', async () => {
		const bad = [
			{ ...stamp, art: 'emoji:rude' },
			{ ...stamp, art: 'constructor' },
			{ ...stamp, x: -0.1 },
			{ ...stamp, y: 100.1 },
			{ ...stamp, x: Number.NaN },
			{ ...stamp, x: '5' },
			null
		];
		for (const input of bad) {
			expect((await leaveStickerAction('pixel', input as typeof stamp)).error).toBeDefined();
		}
		expect(rows).toHaveLength(0);
	});
});

describe('taking a sticker off', () => {
	beforeEach(async () => {
		await leaveStickerAction('pixel', stamp);
	});

	it('lets a visitor take back their own and leave another', async () => {
		viewer = { id: 'another' };
		await takeStickerBackAction('pixel');
		expect(rows).toHaveLength(1);
		viewer = { id: 'visitor' };
		await takeStickerBackAction('pixel');
		expect(rows).toHaveLength(0);
		expect(await leaveStickerAction('pixel', stamp)).toEqual({});
	});

	it('refuses to remove for anyone but the owner and staff', async () => {
		for (const who of [null, { id: 'visitor' }, { id: 'another' }]) {
			viewer = who;
			expect((await removeStickerAction(rows[0]!.id)).error).toBeDefined();
			expect((await removeStickerAction('unknown')).error).toBeDefined();
		}
		expect(rows[0]!.removedAt).toBeNull();
	});

	it('keeps one off for good once the owner removed it', async () => {
		viewer = { id: 'owner' };
		expect(await removeStickerAction(rows[0]!.id)).toEqual({});
		expect(audits).toHaveLength(0);
		expect((await loadGuestbook('owner', null, 1)).stickers).toHaveLength(0);
		viewer = { id: 'visitor' };
		expect((await leaveStickerAction('pixel', stamp)).error).toBeDefined();
		await takeStickerBackAction('pixel');
		expect((await leaveStickerAction('pixel', stamp)).error).toBeDefined();
		const view = await loadGuestbook('owner', { id: 'visitor', isAdmin: false }, 1);
		expect(view).toMatchObject({ viewer: 'refused', own: null });
	});

	it('writes down when staff remove one', async () => {
		viewer = { id: 'boss' };
		role = 'ADMIN';
		expect(await removeStickerAction(rows[0]!.id)).toEqual({});
		expect(rows[0]!.removedById).toBe('boss');
		expect(audits).toEqual(['GUESTBOOK_STICKER_REMOVED']);
	});
});

describe('what the page is handed', () => {
	const add = (visitorId: string) =>
		rows.push({ ...stamp, id: `s${rows.length}`, profileUserId: 'owner', visitorId, removedAt: null });

	it('names only makers with a page to open, and never sends a user id', async () => {
		add('visitor');
		add('bannedPerson');
		const view = await loadGuestbook('owner', null, 1);
		expect(view.stickers).toEqual([
			{ ...stamp, from: null, id: null },
			{ ...stamp, from: 'mossyfrog', id: null }
		]);
		expect(JSON.stringify(view)).not.toMatch(/bannedPerson|owner|"visitor"/);
	});

	it('gives sticker ids only to the owner and staff', async () => {
		add('visitor');
		const idFor = async (id: string, isAdmin = false) =>
			(await loadGuestbook('owner', { id, isAdmin }, 1)).stickers[0]?.id;
		expect(await idFor('another')).toBeNull();
		expect(await idFor('owner')).toBe('s0');
		expect(await idFor('boss', true)).toBe('s0');
	});

	it('puts your own aside, on every page', async () => {
		add('visitor');
		for (let index = 0; index < guestbookPageSize + 2; index++) add(`maker${index}`);
		const viewed = { id: 'visitor', isAdmin: false };
		const first = await loadGuestbook('owner', viewed, 1);
		const last = await loadGuestbook('owner', viewed, 99);
		expect(first).toMatchObject({ own: stamp, page: 1, pages: 2, viewer: 'visitor' });
		expect(first.stickers).toHaveLength(guestbookPageSize);
		expect(last).toMatchObject({ own: stamp, page: 2 });
		expect(last.stickers).toHaveLength(2);
		for (const odd of [Number.NaN, -3, 0, Infinity]) {
			const { page } = await loadGuestbook('owner', viewed, odd);
			expect([1, 2]).toContain(page);
		}
	});

	it('drops art that is no longer in the set', async () => {
		add('visitor');
		rows[0]!.art = 'retired';
		expect((await loadGuestbook('owner', null, 1)).stickers).toEqual([]);
	});
});

describe('the settings switch', () => {
	it('only ever changes the caller’s own page', async () => {
		const form = new FormData();
		form.set('guestbookEnabled', 'false');
		form.set('userId', 'victim');
		await setGuestbookEnabledAction(form);
		expect(settings).toEqual([
			{ where: { userId: 'visitor' }, data: { guestbookEnabled: false } }
		]);
		viewer = null;
		await setGuestbookEnabledAction(form);
		expect(settings).toHaveLength(1);
	});
});
