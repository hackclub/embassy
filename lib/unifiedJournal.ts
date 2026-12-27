import { oneLine, plainLine } from '@/lib/plainLine';

export type CountedEntry = {
	date: Date | null;
	title: string;
	lapseSeconds: number;
	typedSeconds: number;
	pictures: number;
	lapseLinks: string[];
	cut: { creditedSeconds: number; reason: string } | null;
};

export type EmbassyJournal = {
	entries: CountedEntry[];
	leftOut: { count: number; seconds: number };
	unclear: number;
	// only the entries of the maker who shipped are sent to the review
	keptBy: 'maker' | 'teammate' | 'lead';
};

export type JournalTracking = {
	hasHackatime: boolean;
	reviewedIn: string;
	journalUrl: string | null;
	journalHours: number | null;
	sections: string[];
	embassy: EmbassyJournal | null;
	trackingNote: string | null;
	isUpdate: boolean;
};

const mostListed = 12_000;

export function hoursText(hours: number): string {
	const rounded = Math.round(hours * 100) / 100;
	return `${rounded} ${rounded === 1 ? 'hour' : 'hours'}`;
}

function secondsText(seconds: number): string {
	return hoursText(seconds / 3600);
}

function countText(count: number, one: string, many: string): string {
	return `${count} ${count === 1 ? one : many}`;
}

function dayText(date: Date | null): string | null {
	if (!date || Number.isNaN(+date)) return null;
	return date.toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

function entrySeconds(entry: CountedEntry): number {
	return entry.lapseSeconds + entry.typedSeconds;
}

function sum(entries: CountedEntry[], read: (entry: CountedEntry) => number): number {
	return entries.reduce((total, entry) => total + read(entry), 0);
}

function datesText(entries: CountedEntry[]): string {
	const dated = entries
		.map((entry) => entry.date)
		.filter((date): date is Date => dayText(date) !== null)
		.sort((first, second) => +first - +second);
	const first = dayText(dated[0] ?? null);
	const last = dayText(dated[dated.length - 1] ?? null);
	const undated = entries.length - dated.length;
	if (!first || !last) return ' with no dates';
	const range = first === last ? ` dated ${first}` : ` dated ${first} to ${last}`;
	return undated > 0 ? `${range} (${undated} with no date)` : range;
}

function entryLine(entry: CountedEntry): string {
	const seconds = entrySeconds(entry);
	const time = seconds > 0 ? secondsText(seconds) : 'no time given';
	const cut = entry.cut
		? `, lowered to ${secondsText(entry.cut.creditedSeconds)} in review` +
			(entry.cut.reason ? ` (${oneLine(entry.cut.reason, 300)})` : '')
		: '';
	const title = plainLine(entry.title, 100) || 'untitled entry';
	const extras = [
		...entry.lapseLinks.map((link) => `Lapse ${link}`),
		...(entry.pictures > 0 ? [countText(entry.pictures, 'picture', 'pictures')] : [])
	];
	const evidence = extras.length > 0 ? `. ${extras.join(', ')}` : '';
	return `- ${dayText(entry.date) ?? 'No date'}, ${time}${cut}: ${title}${evidence}`;
}

function fitLines(lines: string[], room: number, one: string, many: string): string[] {
	const kept: string[] = [];
	let used = 0;
	for (const line of lines) {
		if (used + line.length + 1 > room) break;
		kept.push(line);
		used += line.length + 1;
	}
	const hidden = lines.length - kept.length;
	if (hidden === 0) return kept;
	return [...kept, `${countText(hidden, one, many)} not listed here to keep this field short.`];
}

function repoJournal(input: JournalTracking, url: string): string {
	const kept = `a build journal kept in the project repository (${url})`;
	if (input.journalHours != null && input.journalHours > 0) {
		return (
			`The maker reported ${hoursText(input.journalHours)} of build time ` +
			`${input.hasHackatime ? 'outside Hackatime ' : ''}on Embassy at submission, taken from ` +
			`${kept}; Embassy saved the journal as it was at that time.`
		);
	}
	return input.hasHackatime
		? `The maker also has ${kept} and claimed no extra hours from it.`
		: `Build time is logged by the maker in ${kept}.`;
}

function timeText(lapse: number, typed: number, isSingle: boolean): string {
	if (lapse + typed === 0)
		return `${isSingle ? 'It has' : 'They have'} no time of ${isSingle ? 'its' : 'their'} own.`;
	const total = `${isSingle ? 'It holds' : 'They hold'} ${secondsText(lapse + typed)}`;
	if (typed === 0) return `${total}, all recorded on Lapse.`;
	if (lapse === 0) return `${total}, all typed in by hand and not recorded on Lapse.`;
	return (
		`${total}: ${secondsText(lapse)} recorded on Lapse and ${secondsText(typed)} typed in ` +
		`by hand.`
	);
}

function embassyJournal(input: JournalTracking, journal: EmbassyJournal): string {
	const { entries, leftOut, unclear } = journal;
	const lapse = sum(entries, (entry) => entry.lapseSeconds);
	const typed = sum(entries, (entry) => entry.typedSeconds);
	const alsoWrote = input.hasHackatime || input.journalUrl !== null;
	const writer = journal.keptBy === 'lead' ? 'The teammate who shipped for the team' : 'The maker';
	const time = timeText(lapse, typed, entries.length === 1);
	const parts = [
		`${writer} ${alsoWrote ? 'also ' : ''}kept a build journal on Embassy, with ` +
			`${countText(entries.length, 'entry', 'entries')} counted for this ship` +
			`${datesText(entries)}. ${time}`
	];
	if (input.isUpdate) parts.push('Entries counted on an earlier ship are not included.');
	if (leftOut.count > 0) {
		parts.push(
			`${countText(leftOut.count, 'more entry', 'more entries')} ` +
				`(${secondsText(leftOut.seconds)}) fell outside the dates the review counts, so ` +
				`${leftOut.count === 1 ? 'it is' : 'they are'} not included.`
		);
	}
	if (unclear > 0) {
		parts.push(
			`${countText(unclear, 'more entry', 'more entries')} may belong to an earlier ship and ` +
				`${unclear === 1 ? 'is' : 'are'} not included.`
		);
	}
	return parts.join(' ');
}

function decision(input: JournalTracking): string {
	if (input.embassy?.keptBy === 'teammate' && !input.journalUrl) {
		return (
			`These entries were not sent with the team's ship, so the reviewer set this maker's ` +
			`hours ${input.reviewedIn} without them.`
		);
	}
	return input.hasHackatime
		? `The reviewer read the journal next to Hackatime and set the approved hours ${input.reviewedIn}.`
		: `The reviewer read the journal manually and set the approved hours ${input.reviewedIn} from it.`;
}

export function journalTracking(input: JournalTracking, room = mostListed): string | null {
	const url = input.journalUrl?.replace(/\s+/g, '') || null;
	const embassy = input.embassy && input.embassy.entries.length > 0 ? input.embassy : null;
	if (!url && !embassy) return null;
	const intro = [
		input.hasHackatime ? 'Hackatime covers the tracked time above.' : 'No Hackatime.',
		...(url ? [repoJournal(input, url)] : []),
		...(embassy ? [embassyJournal(input, embassy)] : []),
		decision(input)
	].join(' ');
	const note = oneLine(input.trackingNote, 1000);
	const lines = embassy
		? fitLines(
				embassy.entries.map(entryLine),
				Math.min(room, mostListed),
				'entry is',
				'entries are'
			)
		: fitLines(
				input.sections.map((heading) => `- ${heading}`),
				Math.min(room, mostListed),
				'heading is',
				'headings are'
			);
	const heading = embassy
		? 'The Embassy journal page needs a login, so the entries are listed here.'
		: `Headings in the saved journal${input.isUpdate ? ' that are new since the earlier ship' : ''}.`;
	return [
		intro,
		...(note ? [`Reviewer's note on the tracking: ${note}`] : []),
		...(lines.length > 0 ? [heading, ...lines] : [])
	].join('\n');
}
