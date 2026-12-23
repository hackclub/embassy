import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { Prisma } from '@/generated/prisma/client';

type Ship = {
	id: string;
	userId: string;
	projectId: string;
	status: string;
	creditsAwarded: number | null;
	hackatimeSourceProjects: string[];
	releasedHackatimeNames: string[];
};
type StoredProject = {
	id: string;
	title: string;
	githubUrl: string | null;
	deletedAt: Date | null;
};

let ships: Ship[] = [];
let projects: StoredProject[] = [];
let claimed: unknown[] = [];
let audits: Record<string, unknown>[] = [];
let role = 'ADMIN';

type ShipWhere = { userId?: { in: string[] }; projectId?: string };

const projectOf = (id: string) => projects.find((project) => project.id === id) ?? null;

const database = {
	$queryRaw: async () => [],
	$executeRaw: async (_sql: unknown, ...values: unknown[]) => {
		claimed.push(values);
	},
	project: {
		findUnique: async ({ where }: { where: { id: string } }) => projectOf(where.id)
	},
	submission: {
		findMany: async ({ where }: { where: ShipWhere }) =>
			ships
				.filter(
					(ship) =>
						(!where.userId || where.userId.in.includes(ship.userId)) &&
						(!where.projectId || where.projectId === ship.projectId) &&
						(ship.creditsAwarded ?? 0) > 0 &&
						projectOf(ship.projectId)?.deletedAt
				)
				.map((ship) => ({ ...ship, project: projectOf(ship.projectId) })),
		updateMany: async ({
			where,
			data
		}: {
			where: { id: { in: string[] } };
			data: { releasedHackatimeNames: { push: string } };
		}) => {
			for (const ship of ships) {
				if (where.id.in.includes(ship.id)) {
					ship.releasedHackatimeNames.push(data.releasedHackatimeNames.push);
				}
			}
		}
	}
};
const db = database as unknown as Prisma.TransactionClient;

mock.module('@/lib/prisma', () => ({
	prisma: {
		...database,
		$transaction: (callback: (tx: typeof database) => unknown) => callback(database)
	}
}));
const realOrg = await import('@/lib/org');
mock.module('@/lib/org', () => ({
	...realOrg,
	getCurrentUserWithRole: async () => ({ id: 'admin1', role })
}));
const realRateLimit = await import('@/lib/rate-limit');
mock.module('@/lib/rate-limit', () => ({
	...realRateLimit,
	rateLimitIdentifier: async () => ({ allowed: true })
}));
mock.module('@/lib/audit', () => ({
	auditLog: async (entry: Record<string, unknown>) => {
		audits.push(entry);
	}
}));
mock.module('next/cache', () => ({ revalidatePath: () => {} }));

const { claimHackatimeNames } = await import('@/lib/hackatimeClaims');
const { approvedShipsWhere, ownPaidNameMessage, paidNameMessage, paidShipsBeforeRemake } =
	await import('@/lib/remadeProject');
const { assertNamesNotReserved, reservedNamesOf } = await import('@/lib/reservedNames');
const { releaseReservedNameAction } = await import('@/app/actions/reservedNames');

const repo = 'https://github.com/maker/game';

beforeEach(() => {
	role = 'ADMIN';
	claimed = [];
	audits = [];
	projects = [
		{ id: 'old', title: 'Game', githubUrl: repo, deletedAt: new Date('2026-10-01') },
		{ id: 'again', title: 'Game 2', githubUrl: `${repo}.git/`, deletedAt: null },
		{ id: 'other', title: 'Site', githubUrl: 'https://github.com/maker/site', deletedAt: null },
		{ id: 'bare', title: 'Draft', githubUrl: null, deletedAt: null }
	];
	ships = [
		{
			id: 'paid1',
			userId: 'maker',
			projectId: 'old',
			status: 'ACCEPTED',
			creditsAwarded: 40,
			hackatimeSourceProjects: ['game'],
			releasedHackatimeNames: []
		}
	];
});

const reserved = /has hours that were already paid on an earlier project/;

describe('a name with paid hours on a deleted project', () => {
	test('is refused on another project, whatever its case', async () => {
		await expect(assertNamesNotReserved(db, 'maker', 'other', ['game'])).rejects.toThrow(reserved);
		await expect(assertNamesNotReserved(db, 'maker', 'other', ['Game'])).rejects.toThrow(reserved);
	});
	test('is refused on a project without a repo', async () => {
		await expect(assertNamesNotReserved(db, 'maker', 'bare', ['game'])).rejects.toThrow(reserved);
	});
	test('can be linked to the same project made again', async () => {
		await claimHackatimeNames(db, 'maker', 'again', ['game']);
		expect(claimed).toHaveLength(1);
	});
	test('is never claimed by another project', async () => {
		await expect(claimHackatimeNames(db, 'maker', 'other', ['game'])).rejects.toThrow(reserved);
		expect(claimed).toHaveLength(0);
	});
	test('leaves other names and other makers alone', async () => {
		await assertNamesNotReserved(db, 'maker', 'other', ['site']);
		await assertNamesNotReserved(db, 'teammate', 'other', ['game']);
	});
	test('is free while nothing was paid, or once the award was taken back', async () => {
		ships[0]!.creditsAwarded = null;
		await assertNamesNotReserved(db, 'maker', 'other', ['game']);
		ships[0]!.creditsAwarded = 0;
		await assertNamesNotReserved(db, 'maker', 'other', ['game']);
	});
	test('is not reserved while its project still exists', async () => {
		projects[0]!.deletedAt = null;
		await assertNamesNotReserved(db, 'maker', 'other', ['game']);
		expect(await reservedNamesOf(db, 'old')).toEqual([]);
	});
});

describe('the paid ships of a project made again', () => {
	test('count as its earlier ships', async () => {
		expect(await paidShipsBeforeRemake(db, 'again', ['maker'])).toEqual([
			{ id: 'paid1', userId: 'maker' }
		]);
		expect(await approvedShipsWhere(db, 'again', 'maker')).toEqual({
			userId: 'maker',
			status: 'ACCEPTED',
			OR: [{ projectId: 'again' }, { id: { in: ['paid1'] } }]
		});
	});
	test('still count after the name was released', async () => {
		ships[0]!.releasedHackatimeNames = ['game'];
		expect(await paidShipsBeforeRemake(db, 'again', ['maker'])).toHaveLength(1);
	});
	test('do not count for another repo, no repo or another maker', async () => {
		expect(await paidShipsBeforeRemake(db, 'other', ['maker'])).toEqual([]);
		expect(await paidShipsBeforeRemake(db, 'bare', ['maker'])).toEqual([]);
		expect(await paidShipsBeforeRemake(db, 'again', ['teammate'])).toEqual([]);
	});
	test('count when either link is a folder or file of the repo, not for two folders', async () => {
		const [folder, other] = [`${repo}/tree/main/server`, `${repo}/tree/main/client`];
		for (const [before, now, found] of [
			[repo, folder, 1],
			[folder, repo, 1],
			[repo, `${repo}/blob/main/README.md`, 1],
			[folder, folder, 1],
			[`${repo}/blob/main/README.md`, folder, 1],
			[folder, `${folder}/src`, 1],
			[`${folder}/src`, folder, 1],
			[folder, `${folder}2`, 0],
			[`${repo}/blob/main/client/a.ts`, folder, 0],
			[folder, other, 0]
		] as const) {
			projects[0]!.githubUrl = before;
			projects[1]!.githubUrl = now;
			expect(await paidShipsBeforeRemake(db, 'again', ['maker'])).toHaveLength(found);
			const link = assertNamesNotReserved(db, 'maker', 'again', ['game']);
			if (found) await link;
			else await expect(link).rejects.toThrow(reserved);
		}
	});
	test('count by the link they were shipped with, when the project changed it later', async () => {
		projects[0]!.githubUrl = 'https://github.com/maker/moved';
		expect(await paidShipsBeforeRemake(db, 'again', ['maker'])).toEqual([]);
		Object.assign(ships[0]!, { url: repo });
		expect(await paidShipsBeforeRemake(db, 'again', ['maker'])).toHaveLength(1);
		await assertNamesNotReserved(db, 'maker', 'again', ['game']);
	});
	test('a paid ship that is not approved keeps its names, as its hours are not subtracted', async () => {
		ships[0]!.status = 'REJECTED';
		expect(await paidShipsBeforeRemake(db, 'again', ['maker'])).toEqual([]);
		await expect(assertNamesNotReserved(db, 'maker', 'again', ['game'])).rejects.toThrow(reserved);
	});
	test('leave a normal project with only its own ships', async () => {
		expect(await approvedShipsWhere(db, 'other', 'maker')).toEqual({
			userId: 'maker',
			status: 'ACCEPTED',
			projectId: 'other'
		});
	});
});

describe('the reason a paid name cannot be shipped', () => {
	const taken = {
		userId: 'maker',
		creditsAwarded: 40,
		hackatimeSourceProjects: ['game'],
		project: { deletedAt: new Date('2026-10-01') }
	};

	test("is given for the maker's own deleted project", () => {
		expect(ownPaidNameMessage(taken, 'maker', ['site', 'game'])).toBe(paidNameMessage('game'));
	});
	test('is never given for someone else, a live project or an unpaid ship', () => {
		expect(ownPaidNameMessage(taken, 'teammate', ['game'])).toBeNull();
		const live = { ...taken, project: { deletedAt: null } };
		expect(ownPaidNameMessage(live, 'maker', ['game'])).toBeNull();
		expect(ownPaidNameMessage({ ...taken, creditsAwarded: null }, 'maker', ['game'])).toBeNull();
	});
});

describe('an admin releasing a name', () => {
	function release(name: string) {
		const formData = new FormData();
		formData.set('projectId', 'old');
		formData.set('name', name);
		return releaseReservedNameAction(undefined, formData);
	}

	test('lets another project link it and writes who, name and project', async () => {
		expect((await release('game'))?.ok).toContain("can't be shipped there yet");
		await assertNamesNotReserved(db, 'maker', 'other', ['game']);
		expect(await reservedNamesOf(db, 'old')).toEqual([]);
		expect(audits).toHaveLength(1);
		expect(audits[0]).toMatchObject({
			entityId: 'old',
			action: 'HACKATIME_NAME_RELEASED',
			actor: 'admin1',
			beforeValue: { reservedName: 'game', userIds: ['maker'] }
		});
	});
	test('does nothing the second time or for a name that is not reserved', async () => {
		await release('game');
		expect((await release('game'))?.error).toContain("isn't reserved");
		expect((await release('site'))?.error).toContain("isn't reserved");
		expect(audits).toHaveLength(1);
		expect(ships[0]!.releasedHackatimeNames).toEqual(['game']);
	});
	test('is refused below admin', async () => {
		role = 'ORGANIZER';
		expect((await release('game'))?.error).toContain('Admins');
		expect(ships[0]!.releasedHackatimeNames).toEqual([]);
		expect(audits).toHaveLength(0);
	});
});
