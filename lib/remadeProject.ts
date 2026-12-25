import type { Prisma } from '@/generated/prisma/client';
import { hasRepo, shareWork } from '@/lib/sameWork';

export function paidOnDeletedProjects(
	db: Prisma.TransactionClient,
	of: { userIds: string[] } | { projectId: string }
) {
	return db.submission.findMany({
		where: {
			...('projectId' in of ? { projectId: of.projectId } : { userId: { in: of.userIds } }),
			creditsAwarded: { gt: 0 },
			project: { is: { deletedAt: { not: null } } }
		},
		select: {
			id: true,
			userId: true,
			status: true,
			url: true,
			hackatimeSourceProjects: true,
			releasedHackatimeNames: true,
			project: { select: { id: true, title: true, githubUrl: true } }
		}
	});
}

export type PaidShip = Awaited<ReturnType<typeof paidOnDeletedProjects>>[number];

// decides both what a remade project subtracts and which names it may link again, so a name
// is only free where its paid hours are taken off
export function countsAsEarlierShip(
	ship: Pick<PaidShip, 'status' | 'project'> & { url?: string | null },
	project: { id: string; githubUrl: string | null }
): boolean {
	return (
		ship.status === 'ACCEPTED' && ship.project?.id !== project.id && shareWork(ship, { project })
	);
}

export function projectLink(db: Prisma.TransactionClient, projectId: string) {
	return db.project.findUnique({
		where: { id: projectId },
		select: { id: true, githubUrl: true }
	});
}

// a project deleted and made again with the same repo keeps its paid ships
export async function paidShipsBeforeRemake(
	db: Prisma.TransactionClient,
	projectId: string,
	userIds: string[],
	known?: { id: string; githubUrl: string | null }
): Promise<{ id: string; userId: string }[]> {
	const project = known ?? (await projectLink(db, projectId));
	if (!project || !hasRepo({ project })) return [];
	const paid = await paidOnDeletedProjects(db, { userIds });
	return paid
		.filter((ship) => countsAsEarlierShip(ship, project))
		.map(({ id, userId }) => ({ id, userId }));
}

export async function approvedShipsWhere(
	db: Prisma.TransactionClient,
	projectId: string,
	userId: string
): Promise<Prisma.SubmissionWhereInput> {
	const earlier = await paidShipsBeforeRemake(db, projectId, [userId]);
	return {
		userId,
		status: 'ACCEPTED',
		...(earlier.length > 0
			? { OR: [{ projectId }, { id: { in: earlier.map((ship) => ship.id) } }] }
			: { projectId })
	};
}

export function paidNameMessage(name: string): string {
	return `“${name}” has hours that were already paid on an earlier project, so it can't be shipped here. Track your new work under a new Hackatime project name and link that one. Making the same project again? Use the same repo link.`;
}

// null unless the maker's own deleted project was paid for it, so nobody learns whose time it is
export function ownPaidNameMessage(
	taken: {
		userId: string;
		creditsAwarded: number | null;
		hackatimeSourceProjects: string[];
		project: { deletedAt: Date | null } | null;
	},
	userId: string,
	names: string[]
): string | null {
	if (taken.userId !== userId || !taken.project?.deletedAt) return null;
	if ((taken.creditsAwarded ?? 0) <= 0) return null;
	const name = names.find((wanted) => taken.hackatimeSourceProjects.includes(wanted));
	return name ? paidNameMessage(name) : null;
}
