import type { Prisma } from '@/generated/prisma/client';
import { claimHackatimeNames, releaseHackatimeNames } from '@/lib/hackatimeClaims';
import { assertNamesFree, type ReshipSelection } from '@/lib/reshipSelection';

// runs inside the submit transaction, so a ship that fails changes nothing
export async function applyHackatimeSelection(
	tx: Prisma.TransactionClient,
	projectId: string,
	userId: string,
	selection: ReshipSelection
): Promise<void> {
	if (!selection.changed) return;
	await assertNamesFree(tx, userId, projectId, selection.added);
	await releaseHackatimeNames(tx, userId, projectId);
	await claimHackatimeNames(tx, userId, projectId, selection.selected);
	// the array is the owner's list; teammates only have their claims
	if (selection.isOwner) {
		await tx.project.update({
			where: { id: projectId },
			data: { hackatimeProjects: selection.selected }
		});
	}
}
