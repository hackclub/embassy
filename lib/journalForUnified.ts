import { prisma } from '@/lib/prisma';
import { buildAriJournals, journalSnapshotEntry } from '@/lib/ari-journals';
import { entrySeconds } from '@/lib/entry-seconds';
import { readJournalEvidence, type JournalEvidence } from '@/lib/journalEvidence';
import { entriesOfShip, shipsForJournal } from '@/lib/journalWindow';
import { plainLine } from '@/lib/plainLine';
import type { CountedEntry, EmbassyJournal } from '@/lib/unifiedJournal';
import type { Submission } from '@/generated/prisma/client';

const timelapseLink = /https:\/\/lapse\.hackclub\.com\/timelapse\/[\w-]{4,64}/g;

type Ship = Pick<
	Submission,
	| 'id'
	| 'userId'
	| 'projectId'
	| 'createdAt'
	| 'countedShipIds'
	| 'teamLeadSubmissionId'
	| 'journalHours'
	| 'journalUrl'
	| 'journalMarkdown'
	| 'journalFetchedAt'
	| 'journalEvidence'
>;

export type ShipJournal = {
	embassy: EmbassyJournal | null;
	embassySeconds: number;
	repoHours: number | null;
	sections: string[];
	lapseLinks: string[];
	trackingNote: string | null;
};

async function readEntries(projectId: string, userId: string, until: Date) {
	const entries = await prisma.journalEntry.findMany({
		where: { projectId, userId, createdAt: { lte: until } },
		orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }],
		select: {
			id: true,
			userId: true,
			projectId: true,
			title: true,
			content: true,
			entryDate: true,
			createdAt: true,
			imageUrls: true,
			unrecordedSeconds: true,
			lapses: {
				where: { createdAt: { lte: until } },
				orderBy: { createdAt: 'asc' },
				select: { lapseTimelapseId: true, durationSeconds: true, name: true, createdAt: true }
			}
		}
	});
	return entries.map((entry) => ({
		...entry,
		lapses: entry.lapses.filter((clip) => clip.createdAt <= until)
	}));
}

type StoredEntry = Awaited<ReturnType<typeof readEntries>>[number];

// the review names entries by their place in the list it was sent
function sentPlaces(ship: Ship, entries: StoredEntry[]): Map<string, number> {
	const { entryIds } = buildAriJournals(
		entries,
		{ projectId: ship.projectId ?? '', userId: ship.userId },
		journalSnapshotEntry(ship) ? 1 : 0
	);
	return new Map(entryIds.map((entryId, place) => [entryId, place]));
}

function countedEntry(entry: StoredEntry, place: number | undefined, evidence: JournalEvidence) {
	const seconds = entrySeconds(entry);
	const typedSeconds = Math.max(0, entry.unrecordedSeconds);
	const cut = evidence.cuts.find((row) => row.index === place && row.claimedSeconds === seconds);
	const title = entry.title.trim() || entry.content.trim().split('\n')[0];
	return {
		date: entry.entryDate,
		title: title ?? '',
		lapseSeconds: seconds - typedSeconds,
		typedSeconds,
		pictures: entry.imageUrls.length,
		lapseLinks: entry.lapses.map(
			(clip) => `https://lapse.hackclub.com/timelapse/${encodeURIComponent(clip.lapseTimelapseId)}`
		),
		cut: cut ? { creditedSeconds: cut.creditedSeconds, reason: cut.reason } : null
	} satisfies CountedEntry;
}

async function embassyEntries(
	ship: Ship,
	evidence: JournalEvidence,
	keptBy: EmbassyJournal['keptBy']
): Promise<EmbassyJournal | null> {
	if (!ship.projectId) return null;
	const written = await readEntries(ship.projectId, ship.userId, ship.createdAt);
	if (written.length === 0) return null;
	const ships = await shipsForJournal(prisma, ship.userId, ship.projectId);
	const { counted, unclear } = entriesOfShip(written, ships, ship.id);
	const places = sentPlaces(ship, counted);
	const isLeftOut = (entry: StoredEntry) => {
		const place = places.get(entry.id);
		return place !== undefined && evidence.notCounted.includes(place);
	};
	const leftOut = counted.filter(isLeftOut);
	return {
		entries: counted
			.filter((entry) => !isLeftOut(entry))
			.map((entry) => countedEntry(entry, places.get(entry.id), evidence)),
		leftOut: {
			count: leftOut.length,
			seconds: leftOut.reduce((total, entry) => total + entrySeconds(entry), 0)
		},
		unclear: unclear.length,
		keptBy
	};
}

// a teammate's row shipped with the lead's journal when they wrote none themselves
async function leadJournal(ship: Ship): Promise<EmbassyJournal | null> {
	if (!ship.teamLeadSubmissionId) return null;
	const lead = await prisma.submission.findUnique({ where: { id: ship.teamLeadSubmissionId } });
	return lead ? embassyEntries(lead, readJournalEvidence(lead.journalEvidence), 'lead') : null;
}

function headingsOf(markdown: string): string[] {
	const lines = markdown.replace(/```[\s\S]*?(?:```|$)/g, '').split('\n');
	return lines.filter((line) => /^\s{0,3}#{1,6}\s+\S/.test(line)).map((line) => line.trim());
}

function newInJournal(
	markdown: string,
	earlier: string[]
): { sections: string[]; links: string[] } {
	const seenHeadings = new Set(earlier.flatMap(headingsOf));
	const seenLinks = new Set(earlier.flatMap((text) => text.match(timelapseLink) ?? []));
	return {
		sections: headingsOf(markdown)
			.filter((heading) => !seenHeadings.has(heading))
			.map((heading) => plainLine(heading, 100))
			.filter(Boolean),
		links: (markdown.match(timelapseLink) ?? []).filter((link) => !seenLinks.has(link))
	};
}

async function earlierJournals(ship: Ship): Promise<string[]> {
	if (ship.countedShipIds.length === 0) return [];
	const ships = await prisma.submission.findMany({
		where: { id: { in: ship.countedShipIds } },
		select: { journalMarkdown: true }
	});
	return ships.flatMap((earlier) => (earlier.journalMarkdown ? [earlier.journalMarkdown] : []));
}

export async function journalForUnified(ship: Ship): Promise<ShipJournal> {
	const evidence = readJournalEvidence(ship.journalEvidence);
	const keptBy = ship.teamLeadSubmissionId ? 'teammate' : 'maker';
	const own = await embassyEntries(ship, evidence, keptBy);
	const embassy = own && own.entries.length > 0 ? own : ((await leadJournal(ship)) ?? own);
	const saved = ship.journalMarkdown
		? newInJournal(ship.journalMarkdown, await earlierJournals(ship))
		: { sections: [], links: [] };
	const entries = embassy?.entries ?? [];
	const ownEntries = embassy?.keptBy === 'lead' ? [] : entries;
	return {
		embassy,
		embassySeconds: ownEntries.reduce(
			(total, entry) => total + entry.lapseSeconds + entry.typedSeconds,
			0
		),
		repoHours: ship.journalHours,
		sections: saved.sections,
		lapseLinks: [...new Set([...ownEntries.flatMap((entry) => entry.lapseLinks), ...saved.links])],
		trackingNote: evidence.trackingNote
	};
}
