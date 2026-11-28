function normalizeName(value: string): string {
	return value
		.normalize('NFKD')
		.toLowerCase()
		.replace(/\p{M}/gu, '')
		.replace(/[^\p{L}\p{N}]+/gu, '');
}

function editDistance(left: string, right: string): number {
	let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
	let beforePrevious = previous;
	for (let row = 1; row <= left.length; row++) {
		const current = [row];
		for (let column = 1; column <= right.length; column++) {
			const substitution = left[row - 1] === right[column - 1] ? 0 : 1;
			let distance = Math.min(
				current[column - 1]! + 1,
				previous[column]! + 1,
				previous[column - 1]! + substitution
			);
			if (
				row > 1 &&
				column > 1 &&
				left[row - 1] === right[column - 2] &&
				left[row - 2] === right[column - 1]
			) {
				distance = Math.min(distance, beforePrevious[column - 2]! + 1);
			}
			current.push(distance);
		}
		beforePrevious = previous;
		previous = current;
	}
	return previous[right.length]!;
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
	let score = noMatch;
	const maxLength = Math.min(name.length, needle.length + maxEdits);
	for (let length = needle.length - maxEdits; length <= maxLength; length++) {
		const distance = editDistance(name.slice(0, length), needle);
		if (distance <= maxEdits) score = Math.min(score, 4 + distance);
	}
	return score;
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
