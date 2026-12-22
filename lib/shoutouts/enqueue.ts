import type { Prisma } from '@/generated/prisma/client';

type ShipRow = { id: string; projectId: string | null };

export async function enqueueShipShoutout(
	tx: Prisma.TransactionClient,
	submitterId: string,
	created: ShipRow[]
): Promise<void> {
	const lead = created[0];
	if (!lead?.projectId) return;
	const projectId = lead.projectId;
	const dedupeKey = `ship:${projectId}`;

	const earlier = await tx.submission.count({
		where: { projectId, id: { notIn: created.map((row) => row.id) } }
	});
	if (earlier > 0) {
		// a ship that never got posted follows the newest submission
		const now = new Date();
		await tx.slackShoutout.updateMany({
			where: { dedupeKey, status: { in: ['QUEUED', 'SKIPPED'] }, sentAt: null },
			data: {
				status: 'QUEUED',
				userId: submitterId,
				submissionId: lead.id,
				attempts: 0,
				createdAt: now,
				nextAttemptAt: now
			}
		});
		return;
	}

	const shipped = await tx.submission.findMany({
		where: { userId: submitterId, projectId: { not: null } },
		distinct: ['projectId'],
		select: { projectId: true }
	});
	// skipDuplicates because a unique violation would abort the whole ship
	await tx.slackShoutout.createMany({
		data: [
			{
				kind: 'SHIP',
				dedupeKey,
				userId: submitterId,
				projectId,
				submissionId: lead.id,
				shipNumber: shipped.length
			}
		],
		skipDuplicates: true
	});
}
