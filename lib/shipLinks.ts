import type { Prisma } from '@/generated/prisma/client';

type ShipLinkRow = { shippedDemoUrl?: string | null; shippedThumbnailUrl?: string | null };
type ProjectLinks = { demoUrl: string | null; thumbnailUrl: string | null };

const noDoubleDip = { doubleDipYsws: null, doubleDipMatchedOn: null, doubleDipCheckedAt: null };

function otherApprovals(row: { id: string; projectId: string | null }) {
	return {
		projectId: row.projectId,
		id: { not: row.id },
		status: 'ACCEPTED' as const,
		OR: [{ teamLeadSubmissionId: null }, { teamLeadSubmissionId: { not: row.id } }]
	};
}

async function hasLaterApproval(
	tx: Prisma.TransactionClient,
	row: { id: string; projectId: string | null; createdAt: Date }
): Promise<boolean> {
	const later = await tx.submission.findFirst({
		where: { ...otherApprovals(row), createdAt: { gt: row.createdAt } },
		select: { id: true }
	});
	return later !== null;
}

export function reviewedLinks(row: ShipLinkRow, project: ProjectLinks | null): ProjectLinks {
	return {
		demoUrl: row.shippedDemoUrl ?? project?.demoUrl ?? null,
		thumbnailUrl: row.shippedThumbnailUrl ?? project?.thumbnailUrl ?? null
	};
}

// call inside the approval transaction; earlier ships keep the links they were reviewed with
export async function publishShipLinks(
	tx: Prisma.TransactionClient,
	row: ShipLinkRow & { id: string; projectId: string | null; createdAt: Date }
): Promise<void> {
	if (!row.projectId || (!row.shippedDemoUrl && !row.shippedThumbnailUrl)) return;
	if (await hasLaterApproval(tx, row)) return;
	const project = await tx.project.findUnique({
		where: { id: row.projectId },
		select: { demoUrl: true, thumbnailUrl: true, doubleDipMatchedOn: true }
	});
	if (!project) return;
	const next = reviewedLinks(row, project);
	const earlierShips = {
		projectId: row.projectId,
		id: { not: row.id },
		AND: [
			{ OR: [{ teamLeadSubmissionId: null }, { teamLeadSubmissionId: { not: row.id } }] },
			{ OR: [{ status: 'ACCEPTED' as const }, { ariDecision: 'approved' }] }
		]
	};
	const demoChanged = next.demoUrl !== project.demoUrl;
	if (demoChanged && project.demoUrl) {
		await tx.submission.updateMany({
			where: { ...earlierShips, shippedDemoUrl: null },
			data: { shippedDemoUrl: project.demoUrl }
		});
	}
	if (next.thumbnailUrl !== project.thumbnailUrl && project.thumbnailUrl) {
		await tx.submission.updateMany({
			where: { ...earlierShips, shippedThumbnailUrl: null },
			data: { shippedThumbnailUrl: project.thumbnailUrl }
		});
	}
	await tx.project.update({
		where: { id: row.projectId },
		data: {
			...next,
			// that match was about the link being replaced; the unified push checks the new one
			...(demoChanged && project.doubleDipMatchedOn === 'demo_url' ? noDoubleDip : {})
		}
	});
}

// call where an approval is taken back, with the row as it was while approved
export async function takeBackShipLinks(
	tx: Prisma.TransactionClient,
	row: ShipLinkRow & { id: string; projectId: string | null; status: string; createdAt: Date }
): Promise<void> {
	if (row.status !== 'ACCEPTED' || !row.projectId) return;
	if (!row.shippedDemoUrl && !row.shippedThumbnailUrl) return;
	const project = await tx.project.findUnique({
		where: { id: row.projectId },
		select: { demoUrl: true, thumbnailUrl: true, doubleDipMatchedOn: true }
	});
	if (!project || (await hasLaterApproval(tx, row))) return;
	const earlier = await tx.submission.findMany({
		where: { ...otherApprovals(row), createdAt: { lt: row.createdAt } },
		orderBy: { createdAt: 'desc' },
		select: { shippedDemoUrl: true, shippedThumbnailUrl: true }
	});
	const demoUrl = earlier.find((ship) => ship.shippedDemoUrl)?.shippedDemoUrl;
	const thumbnailUrl = earlier.find((ship) => ship.shippedThumbnailUrl)?.shippedThumbnailUrl;
	const restoresDemo =
		Boolean(demoUrl && row.shippedDemoUrl) && project.demoUrl === row.shippedDemoUrl;
	const restoresThumbnail =
		Boolean(thumbnailUrl && row.shippedThumbnailUrl) &&
		project.thumbnailUrl === row.shippedThumbnailUrl;
	if (!restoresDemo && !restoresThumbnail) return;
	await tx.project.update({
		where: { id: row.projectId },
		data: {
			...(restoresDemo ? { demoUrl } : {}),
			...(restoresThumbnail ? { thumbnailUrl } : {}),
			...(restoresDemo && project.doubleDipMatchedOn === 'demo_url' ? noDoubleDip : {})
		}
	});
}
