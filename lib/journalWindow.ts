import type { Prisma } from '@/generated/prisma/client';
import { entrySeconds } from '@/lib/entry-seconds';
import { shipsLeftOut, stillCounts, type CountedShip } from '@/lib/shipOverlap';

export const unclearJournalMessage =
	"Some journal entries may already be counted on an earlier ship, and we can't tell which. Ask an organizer to check them.";

type Entry = Parameters<typeof entrySeconds>[0] & { createdAt: Date };

export async function shipsForJournal(
	db: Prisma.TransactionClient,
	userId: string,
	projectId: string
): Promise<CountedShip[]> {
	return db.submission.findMany({
		where: { userId, projectId },
		select: {
			id: true,
			createdAt: true,
			status: true,
			creditsAwarded: true,
			reshipBaselineHours: true,
			countedShipIds: true,
			hackatimeHours: true,
			ariApprovedHours: true
		}
	});
}

// per ship, whether it counted an entry written at that moment; null when nobody can tell
function coverageAt(at: Date, ships: CountedShip[]): Map<string, boolean | null> {
	const coverage = new Map<string, boolean | null>();
	const inOrder = [...ships].sort((first, second) => +first.createdAt - +second.createdAt);
	inOrder.forEach((ship, index) => {
		if (at > ship.createdAt) {
			coverage.set(ship.id, false);
			return;
		}
		const leftOut = shipsLeftOut(ship, inOrder);
		if (leftOut === null) {
			const maybeEarlier = inOrder.slice(0, index).some((earlier) => at <= earlier.createdAt);
			coverage.set(ship.id, maybeEarlier ? null : true);
			return;
		}
		const earlier = leftOut.map((id) => coverage.get(id));
		coverage.set(ship.id, earlier.includes(true) ? false : earlier.includes(null) ? null : true);
	});
	return coverage;
}

// the entries one ship counted, or with no ship given the ones the next ship would count
export function entriesOfShip<Written extends Entry>(
	entries: Written[],
	ships: CountedShip[],
	shipId: string | null
): { counted: Written[]; unclear: Written[] } {
	const counted: Written[] = [];
	const unclear: Written[] = [];
	for (const entry of entries) {
		const coverage = coverageAt(entry.createdAt, ships);
		let mine: boolean | null;
		if (shipId !== null) mine = coverage.get(shipId) ?? false;
		else {
			const taken = ships.filter(stillCounts).map((ship) => coverage.get(ship.id));
			mine = taken.includes(true) ? false : taken.includes(null) ? null : true;
		}
		if (mine) counted.push(entry);
		else if (mine === null && entrySeconds(entry) > 0) unclear.push(entry);
	}
	return { counted, unclear };
}
