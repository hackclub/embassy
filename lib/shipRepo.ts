import type { Prisma, Submission } from '@/generated/prisma/client';
import { journalRawUrl } from '@/lib/journal-url';
import { hasRepo, shareRepo, shareWork } from '@/lib/sameWork';
import { stillCounts } from '@/lib/shipOverlap';

type RepoProject = {
	title: string;
	githubUrl: string | null;
	createdAt: Date;
	deletedAt: Date | null;
};
export type ShipElsewhere = Submission & { project: RepoProject | null };

function journalKey(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const plain = raw
		.trim()
		.replace(/[?#].*$/, '')
		.replace(/\/+$/, '');
	return (journalRawUrl(plain) ?? plain).toLowerCase() || null;
}

function shareJournal(first: Submission, second: Submission): boolean {
	const key = journalKey(first.journalUrl);
	return key !== null && key === journalKey(second.journalUrl);
}

async function shipsElsewhere(
	db: Prisma.TransactionClient,
	submission: Submission,
	where: Prisma.SubmissionWhereInput
): Promise<ShipElsewhere[]> {
	const ships = await db.submission.findMany({
		where: { userId: submission.userId, projectId: { not: submission.projectId }, ...where },
		include: {
			project: { select: { title: true, githubUrl: true, createdAt: true, deletedAt: true } }
		}
	});
	return ships.filter((ship) => ship.projectId !== submission.projectId);
}

function projectOf(db: Prisma.TransactionClient, projectId: string) {
	return db.project.findUnique({
		where: { id: projectId },
		select: { githubUrl: true, createdAt: true, deletedAt: true }
	});
}

// a project deleted and made again can carry the same typed or journal hours twice
export async function shipsOfRemadeProjects(
	db: Prisma.TransactionClient,
	submission: Submission
): Promise<ShipElsewhere[]> {
	if (!submission.projectId) return [];
	const project = await projectOf(db, submission.projectId);
	const own = { url: submission.url, project };
	if (!hasRepo(own)) return [];
	const ships = await shipsElsewhere(db, submission, {});
	return ships.filter(
		(ship) => (project?.deletedAt || ship.project?.deletedAt) && shareWork(own, ship)
	);
}

type Counting = {
	projectId: string | null;
	createdAt: Date;
	status: string;
	creditsAwarded: number | null;
};

// from the later of the project's start and the ship before it, up to the ship itself
function periodOf(ship: Counting, projectStart: Date | undefined, ships: Counting[]) {
	const earlier = ships
		.filter((other) => other.projectId === ship.projectId && other.createdAt < ship.createdAt)
		.filter(stillCounts)
		.map((other) => +other.createdAt);
	return { from: Math.max(+(projectStart ?? 0), ...earlier), to: +ship.createdAt };
}

export type PaidElsewhere = {
	sameWork: ShipElsewhere[];
	otherFolder: ShipElsewhere[];
	sameWeeks: ShipElsewhere[];
};
const noneElsewhere: PaidElsewhere = { sameWork: [], otherFolder: [], sameWeeks: [] };

// the number is the maker's own; time typed into our journal entries is measured instead
export function isTyped(ship: Submission): boolean {
	return ship.hackatimeWaived && ship.measuredJournalSeconds == null && ship.journalHours != null;
}

export type TimeSource = 'typed' | 'hackatime' | 'clips' | 'mixed' | 'reviewer';

export function timeSource(ship: Submission): TimeSource {
	if (ship.hackatimeWaived) {
		if (isTyped(ship)) return 'typed';
		// teammate rows of a journal link and old journal ships get their hours from the review
		return ship.measuredJournalSeconds == null ? 'reviewer' : 'clips';
	}
	// a tracked ship of a hardware project can carry typed journal hours on top
	return ship.journalHours != null ? 'mixed' : 'hackatime';
}

// the maker's paid ships on other projects: on the same work or journal whatever timed them,
// and typed ones in another folder of the repo or only made in the same weeks
export async function paidShipsElsewhere(
	db: Prisma.TransactionClient,
	submission: Submission
): Promise<PaidElsewhere> {
	if (!submission.projectId) return noneElsewhere;
	const paid = (
		await shipsElsewhere(db, submission, {
			OR: [{ status: 'ACCEPTED' }, { creditsAwarded: { not: null } }]
		})
	).filter((ship) => !submission.countedShipIds.includes(ship.id));
	if (paid.length === 0) return noneElsewhere;

	const project = await projectOf(db, submission.projectId);
	const own = { url: submission.url, project };
	const isSameWork = (ship: ShipElsewhere) =>
		shareWork(own, ship) || shareJournal(submission, ship);
	const ships = await db.submission.findMany({
		where: { userId: submission.userId },
		select: { projectId: true, createdAt: true, status: true, creditsAwarded: true }
	});
	const period = periodOf(submission, project?.createdAt, ships);
	const inSameWeeks = (ship: ShipElsewhere) => {
		const other = periodOf(ship, ship.project?.createdAt, ships);
		return period.from < other.to && other.from < period.to;
	};
	const others = paid.filter((ship) => isTyped(ship) && !isSameWork(ship));
	return {
		sameWork: paid.filter(isSameWork),
		otherFolder: others.filter((ship) => shareRepo(own, ship)),
		sameWeeks: others.filter((ship) => !shareRepo(own, ship) && inSameWeeks(ship))
	};
}
