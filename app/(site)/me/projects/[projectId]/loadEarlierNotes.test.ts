import { describe, expect, it } from 'bun:test';
import { loadEarlierNotes } from './loadEarlierNotes';

type Row = {
	id: string;
	userId: string;
	projectId: string;
	status: string;
	reviewReason: string | null;
	reviewedAt: Date;
};

type Where = {
	userId: string;
	projectId: string;
	status: { in: string[] };
	project: { OR: [{ userId: string }, { members: { some: { userId: string } } }] };
};

const members = ['maker', 'mate'];
const day = (date: number) => new Date(Date.UTC(2026, 0, date));
const row = (id: string, date: number, extra: Partial<Row> = {}): Row => ({
	id,
	userId: 'maker',
	projectId: 'project',
	status: 'REJECTED',
	reviewReason: `note ${id}`,
	reviewedAt: day(date),
	...extra
});

function client(rows: Row[]) {
	const findMany = async ({ where }: { where: Where }) => {
		const viewer = where.project.OR[1].members.some.userId;
		if (!members.includes(viewer)) return [];
		return rows
			.filter(
				(candidate) =>
					candidate.userId === where.userId &&
					candidate.projectId === where.projectId &&
					where.status.in.includes(candidate.status) &&
					candidate.reviewReason !== null
			)
			.sort((first, second) => second.reviewedAt.getTime() - first.reviewedAt.getTime())
			.map((candidate) => ({ ...candidate, updatedAt: candidate.reviewedAt }));
	};
	return { submission: { findMany } } as never;
}

const load = async (rows: Row[], viewer = 'maker', shown = 'latest', note = 'note latest') =>
	(await loadEarlierNotes(viewer, 'project', { submissionId: shown, note }, client(rows))).map(
		(found) => found.id
	);

describe('earlier notes', () => {
	const latest = row('latest', 9);

	it('returns older notes newest first, without the shown one', async () => {
		expect(await load([row('old', 1), latest, row('newer', 5)])).toEqual(['newer', 'old']);
	});

	it('returns nothing when the only note is the shown one', async () => {
		expect(await load([latest])).toEqual([]);
	});

	it('skips undecided ships, empty notes and other projects', async () => {
		const rows = [
			row('submitted', 2, { status: 'SUBMITTED' }),
			row('fraud', 3, { status: 'FRAUD_REVIEW' }),
			row('blank', 4, { reviewReason: '  ' }),
			row('none', 5, { reviewReason: null }),
			row('elsewhere', 6, { projectId: 'other' }),
			row('approved', 7, { status: 'ACCEPTED' })
		];
		expect(await load(rows)).toEqual(['approved']);
	});

	it('gives a member only their own notes', async () => {
		const rows = [row('mine', 1), row('theirs', 2, { userId: 'mate' })];
		expect(await load(rows, 'mate')).toEqual(['theirs']);
	});

	it('gives nothing to someone outside the project', async () => {
		expect(await load([row('old', 1, { userId: 'stranger' })], 'stranger')).toEqual([]);
	});

	it("does not repeat a note shown from a teammate's row", async () => {
		const rows = [row('twin', 9, { reviewReason: 'note latest' }), row('old', 1)];
		expect(await load(rows, 'maker', 'teammateRow')).toEqual(['old']);
	});
});
