import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { assertHackatimeNamesUnclaimed, findHackatimeClaim } from '@/lib/hackatimeClaims';
import { isProjectOwner, shipperHackatimeProjects } from '@/lib/membership';
import { assertNamesNotReserved } from '@/lib/reservedNames';
import { approvedShipsOf, lockedNames } from '@/lib/reshipWindow';
import { SubmissionAccountingError } from '@/lib/submission-accounting';

export type ReshipSelection = {
	current: string[];
	selected: string[];
	locked: string[];
	added: string[];
	changed: boolean;
	isOwner: boolean;
};

function sorted(names: string[]): string[] {
	return [...new Set(names.filter(Boolean))].sort();
}

// submitted is undefined when the maker leaves their linked projects alone
export async function reshipSelection(
	project: { id: string; hackatimeProjects: string[] },
	userId: string,
	submitted: string[] | undefined
): Promise<ReshipSelection> {
	const [ships, current, isOwner] = await Promise.all([
		approvedShipsOf(prisma, project.id, userId),
		shipperHackatimeProjects(prisma, project, userId),
		isProjectOwner(project.id, userId)
	]);
	// one paid ship can count for two folder projects, but only one of them can link its names
	const locked = lockedNames(ships.filter((ship) => ship.projectId === project.id));
	const selected = sorted(submitted ?? [...current, ...locked]);
	const added = selected.filter((name) => !current.includes(name));
	const changed = added.length > 0 || current.some((name) => !selected.includes(name));
	return { current, selected, locked, added, changed, isOwner };
}

export function selectionRefusal(selection: ReshipSelection): string | null {
	const dropped = selection.locked.find((name) => !selection.selected.includes(name));
	if (dropped) {
		return `“${dropped}” was counted on an approved ship, so it has to stay linked.`;
	}
	if (selection.selected.length === 0 && selection.current.length > 0) {
		return 'Link at least one Hackatime project.';
	}
	return null;
}

export async function assertNamesFree(
	db: Prisma.TransactionClient,
	userId: string,
	projectId: string,
	names: string[]
): Promise<void> {
	if (names.length === 0) return;
	await assertHackatimeNamesUnclaimed(userId, names, projectId, db);
	const claim = await findHackatimeClaim(db, userId, projectId, names);
	if (claim) {
		throw new SubmissionAccountingError(
			`“${claim.name}” is already linked to “${claim.title}”. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice. Unlink it there first.`
		);
	}
	await assertNamesNotReserved(db, userId, projectId, names);
}
