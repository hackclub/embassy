import {
	fetchProjectDateRanges,
	type HackatimeProjectRange,
	type HackatimeWindowRead
} from '@/lib/hackatime';

export type ProjectTimes = { first_at: string | null; last_at: string | null };

type ProjectRows = Extract<HackatimeWindowRead, { kind: 'ok' }>['rows'];

const noTimes: ProjectTimes = { first_at: null, last_at: null };

function wholeSecond(milliseconds: number): string {
	return new Date(Math.floor(milliseconds / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

function spanOf(ranges: HackatimeProjectRange[], from: number, until: number): ProjectTimes {
	const first = Math.min(...ranges.map((range) => Date.parse(range.first)));
	const last = Math.max(...ranges.map((range) => Date.parse(range.last)));
	// also false when either end is not a date
	if (!(first >= from && last < until && first <= last)) return noTimes;
	return { first_at: wholeSecond(first), last_at: wholeSecond(last) };
}

export async function readProjectTimes(
	account: { hackatimeUid: string; accessToken: string },
	rows: ProjectRows,
	names: string[],
	start: string,
	end: string
): Promise<Map<string, ProjectTimes>> {
	const spellings = new Map<string, string[]>();
	for (const name of names) {
		const wanted = name.trim().toLowerCase();
		const matching = rows.flatMap((row) =>
			typeof row.name === 'string' && !row.archived && row.name.trim().toLowerCase() === wanted
				? [row.name.trim()]
				: []
		);
		spellings.set(name, matching);
	}
	const read = await fetchProjectDateRanges(
		account.accessToken,
		account.hackatimeUid,
		[...spellings.values()].flat(),
		start,
		new Date(`${end}T23:59:59Z`)
	);
	const found = read.ok ? read.ranges : read.found;
	const from = Date.parse(`${start}T00:00:00Z`);
	const until = Date.parse(`${end}T00:00:00Z`) + 86_400_000;
	return new Map(
		names.map((name) => {
			const ranges = (spellings.get(name) ?? []).flatMap((spelling) => found?.get(spelling) ?? []);
			return [name, ranges.length > 0 ? spanOf(ranges, from, until) : noTimes];
		})
	);
}
