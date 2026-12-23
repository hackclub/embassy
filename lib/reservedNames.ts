import type { Prisma } from '@/generated/prisma/client';
import {
	countsAsEarlierShip,
	paidNameMessage,
	paidOnDeletedProjects,
	projectLink,
	type PaidShip
} from '@/lib/remadeProject';
import { SubmissionAccountingError } from '@/lib/submission-accounting';

function sameName(first: string, second: string): boolean {
	return first.trim().toLowerCase() === second.trim().toLowerCase();
}

function reserves(ship: PaidShip, name: string): boolean {
	return (
		ship.hackatimeSourceProjects.some((counted) => sameName(counted, name)) &&
		!ship.releasedHackatimeNames.some((released) => sameName(released, name))
	);
}

export async function assertNamesNotReserved(
	db: Prisma.TransactionClient,
	userId: string,
	projectId: string,
	names: string[]
): Promise<void> {
	if (names.length === 0) return;
	const paid = await paidOnDeletedProjects(db, { userIds: [userId] });
	if (paid.length === 0) return;
	const project = await projectLink(db, projectId);
	const holding = paid.filter((ship) => !project || !countsAsEarlierShip(ship, project));
	for (const name of names) {
		if (holding.some((ship) => reserves(ship, name))) {
			throw new SubmissionAccountingError(paidNameMessage(name));
		}
	}
}

export async function reservedNamesOf(
	db: Prisma.TransactionClient,
	projectId: string
): Promise<string[]> {
	const paid = await paidOnDeletedProjects(db, { projectId });
	const names = paid.flatMap((ship) =>
		ship.hackatimeSourceProjects.filter((name) => reserves(ship, name))
	);
	return [...new Set(names.map((name) => name.trim()))].sort();
}

export async function releaseReservedName(
	tx: Prisma.TransactionClient,
	projectId: string,
	name: string
): Promise<{ title: string; userIds: string[] } | null> {
	await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
	const holders = (await paidOnDeletedProjects(tx, { projectId })).filter((ship) =>
		reserves(ship, name)
	);
	const [first] = holders;
	if (!first?.project) return null;
	await tx.submission.updateMany({
		where: { id: { in: holders.map((ship) => ship.id) } },
		data: { releasedHackatimeNames: { push: name.trim() } }
	});
	return {
		title: first.project.title,
		userIds: [...new Set(holders.map((ship) => ship.userId))]
	};
}
