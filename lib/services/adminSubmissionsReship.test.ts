import { beforeEach, describe, expect, mock, test } from 'bun:test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
let rows: Row[];
let project: Row;

const db = {
	submission: {
		findUnique: async ({ where }: Row) => ({ ...rows.find((row) => row.id === where.id) }),
		findFirst: async () => null,
		findMany: async ({ where }: Row) => {
			if (!where.projectId || where.teamLeadSubmissionId) return [];
			return rows.filter(
				(row) =>
					row.id !== where.id?.not &&
					(!where.status || row.status === where.status) &&
					(!where.createdAt || row.createdAt < where.createdAt.lt)
			);
		},
		update: async ({ where, data }: Row) =>
			Object.assign(
				rows.find((row) => row.id === where.id)!,
				data
			)
	},
	project: {
		findUnique: async () => ({ ...project }),
		update: async ({ data }: Row) => Object.assign(project, data)
	},
	$queryRaw: async () => [],
	$transaction: async (work: unknown) =>
		typeof work === 'function' ? work(db) : Promise.all(work as Promise<unknown>[])
};
mock.module('@/lib/prisma', () => ({ prisma: db }));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));
mock.module('@/lib/review', () => ({
	sendSubmissionToReview: async () => ({ ok: true }),
	withdrawSubmissionFromReview: async () => ({ ok: true })
}));
mock.module('@/lib/unified', () => ({
	isUnifiedEnabled: () => false,
	pushFinalSubmission: async () => ({ ok: true }),
	removeFromUnified: async () => ({ ok: true })
}));
mock.module('@/lib/services/review-notify.service', () => ({
	notifyMakerOfReview: async () => {},
	notifyMakerOfRevert: async () => {}
}));

const { revertSubmission, setSubmissionStatus } = await import('./adminSubmissions.service');
const actor = { userId: 'admin', auditActor: 'admin', actorType: 'ADMIN' as const };

beforeEach(() => {
	const base = {
		userId: 'maker',
		projectId: 'p1',
		title: 'Game',
		status: 'ACCEPTED',
		creditsAwarded: null,
		teamLeadSubmissionId: null,
		reshipBaselineHours: null,
		countedShipIds: [],
		hackatimeHours: 5,
		ariApprovedHours: null,
		shippedThumbnailUrl: null
	};
	project = { demoUrl: 'https://example.test/new', thumbnailUrl: null, doubleDipMatchedOn: null };
	rows = [
		{
			...base,
			id: 'first',
			createdAt: new Date('2026-09-01T00:00:00Z'),
			shippedDemoUrl: 'https://example.test/old'
		},
		{
			...base,
			id: 'second',
			createdAt: new Date('2026-09-20T00:00:00Z'),
			reshipBaselineHours: 5,
			countedShipIds: ['first'],
			shippedDemoUrl: 'https://example.test/new'
		}
	];
});

describe('admin changes to a reship', () => {
	test('a revert puts the earlier link back', async () => {
		const input = { reason: 'check', reverseCredits: true, removeUnified: false };
		await revertSubmission({ actor, submissionId: 'second', ...input });
		expect(rows[1]!.status).toBe('SUBMITTED');
		expect(project.demoUrl).toBe('https://example.test/old');
	});

	test('a ship whose hours a later one took over is not reopened', async () => {
		rows[0]!.status = 'REJECTED';
		Object.assign(rows[1]!, { reshipBaselineHours: null, countedShipIds: [] });
		const reopen = setSubmissionStatus({
			actor,
			submissionId: 'first',
			status: 'SUBMITTED',
			reason: 'again'
		});
		await expect(reopen).rejects.toThrow('same hours');
		expect(rows[0]!.status).toBe('REJECTED');
	});
});
