import { prisma } from '@/lib/prisma';

export type EarlierNote = { id: string; date: Date; note: string };

// the latest note is already on the page
type Shown = { submissionId: string | null; note: string | null };

export async function loadEarlierNotes(
	viewerId: string,
	projectId: string,
	shown: Shown,
	client: Pick<typeof prisma, 'submission'> = prisma
): Promise<EarlierNote[]> {
	// same rule as ReviewNotices: the maker's own decided ships
	const rows = await client.submission.findMany({
		where: {
			userId: viewerId,
			projectId,
			project: {
				deletedAt: null,
				OR: [{ userId: viewerId }, { members: { some: { userId: viewerId } } }]
			},
			status: { in: ['ACCEPTED', 'REJECTED'] },
			reviewReason: { not: null }
		},
		orderBy: [{ reviewedAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }],
		select: { id: true, reviewReason: true, reviewedAt: true, updatedAt: true }
	});

	const notes = rows.flatMap((row) => {
		const note = row.reviewReason?.trim();
		return note ? [{ id: row.id, date: row.reviewedAt ?? row.updatedAt, note }] : [];
	});
	// on a team ship the shown note can sit on a teammate's row, with a copy on ours
	const shownNote = shown.note?.trim();
	return notes.filter(
		(row, index) => row.id !== shown.submissionId && !(index === 0 && row.note === shownNote)
	);
}
