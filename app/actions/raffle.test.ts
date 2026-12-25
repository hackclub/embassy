import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { Prisma } from '@/generated/prisma/client';

type Draw = { id: string; publishedAt: Date | null; winnerName: string; winnerTickets: number };

let role = 'ADMIN';
let draws: Draw[] = [];
const audits: string[] = [];
const ranks = ['PARTICIPANT', 'ORGANIZER', 'ADMIN', 'SUPERADMIN'];

function openDraft() {
	return draws.find((row) => row.publishedAt === null) ?? null;
}

function matching(where: Partial<Draw>) {
	const draw = draws.find((row) =>
		Object.entries(where).every(([key, value]) => row[key as keyof Draw] === value)
	);
	if (!draw) throw new Error('not found');
	return draw;
}

mock.module('@/lib/prisma', () => ({
	prisma: {
		user: { findMany: async () => [{ id: 'maker', slackId: null }] },
		raffleDraw: {
			// the single open draft is a partial unique index in the database
			create: async ({ data }: { data: Omit<Draw, 'id' | 'publishedAt'> }) => {
				if (openDraft()) {
					throw new Prisma.PrismaClientKnownRequestError('unique', {
						code: 'P2002',
						clientVersion: 'test'
					});
				}
				const draw = { ...data, id: `draw${draws.length}`, publishedAt: null };
				draws.push(draw);
				return draw;
			},
			findFirst: async () => openDraft(),
			update: async ({ where, data }: { where: Partial<Draw>; data: Partial<Draw> }) =>
				Object.assign(matching(where), data),
			delete: async ({ where }: { where: Partial<Draw> }) => {
				const draw = matching(where);
				draws = draws.filter((row) => row !== draw);
				return draw;
			}
		}
	}
}));
mock.module('@/lib/org', () => ({
	getCurrentUserWithRole: async () => ({ id: 'actor', role }),
	hasRole: (actual: string, required: string) => ranks.indexOf(actual) >= ranks.indexOf(required)
}));
mock.module('@/lib/audit', () => ({
	auditLog: async ({ action }: { action: string }) => {
		audits.push(action);
	}
}));
mock.module('@/lib/hackatime-days', () => ({
	querySecondsByUserDay: async () => new Map([['maker', new Map()]])
}));
mock.module('@/lib/daily-streak', () => ({
	STREAK_DAY_SECONDS: 1,
	dayKeyUTC: () => 'today',
	summariseStreak: () => ({ current: 3 })
}));
mock.module('@/lib/services/streak-freeze.service', () => ({
	freezeDaysByUser: async () => new Map()
}));
mock.module('@/lib/viewerNames', () => ({
	nameSelectFor: () => ({}),
	slackNamesFor: async () => new Map()
}));
mock.module('next/navigation', () => ({
	redirect: () => {
		throw new Error('redirect');
	}
}));

const { drawRaffleAction, publishRaffleAction, discardRaffleAction } = await import('./raffle');

function form(id = 'draw0') {
	const data = new FormData();
	data.set('id', id);
	return data;
}

beforeEach(() => {
	role = 'ADMIN';
	draws = [];
	audits.length = 0;
});

describe('streak raffle', () => {
	test('organizers cannot draw, publish or discard', async () => {
		await drawRaffleAction();
		role = 'ORGANIZER';
		expect((await publishRaffleAction(undefined, form()))?.error).toBeDefined();
		expect((await discardRaffleAction(undefined, form()))?.error).toBeDefined();
		draws = [];
		expect((await drawRaffleAction())?.error).toBeDefined();
		expect(draws).toEqual([]);
		expect(audits).toEqual(['RAFFLE_DRAWN']);
	});

	test('drawing again keeps the first winner, even two at once', async () => {
		const results = await Promise.all([drawRaffleAction(), drawRaffleAction()]);
		expect(results.filter((result) => result?.ok)).toHaveLength(1);
		expect((await drawRaffleAction())?.error).toContain('draft draw is already waiting');
		expect(draws).toHaveLength(1);
		expect(audits).toEqual(['RAFFLE_DRAWN']);
	});

	// otherwise an admin could reroll until the winner they want comes up
	test('only a superadmin may discard a draft', async () => {
		await drawRaffleAction();
		expect((await discardRaffleAction(undefined, form()))?.error).toContain('superadmins');
		expect(draws).toHaveLength(1);
		role = 'SUPERADMIN';
		expect((await discardRaffleAction(undefined, form()))?.ok).toBeDefined();
		expect(draws).toHaveLength(0);
	});

	test('a winner is published once and then cannot be discarded', async () => {
		await drawRaffleAction();
		const results = await Promise.all([
			publishRaffleAction(undefined, form()),
			publishRaffleAction(undefined, form())
		]);
		expect(results.filter((result) => result?.ok)).toHaveLength(1);
		role = 'SUPERADMIN';
		expect((await discardRaffleAction(undefined, form()))?.error).toBeDefined();
		expect(draws).toHaveLength(1);
		expect(audits).toEqual(['RAFFLE_DRAWN', 'RAFFLE_PUBLISHED']);
	});
});
