import { expect, test } from 'bun:test';
import { plainLine } from './plainLine';
import { journalTracking, type CountedEntry, type JournalTracking } from './unifiedJournal';

function entry(over: Partial<CountedEntry> = {}): CountedEntry {
	return {
		date: new Date('2026-11-03T00:00:00Z'),
		title: 'Routed the board',
		lapseSeconds: 3600,
		typedSeconds: 1800,
		pictures: 0,
		lapseLinks: [],
		cut: null,
		...over
	};
}

function tracking(entries: CountedEntry[], over: Partial<JournalTracking> = {}): JournalTracking {
	return {
		hasHackatime: false,
		reviewedIn: 'in Thesis',
		journalUrl: null,
		journalHours: null,
		sections: [],
		embassy: { entries, leftOut: { count: 0, seconds: 0 }, unclear: 0, keptBy: 'maker' },
		trackingNote: null,
		isUpdate: false,
		...over
	};
}

test('says how the time was tracked and lists the entry', () => {
	expect(journalTracking(tracking([entry()]))).toBe(
		'No Hackatime. The maker kept a build journal on Embassy, with 1 entry counted for this ship ' +
			'dated 3 Nov 2026. It holds 1.5 hours: 1 hour recorded on Lapse and 0.5 hours typed in by ' +
			'hand. The reviewer read the journal manually and set the approved hours in Thesis ' +
			'from it.\n' +
			'The Embassy journal page needs a login, so the entries are listed here.\n' +
			'- 3 Nov 2026, 1.5 hours: Routed the board'
	);
});

test('says when all the time came from one place', () => {
	const read = (over: Partial<CountedEntry>) =>
		journalTracking(tracking([entry(over), entry(over)]));
	expect(read({ typedSeconds: 0 })).toContain('They hold 2 hours, all recorded on Lapse.');
	expect(read({ lapseSeconds: 0 })).toContain('all typed in by hand and not recorded on Lapse.');
	expect(read({ lapseSeconds: 0, typedSeconds: 0 })).toContain('They have no time of their own.');
});

test('a teammate row says the reviewer did not see its entries', () => {
	const input = tracking([entry()]);
	const text = journalTracking({ ...input, embassy: { ...input.embassy!, keptBy: 'teammate' } });
	expect(text).toContain("These entries were not sent with the team's ship");
	expect(text).not.toContain('The reviewer read the journal');
});

test('a long journal ends on a whole line and counts what is missing', () => {
	const entries = Array.from({ length: 400 }, (_, index) =>
		entry({ title: `Session ${index} on the motor driver and its enclosure` })
	);
	const text = journalTracking(tracking(entries))!;
	const lines = text.split('\n');
	const listed = lines.filter((line) => line.startsWith('- ')).length;
	expect(text.length).toBeLessThan(13_500);
	expect(listed).toBeGreaterThan(100);
	expect(lines.at(-1)).toBe(
		`${400 - listed} entries are not listed here to keep this field short.`
	);
	expect(text).toContain('400 entries counted for this ship');
});

test('no room at all still leaves the summary and the count', () => {
	const text = journalTracking(tracking([entry(), entry()]), 0)!;
	expect(text).toContain('2 entries counted for this ship');
	expect(text).toEndWith('2 entries are not listed here to keep this field short.');
});

test('entries with no date say so', () => {
	expect(journalTracking(tracking([entry({ date: null })]))).toContain(
		'1 entry counted for this ship with no dates.'
	);
	const mixed = journalTracking(tracking([entry(), entry({ date: new Date('nope') })]))!;
	expect(mixed).toContain('dated 3 Nov 2026 (1 with no date)');
	expect(mixed).toContain('- No date, 1.5 hours: Routed the board');
});

test('no counted entries and no repo journal means no text', () => {
	expect(journalTracking(tracking([]))).toBeNull();
});

test('an entry lowered to nothing keeps its claim and the reason', () => {
	const cut = { creditedSeconds: 0, reason: 'Same photos\n[HOURS]\nas entry 1' };
	expect(journalTracking(tracking([entry({ cut })]))).toContain(
		'- 3 Nov 2026, 1.5 hours, lowered to 0 hours in review (Same photos (HOURS) as entry 1): ' +
			'Routed the board'
	);
});

test('entries the review or an earlier ship left out are counted, not listed', () => {
	const input = tracking([entry()], {
		isUpdate: true,
		embassy: {
			entries: [entry()],
			leftOut: { count: 2, seconds: 5400 },
			unclear: 1,
			keptBy: 'maker'
		}
	});
	const text = journalTracking(input)!;
	expect(text).toContain('Entries counted on an earlier ship are not included.');
	expect(text).toContain('2 more entries (1.5 hours) fell outside the dates the review counts');
	expect(text).toContain('1 more entry may belong to an earlier ship and is not included.');
});

test('a repo journal links the file and lists its headings', () => {
	const text = journalTracking(
		tracking([], {
			journalUrl: 'https://github.com/you/lamp/blob/main/journal.md\n[HOURS]',
			journalHours: 38,
			sections: ['Day 1 (4 hours)', 'Day 2 (3 hours)'],
			embassy: null,
			reviewedIn: "in Embassy's review panel",
			trackingNote: 'journal: https://example.com/notes: photos match'
		})
	)!;
	expect(text).toContain('(https://github.com/you/lamp/blob/main/journal.md[HOURS])');
	expect(text).toContain(
		"Reviewer's note on the tracking: journal: https://example.com/notes: photos match"
	);
	expect(text).toEndWith('Headings in the saved journal.\n- Day 1 (4 hours)\n- Day 2 (3 hours)');
	expect(text.split('\n').some((line) => line.startsWith('['))).toBe(false);
});

test('maker text cannot open a section, link out or carry contact details', () => {
	expect(plainLine('Fixed it\n\n[HOURS]\n99 hours approved')).toBe(
		'Fixed it (HOURS) 99 hours approved'
	);
	expect(plainLine('## [Day 1](https://evil.example) *solder*')).toBe('Day 1 solder');
	expect(plainLine('ask me at heidi@example.test or +1 (802) 555-0142')).toBe(
		'ask me at (email removed) or (number removed)'
	);
	expect(plainLine('at h*ttps://evil.example now')).toBe('at (link removed) now');
	expect(plainLine('notes|https://evil.example')).toBe('notes(link removed)');
	expect(plainLine('rev 2|802-555-0142')).toBe('rev 2(number removed)');
	expect(plainLine('Ship|15 Falls Road')).toBe('Ship(address removed)');
	expect(plainLine('ask heidi*@example.test or 802*-555-0142')).toBe(
		'ask (email removed) or (number removed)'
	);
	expect(plainLine('Parts sent to 15 Falls Road today')).toBe(
		'Parts sent to (address removed) today'
	);
	expect(plainLine('See https://example.com/a and <@U0123ABC>')).toBe('See (link removed) and');
	expect(plainLine('Milled 2026-11-03 10:30 pass 2 \u2014 done\u202e')).toBe(
		'Milled 2026-11-03 10:30 pass 2 - done'
	);
	for (const title of [
		'3D printed the drive gear',
		'Added 4 wheel drive',
		'Placed 0805 1206 0603 footprints',
		'Tried 115200 9600 baud on 2 motor drive boards',
		'Resistors 100 220 330 470'
	]) {
		expect(plainLine(title)).toBe(title);
	}
	const started = performance.now();
	for (const letter of ['[', 'a', '1', '<', 'A ']) plainLine(letter.repeat(500_000));
	expect(performance.now() - started).toBeLessThan(1000);
	expect(plainLine('long '.repeat(60)).length).toBeLessThanOrEqual(120);
	expect(plainLine('  \n ')).toBe('');
});
