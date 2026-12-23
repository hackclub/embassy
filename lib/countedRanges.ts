import { prisma } from '@/lib/prisma';
import { fetchProjectDateRanges, type HackatimeProjectRanges } from '@/lib/hackatime';
import { approvedShipsOf, countedFrom, programStart } from '@/lib/reshipWindow';

type RangedShip = {
	userId: string;
	projectId: string | null;
	createdAt: Date;
	reshipBaselineHours: number | null;
};

// a project added on a reship is dated from the day it counts from, not from its first heartbeat
export async function fetchCountedRanges(
	token: string,
	hackatimeUid: string,
	names: string[],
	startDate: string,
	ship: RangedShip
): Promise<{ result: HackatimeProjectRanges; names: string[] }> {
	const all = await fetchProjectDateRanges(token, hackatimeUid, names, startDate);
	if (!all.ok || ship.reshipBaselineHours == null || !ship.projectId) {
		return { result: all, names };
	}
	const ships = (await approvedShipsOf(prisma, ship.projectId, ship.userId)).filter(
		(earlier) => earlier.createdAt < ship.createdAt
	);
	const ranges = new Map(all.ranges);
	const lateNames = new Map<string, string[]>();
	for (const name of names) {
		const start = countedFrom(ships, hackatimeUid, name);
		const range = ranges.get(name.trim());
		if (start === programStart || !range) continue;
		// linked, but no time was counted for it
		if (Date.parse(range.last) < Date.parse(start)) ranges.delete(name.trim());
		else lateNames.set(start, [...(lateNames.get(start) ?? []), name]);
	}
	for (const [start, group] of lateNames) {
		const late = await fetchProjectDateRanges(token, hackatimeUid, group, start);
		if (!late.ok) return { result: late, names };
		for (const [name, range] of late.ranges) ranges.set(name, range);
	}
	return {
		result: { ok: true, ranges },
		names: names.filter((name) => ranges.has(name.trim()))
	};
}
