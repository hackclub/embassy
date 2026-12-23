import type { Prisma, Submission } from '@/generated/prisma/client';
import { journalSeconds } from '@/lib/entry-seconds';
import { readHoursHold, roundHours, type HoursHold, type StoredHoursHold } from '@/lib/hoursHold';
import { entriesOfShip, shipsForJournal } from '@/lib/journalWindow';
import { shipHours } from '@/lib/reship';
import {
	isTyped,
	paidShipsElsewhere,
	timeSource,
	type ShipElsewhere,
	type TimeSource
} from '@/lib/shipRepo';
import {
	assertSubmissionCanBeAwarded,
	holdShipOf,
	HoursHeldError
} from '@/lib/submission-accounting';

type CappedShip = {
	id: string;
	userId: string;
	projectId: string | null;
	createdAt: Date;
	reshipBaselineHours: number | null;
	hackatimeHours: number | null;
	hackatimeWaived: boolean;
	journalHours: number | null;
	measuredJournalSeconds: number | null;
	teamLeadSubmissionId: string | null;
};

// the most a ship can be paid; null for a first ship without journal time to go by
export async function reshipHourLimit(
	db: Prisma.TransactionClient,
	ship: CappedShip
): Promise<number | null> {
	const measured = ship.measuredJournalSeconds;
	if (measured == null) {
		const typedFirst = ship.reshipBaselineHours == null && ship.journalHours != null;
		if (typedFirst || (ship.reshipBaselineHours == null && !ship.hackatimeWaived)) return null;
		if (ship.reshipBaselineHours == null && (await leadShippedJournalLink(db, ship))) return null;
		if (!ship.hackatimeWaived) return ship.hackatimeHours ?? 0;
		if (ship.journalHours != null) return ship.journalHours;
	}
	// clips can move to another project while a ship is sent back, so the stored time alone
	// could be paid twice
	const journal = ship.projectId
		? await journalOf(db, ship, ship.projectId)
		: { seconds: 0, editedSince: false };
	const present = Math.round(journal.seconds);
	// a first ship whose entries never held any time; taking clips off counts as an edit
	const neverTimed = present === 0 && !journal.editedSince;
	if (measured == null && ship.reshipBaselineHours == null && neverTimed) return null;
	const counted = measured ?? present;
	if (counted > 0 && present >= counted && !journal.editedSince) return counted / 3600;
	const found = journal.editedSince
		? 'The journal entries on this ship were changed after it shipped'
		: `The journal entries on this ship hold ${roundHours(present / 3600)}h now` +
			(measured == null ? '' : `, but ${roundHours(measured / 3600)}h was counted when it shipped`);
	throw new HoursHeldError({
		kind: 'unclearJournal',
		reason: `${found}, so nothing was paid. Reject this ship. The maker can ship again, and the entries still there are counted then.`,
		ships: [],
		paidHours: ship.reshipBaselineHours,
		typedHours: null,
		suggestedHours: null
	});
}

// for clocks that differ a little; nobody can edit an entry while its ship waits
const editMarginMs = 5000;

// the typed hours and the link are on the lead's row only, so a teammate's own entries say
// nothing about what the reviewer gives them
async function leadShippedJournalLink(
	db: Prisma.TransactionClient,
	ship: CappedShip
): Promise<boolean> {
	if (!ship.teamLeadSubmissionId) return false;
	const lead = await db.submission.findUnique({
		where: { id: ship.teamLeadSubmissionId },
		select: { journalUrl: true }
	});
	return Boolean(lead?.journalUrl);
}

async function journalOf(
	db: Prisma.TransactionClient,
	ship: CappedShip,
	projectId: string
): Promise<{ seconds: number; editedSince: boolean }> {
	const until = ship.createdAt;
	const entries = await db.journalEntry.findMany({
		where: { userId: ship.userId, projectId, createdAt: { lte: until } },
		select: {
			createdAt: true,
			updatedAt: true,
			unrecordedSeconds: true,
			lapses: { where: { createdAt: { lte: until } }, select: { durationSeconds: true } }
		}
	});
	const ships = await shipsForJournal(db, ship.userId, projectId);
	const { counted, unclear } = entriesOfShip(entries, ships, ship.id);
	return {
		seconds: unclear.length > 0 ? 0 : journalSeconds(counted),
		// typed time can stand in for clips that were moved away and paid elsewhere
		editedSince: counted.some((entry) => +entry.updatedAt > +until + editMarginMs)
	};
}

const howToPay = 'Pay it with the confirmed number under Held ships in Project tools.';

function nameOf(other: ShipElsewhere): string {
	return `"${other.project?.title ?? other.title}" (${other.createdAt.toISOString().slice(0, 10)}, ${roundHours(shipHours(other))}h, ${other.id})`;
}

async function typedHold(
	db: Prisma.TransactionClient,
	ship: Submission,
	approved: number | undefined
): Promise<HoursHold | null> {
	if (!isTyped(ship)) return null;
	const typedHours = ship.journalHours!;
	const { sameWork, otherFolder, sameWeeks } = await paidShipsElsewhere(db, ship);
	const paidElsewhere = sameWork.reduce((sum, other) => sum + shipHours(other), 0);
	const counted = ship.reshipBaselineHours != null || paidElsewhere > 0;
	if (!counted && otherFolder.length + sameWeeks.length === 0) return null;

	const paidHours = roundHours((ship.reshipBaselineHours ?? 0) + paidElsewhere);
	const reasons: string[] = [];
	if (counted) {
		reasons.push(
			`The maker typed ${roundHours(typedHours)}h themselves and ${paidHours}h was already counted on earlier ships, so an admin has to confirm how much is new.`
		);
	}
	if (paidElsewhere > 0) {
		reasons.push(`Paid with the same repo or journal: ${sameWork.map(nameOf).join(', ')}.`);
	}
	if (otherFolder.length > 0) {
		reasons.push(
			`The maker typed hours on another folder of the same repo: ${otherFolder.map(nameOf).join(', ')}. Pay this if it is different work.`
		);
	}
	if (sameWeeks.length > 0) {
		reasons.push(
			`The maker typed hours on another project in the same weeks: ${sameWeeks.map(nameOf).join(', ')}. Pay this if it is different work.`
		);
	}
	const approvedHours = approved === undefined ? undefined : roundHours(approved);
	if (approvedHours !== undefined) reasons.push(`The review approved ${approvedHours}h.`);
	reasons.push(howToPay);
	return {
		kind: 'typedHours',
		reason: reasons.join(' '),
		ships: [...sameWork, ...otherFolder, ...sameWeeks].map(holdShipOf),
		paidHours,
		typedHours,
		// never offer more than the reviewer gave
		suggestedHours: roundHours(
			Math.min(Math.max(0, typedHours - paidHours), approvedHours ?? Infinity)
		),
		...(approvedHours === undefined ? {} : { approvedHours })
	};
}

const sourceNames: Record<TimeSource, string> = {
	typed: 'typed hours',
	hackatime: 'Hackatime',
	clips: 'journal clips',
	mixed: 'Hackatime and typed hours',
	reviewer: 'the review, with no tracked time of its own'
};

// the same work timed two ways can't be told apart, so an admin says how much is new
async function otherSourceHold(
	db: Prisma.TransactionClient,
	ship: Submission,
	approved: number | undefined
): Promise<HoursHold | null> {
	const source = timeSource(ship);
	// a reship is never paid typed hours on top of its tracked ones
	const typedOnTop = ship.reshipBaselineHours == null ? (ship.journalHours ?? 0) : 0;
	const hoursFrom: Record<TimeSource, number> = {
		typed: 0,
		hackatime: (ship.hackatimeHours ?? 0) + typedOnTop,
		mixed: (ship.hackatimeHours ?? 0) + typedOnTop,
		clips: (ship.measuredJournalSeconds ?? 0) / 3600,
		reviewer: approved ?? 0
	};
	const tracked = hoursFrom[source];
	const ownHours = roundHours(tracked);
	if (ownHours <= 0) return null;
	const { sameWork } = await paidShipsElsewhere(db, ship);
	// two Hackatime names, or two sets of clips, are separate time
	const anyOverlaps = source === 'mixed' || source === 'reviewer';
	const others = sameWork.filter((other) => anyOverlaps || timeSource(other) !== source);
	if (others.length === 0) return null;

	// ships from before this project's last counted one were weighed when that one was paid
	const weighedUntil = await lastCountedAt(db, ship);
	const weighed = others.filter((other) => +other.createdAt < weighedUntil);
	const fresh = others.filter((other) => !weighed.includes(other));

	const paidHours = roundHours(fresh.reduce((sum, other) => sum + shipHours(other), 0));
	const approvedHours = approved === undefined ? undefined : roundHours(approved);
	const reasons = [`This ship has ${ownHours}h from ${sourceNames[source]}.`];
	if (fresh.length > 0) {
		reasons.push(
			`${paidHours}h timed another way was already paid with the same repo or journal: ${fresh.map(nameOf).join(', ')}.`
		);
	}
	if (weighed.length > 0) {
		reasons.push(
			`From before this project's last paid ship, so not taken off again: ${weighed.map(nameOf).join(', ')}.`
		);
	}
	if (approvedHours !== undefined) reasons.push(`The review approved ${approvedHours}h.`);
	reasons.push(
		'Pay only the time that is not in those ships, or all of it if this is different work. Reject this ship if none of it is new.',
		howToPay
	);
	return {
		kind: 'otherSource',
		reason: reasons.join(' '),
		ships: others.map(holdShipOf),
		paidHours,
		typedHours: null,
		suggestedHours: roundHours(
			Math.min(Math.max(0, ownHours - paidHours), approvedHours ?? Infinity)
		),
		ownHours,
		...(approvedHours === undefined ? {} : { approvedHours })
	};
}

async function lastCountedAt(db: Prisma.TransactionClient, ship: Submission): Promise<number> {
	if (!ship.countedShipIds?.length) return 0;
	const counted = await db.submission.findMany({
		where: { id: { in: ship.countedShipIds } },
		select: { createdAt: true }
	});
	return Math.max(0, ...counted.map((earlier) => +earlier.createdAt));
}

// a hold an admin can settle with a number
function questionHold(
	db: Prisma.TransactionClient,
	ship: Submission,
	approved: number | undefined
) {
	return isTyped(ship) ? typedHold(db, ship, approved) : otherSourceHold(db, ship, approved);
}

// another ship can be paid between the hold and the admin's click, which makes the number old
export async function changedQuestionHold(
	tx: Prisma.TransactionClient,
	submission: Submission
): Promise<HoursHold | null> {
	const stored = readHoursHold(submission.hoursHold);
	const current = await questionHold(tx, submission, stored?.approvedHours);
	if (!stored || !current) return null;
	const idsOf = (hold: HoursHold) =>
		hold.ships
			.map((ship) => ship.id)
			.sort()
			.join();
	return stored.paidHours === current.paidHours && idsOf(stored) === idsOf(current)
		? null
		: current;
}

// every path that awards goes through here; hoursConfirmed means an admin gave the number
export async function awardHourLimit(
	tx: Prisma.TransactionClient,
	submission: Submission,
	{
		hoursConfirmed = false,
		approvedHours,
		reportedHours
	}: { hoursConfirmed?: boolean; approvedHours?: number; reportedHours?: number } = {}
): Promise<number | null> {
	await assertSubmissionCanBeAwarded(tx, submission);
	// approvedHours stops at the tracked hours, which leaves out what was typed on top
	const reviewed =
		timeSource(submission) === 'mixed' ? (reportedHours ?? approvedHours) : approvedHours;
	const question = hoursConfirmed ? null : await questionHold(tx, submission, reviewed);
	if (question) throw new HoursHeldError(question);
	return reshipHourLimit(tx, submission);
}

export async function recordHoursHold(
	tx: Prisma.TransactionClient,
	submissionId: string,
	error: unknown,
	source: StoredHoursHold['source'],
	validZine: boolean,
	reviewed: Prisma.SubmissionUpdateInput = {}
): Promise<void> {
	if (!(error instanceof HoursHeldError)) return;
	const hold: StoredHoursHold = { ...error.hold, source, validZine };
	await tx.submission.update({
		where: { id: submissionId },
		data: { ...reviewed, hoursCheckAt: new Date(), hoursHold: hold }
	});
}
