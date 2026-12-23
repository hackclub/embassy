import { prisma } from '@/lib/prisma';
import { getLinkedAccount } from '@/lib/hackatime';
import { hardwareJournalSeconds } from '@/lib/journal-lapse';
import { projectTrackIsHardware } from '@/lib/project-track';
import {
	approvedShipsOf,
	lockedNames,
	readShipTime,
	type ApprovedShip
} from '@/lib/reshipWindow';

type Measured =
	| { kind: 'journal'; seconds: number }
	| { kind: 'unclearJournal' }
	| { kind: 'waived' }
	| { kind: 'unlinked' }
	| { kind: 'noProjects' }
	| { kind: 'expired' }
	| { kind: 'unavailable' }
	| { kind: 'archived'; names: string[] }
	| { kind: 'missing'; names: string[] }
	| { kind: 'tracked'; seconds: number; hackatimeUid: string };

export type ShipMeasure = Measured & { approvedShips: number };

type MeasuredProject = { id: string; track: string; journalUrl?: string | null };

export async function measureShip(
	project: MeasuredProject,
	userId: string,
	sourceProjects: string[]
): Promise<ShipMeasure> {
	// read first, so a review landing during the reads below shows up as a changed count
	const ships = await approvedShipsOf(prisma, project.id, userId);
	const measured = await measure(project, userId, sourceProjects, ships);
	return { ...measured, approvedShips: ships.length };
}

async function measure(
	project: MeasuredProject,
	userId: string,
	sourceProjects: string[],
	ships: ApprovedShip[]
): Promise<Measured> {
	const hardware = projectTrackIsHardware(project.track);

	if (hardware && !project.journalUrl) {
		const journal = await hardwareJournalSeconds(userId, project.id);
		if (journal.unclear) return { kind: 'unclearJournal' };
		if (journal.seconds > 0) return { kind: 'journal', seconds: journal.seconds };
	}

	// once Hackatime time was counted here, unlinking it can't switch the ship to typed hours
	const mayWaive = hardware && lockedNames(ships).length === 0;
	if (mayWaive && sourceProjects.length === 0) return { kind: 'waived' };

	const linked = await getLinkedAccount(userId);
	if (!linked) return { kind: mayWaive ? 'waived' : 'unlinked' };
	if (sourceProjects.length === 0) return { kind: 'noProjects' };

	const { accessToken, hackatimeUid } = linked;
	const read = await readShipTime(accessToken, hackatimeUid, ships, sourceProjects);
	if (read.kind !== 'ok') return { kind: read.kind };
	if (read.archived.length > 0) return { kind: 'archived', names: read.archived };
	if (read.missing.length > 0) return { kind: 'missing', names: read.missing };

	const seconds = [...read.seconds.values()].reduce((sum, value) => sum + value, 0);
	return { kind: 'tracked', seconds, hackatimeUid };
}
