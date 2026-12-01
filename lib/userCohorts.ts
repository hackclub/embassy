export type CohortRow = {
	month: string;
	joined: number;
	loggedRecently: number;
	submitted: number;
};

export function startOfMonth(date: Date): Date {
	return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function addMonths(date: Date, count: number): Date {
	return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1));
}

export function monthKey(date: Date): string {
	return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function lastMonthKeys(count: number, now: Date): string[] {
	const start = addMonths(startOfMonth(now), -(count - 1));
	return Array.from({ length: count }, (_, index) =>
		monthKey(addMonths(start, index))
	);
}

export function formatMonthLabel(month: string): string {
	return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", {
		month: "short",
		year: "numeric",
		timeZone: "UTC"
	});
}

export function buildCohorts(
	users: { id: string; createdAt: Date }[],
	loggedUserIds: Set<string>,
	submittedUserIds: Set<string>,
	months: string[]
): CohortRow[] {
	const rows = new Map<string, CohortRow>(
		months.map((month) => [
			month,
			{ month, joined: 0, loggedRecently: 0, submitted: 0 }
		])
	);

	for (const user of users) {
		const row = rows.get(monthKey(user.createdAt));
		if (!row) continue;
		row.joined += 1;
		if (loggedUserIds.has(user.id)) row.loggedRecently += 1;
		if (submittedUserIds.has(user.id)) row.submitted += 1;
	}

	return months.map(
		(month) =>
			rows.get(month) ?? { month, joined: 0, loggedRecently: 0, submitted: 0 }
	);
}
