function normalizeName(value: string): string {
	return value
		.normalize('NFKD')
		.toLowerCase()
		.replace(/\p{M}/gu, '')
		.replace(/[^\p{L}\p{N}]+/gu, '');
}

function substringEditDistance(name: string, needle: string): number {
	let previous = Array.from({ length: needle.length + 1 }, (_, index) => index);
	let beforePrevious = previous;
	let best = needle.length;
	for (let row = 1; row <= name.length; row++) {
		const current = [0];
		for (let column = 1; column <= needle.length; column++) {
			const substitution = name[row - 1] === needle[column - 1] ? 0 : 1;
			let distance = Math.min(
				current[column - 1]! + 1,
				previous[column]! + 1,
				previous[column - 1]! + substitution
			);
			if (
				row > 1 &&
				column > 1 &&
				name[row - 1] === needle[column - 2] &&
				name[row - 2] === needle[column - 1]
			) {
				distance = Math.min(distance, beforePrevious[column - 2]! + 1);
			}
			current.push(distance);
		}
		best = Math.min(best, current[needle.length]!);
		beforePrevious = previous;
		previous = current;
	}
	return best;
}

const noMatch = Number.POSITIVE_INFINITY;

function matchScore(name: string, needle: string, matchShorterNames = false): number {
	if (!needle) return 0;
	if (name === needle) return 0;
	if (name.startsWith(needle)) return 1;
	if (name.includes(needle)) return 2;
	if (matchShorterNames && name.length >= 3 && needle.includes(name)) return 3;

	const maxEdits = needle.length >= 8 ? 2 : needle.length >= 4 ? 1 : 0;
	if (!maxEdits || !name) return noMatch;
	const distance = substringEditDistance(name, needle);
	return distance <= maxEdits ? 4 + distance : noMatch;
}

export function searchHackatimeProjects(
	projects: readonly string[],
	query: string,
	projectTitle: string
): string[] {
	const rawQuery = query.trim();
	const needle = normalizeName(rawQuery);
	const title = normalizeName(projectTitle);
	return projects
		.map((name) => {
			const normalized = normalizeName(name);
			const queryScore = rawQuery && !needle
				? (name.includes(rawQuery) ? 0 : noMatch)
				: matchScore(normalized, needle);
			return { name, queryScore, titleScore: matchScore(normalized, title, true) };
		})
		.filter(({ queryScore }) => Number.isFinite(queryScore))
		.sort((left, right) =>
			left.queryScore - right.queryScore ||
			left.titleScore - right.titleScore ||
			left.name.localeCompare(right.name)
		)
		.map(({ name }) => name);
}
