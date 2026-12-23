import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { AttentionPanelInput } from '@/lib/services/admin-attention-panel';
import type { CountedShip } from '@/lib/shipOverlap';

type Ship = CountedShip & { userId: string; projectId: string; hoursCheckAt?: Date };
type StoredProject = { id: string; track: string; journalUrl: string | null; members: string[] };
type Entry = { userId: string; projectId: string; createdAt: Date; unrecordedSeconds: number };
type Picked = { userId: { in: string[] }; projectId: { in: string[] } };

let ships: Ship[] = [];
let projects: StoredProject[] = [];
let entries: Entry[] = [];
let oldShipQuery: { where: unknown; take?: number } | null = null;

const picks = (where: Picked) => (row: { userId: string; projectId: string }) =>
	where.userId.in.includes(row.userId) && where.projectId.in.includes(row.projectId);

mock.module('@/lib/prisma', () => ({
	prisma: {
		submission: {
			findMany: async (query: { where: Picked; take?: number }) => {
				if (query.take === undefined) return ships.filter(picks(query.where));
				oldShipQuery = query;
				return ships
					.filter((ship) => {
						const project = projects.find((row) => row.id === ship.projectId);
						return (
							ship.reshipBaselineHours !== null &&
							ship.countedShipIds.length === 0 &&
							project?.track === 'hardware' &&
							!project.journalUrl
						);
					})
					.map((ship) => ({
						userId: ship.userId,
						projectId: ship.projectId,
						user: { slackId: `slack-${ship.userId}` },
						project: {
							title: `Title ${ship.projectId}`,
							members: projects
								.find((row) => row.id === ship.projectId)!
								.members.map((userId) => ({ userId }))
						}
					}));
			},
			aggregate: async ({ where }: { where: { status: { in: string[] } } }) => {
				const held = ships.filter(
					(ship) => ship.hoursCheckAt && where.status.in.includes(ship.status)
				);
				const times = held.map((ship) => +ship.hoursCheckAt!);
				return {
					_count: held.length,
					_min: { hoursCheckAt: held.length > 0 ? new Date(Math.min(...times)) : null }
				};
			}
		},
		journalEntry: { findMany: async ({ where }: { where: Picked }) => entries.filter(picks(where)) }
	}
}));

const { countHoursChecks, loadUnclearJournals } = await import('@/lib/unclearJournals');
const { detectAttention } = await import('@/lib/services/admin-attention-panel');
const { attentionEntries } = await import('@/lib/thesisAdmin/modules/overview/attention');

const day = (date: string) => new Date(`2026-${date}T12:00:00Z`);
const admin = { role: 'ADMIN' as const };

function shipped(id: string, date: string, more: Partial<Ship> = {}): Ship {
	return {
		id,
		userId: 'maker',
		projectId: 'robot',
		createdAt: day(date),
		status: 'ACCEPTED',
		creditsAwarded: 1,
		reshipBaselineHours: null,
		countedShipIds: [],
		hackatimeHours: null,
		ariApprovedHours: null,
		...more
	};
}

async function attention(superadmin = false) {
	const input: AttentionPanelInput = {
		checkedAt: day('12-23').toISOString(),
		superadmin,
		staleAfterDays: 14,
		submissions: [],
		unexplainedDeflationIds: [],
		approvalsWithoutHoursIds: [],
		unauthorizedAttemptsLast24h: 0,
		ledgerMismatchedUsers: 0,
		balancesWithNoMovements: 0,
		hoursChecks: await countHoursChecks()
	};
	return detectAttention(input);
}

beforeEach(() => {
	oldShipQuery = null;
	projects = [{ id: 'robot', track: 'hardware', journalUrl: null, members: ['maker'] }];
	// the first ship was taken back after the second counted 6h, which now fits nothing
	ships = [
		shipped('first', '09-01', { status: 'REJECTED', creditsAwarded: null }),
		shipped('second', '09-20', { reshipBaselineHours: 6 })
	];
	entries = [
		{ userId: 'maker', projectId: 'robot', createdAt: day('08-10'), unrecordedSeconds: 7200 },
		{ userId: 'maker', projectId: 'robot', createdAt: day('08-12'), unrecordedSeconds: 7200 },
		{ userId: 'maker', projectId: 'robot', createdAt: day('10-10'), unrecordedSeconds: 7200 }
	];
});

describe('makers blocked by unclear journal entries', () => {
	test('are counted once per project, with the oldest unclear entry', async () => {
		expect(await loadUnclearJournals(admin)).toEqual([
			{
				projectId: 'robot',
				title: 'Title robot',
				userId: 'maker',
				makerSlackId: 'slack-maker',
				entries: 2,
				since: day('08-10').toISOString()
			}
		]);
		expect((await countHoursChecks()).unclearJournals).toEqual({
			count: 1,
			since: day('08-10').toISOString()
		});
	});

	test('disappear once the old ship says what it counted', async () => {
		ships[1]!.countedShipIds = ['first'];
		expect(await loadUnclearJournals(admin)).toEqual([]);
		expect((await attention()).allClear).toBe(true);
	});

	test('disappear once the hours fit again', async () => {
		Object.assign(ships[0]!, { status: 'ACCEPTED', creditsAwarded: 1, ariApprovedHours: 6 });
		expect(await loadUnclearJournals(admin)).toEqual([]);
	});

	test('are left out while a ship is waiting, or when they left the project', async () => {
		ships.push(shipped('third', '11-01', { status: 'SUBMITTED', countedShipIds: ['second'] }));
		expect(await loadUnclearJournals(admin)).toEqual([]);
		ships.pop();
		projects[0]!.members = ['teammate'];
		expect(await loadUnclearJournals(admin)).toEqual([]);
	});

	test("are not mixed up with a teammate's ships or entries", async () => {
		projects[0]!.members = ['maker', 'teammate'];
		entries.forEach((entry) => (entry.userId = 'teammate'));
		expect(await loadUnclearJournals(admin)).toEqual([]);
	});

	test('are searched for within a limit, without banned makers or closed projects', async () => {
		await loadUnclearJournals(admin);
		expect(oldShipQuery?.take).toBe(500);
		expect(oldShipQuery?.where).toMatchObject({
			countedShipIds: { isEmpty: true },
			user: { is: { bannedAt: null } },
			project: { is: { track: 'hardware', deletedAt: null, permanentlyRejectedAt: null } }
		});
	});

	test('are listed for admins only', async () => {
		expect(await loadUnclearJournals({ role: 'ORGANIZER' })).toEqual([]);
		expect(await loadUnclearJournals({ role: 'PARTICIPANT' })).toEqual([]);
		expect(oldShipQuery).toBeNull();
		expect(await loadUnclearJournals({ role: 'SUPERADMIN' })).toHaveLength(1);
	});
});

describe('hours checks on the attention panel', () => {
	const held = (id: string, date: string, status = 'SUBMITTED') =>
		shipped(id, date, { projectId: 'other', status, creditsAwarded: null, hoursCheckAt: day(date) });

	test('counts the ships still waiting and since when', async () => {
		ships = [
			held('new', '12-20'),
			held('old', '12-18', 'FRAUD_REVIEW'),
			held('done', '12-01', 'ACCEPTED')
		];
		const [finding, ...rest] = (await attention()).findings;
		expect(rest).toEqual([]);
		expect(finding).toMatchObject({
			id: 'held-for-hours-check',
			severity: 'urgent',
			count: 2,
			href: '/admin/projectTools',
			since: day('12-18').toISOString()
		});
		expect(finding?.detail).toContain('2026-12-18');
	});

	test('goes away once every ship is decided', async () => {
		ships = [held('done', '12-01', 'ACCEPTED'), held('back', '12-02', 'REJECTED')];
		expect((await attention()).allClear).toBe(true);
	});

	test('shows both to an admin and a superadmin alike', async () => {
		ships.push(held('new', '12-20'));
		const ids = ['held-for-hours-check', 'unclear-journal-entries'];
		expect((await attention(false)).findings.map((finding) => finding.id)).toEqual(ids);
		expect((await attention(true)).findings.map((finding) => finding.id)).toEqual(ids);
	});

	test('says where to go', async () => {
		ships.push(held('new', '12-20'));
		for (const finding of (await attention()).findings) {
			expect(finding.detail).toEndWith('in Embassy under Admin, Project tools.');
		}
	});

	test('says where to go and since when in the Thesis label', async () => {
		ships.push(held('new', '12-20'), held('newer', '12-21'));
		expect(attentionEntries(await attention()).map((entry) => entry.label)).toEqual([
			'Held for an hours check (2 ships, oldest 2026-12-20): Embassy, Admin, Project tools',
			"Can't ship until an organizer has looked at their old journal entries (1 project, oldest 2026-08-10): Embassy, Admin, Project tools"
		]);
	});

	test('reaches the Thesis overview without anything about the maker', async () => {
		const entriesForThesis = attentionEntries(await attention());
		expect(entriesForThesis).toMatchObject([
			{ key: 'unclear-journal-entries', count: 1, since: day('08-10').toISOString(), href: 'overview' }
		]);
		expect(JSON.stringify(entriesForThesis)).not.toMatch(/slack-maker|Title robot/);
	});
});
