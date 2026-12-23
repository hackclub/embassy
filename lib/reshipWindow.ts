import type { Prisma } from '@/generated/prisma/client';
import { YSWS_START_DATE } from '@/lib/constants';
import { trackingStartDay } from '@/lib/double-dip-new-hours';
import { readTrackedTime, type HackatimeRead } from '@/lib/hackatime';
import { approvedShipsWhere } from '@/lib/remadeProject';
import { newSecondsSince, shipHours } from '@/lib/reship';

export const programStart = YSWS_START_DATE;

export type ApprovedShip = {
	id: string;
	projectId: string | null;
	createdAt: Date;
	hackatimeSourceUid: string | null;
	hackatimeSourceProjects: string[];
	hackatimeHours: number | null;
	ariApprovedHours: number | null;
};

export async function approvedShipsOf(
	db: Prisma.TransactionClient,
	projectId: string,
	userId: string
): Promise<ApprovedShip[]> {
	const ships = await db.submission.findMany({
		where: await approvedShipsWhere(db, projectId, userId),
		select: {
			id: true,
			projectId: true,
			createdAt: true,
			hackatimeSourceUid: true,
			hackatimeSourceProjects: true,
			hackatimeHours: true,
			ariApprovedHours: true
		}
	});
	return ships.sort((first, second) => +new Date(first.createdAt) - +new Date(second.createdAt));
}

function dayAfter(ship: ApprovedShip): string {
	return trackingStartDay(Math.floor(+new Date(ship.createdAt) / 1000));
}

function firstShipCounting(ships: ApprovedShip[], hackatimeUid: string, name: string): number {
	return ships.findIndex(
		(ship) =>
			ship.hackatimeSourceUid === hackatimeUid &&
			(ship.hackatimeSourceProjects ?? []).some((counted) => counted.trim() === name.trim())
	);
}

// thesis refuses the whole ship over 2000
const metaValueLimit = 2000;

// whole entries go, oldest date first, when it gets too long
export function startDatesJson(dates: { name: string; from: string }[]): string | null {
	const kept = dates
		.filter(({ from }) => from > programStart)
		.sort((first, second) => second.from.localeCompare(first.from));
	while (kept.length > 0) {
		const text = JSON.stringify(kept);
		if (text.length <= metaValueLimit) return text;
		kept.pop();
	}
	return null;
}

// hackatime treats names that differ in case as separate projects, so only the exact name
// keeps its earlier start date
export function countedFrom(ships: ApprovedShip[], hackatimeUid: string, name: string): string {
	const first = firstShipCounting(ships, hackatimeUid, name);
	const previous = first === -1 ? ships.at(-1) : ships[first - 1];
	const day = previous ? dayAfter(previous) : YSWS_START_DATE;
	return day > YSWS_START_DATE ? day : YSWS_START_DATE;
}

// a ship made before every name's start date has none of its hours in the total
export function newShipSeconds(
	ships: ApprovedShip[],
	hackatimeUid: string,
	names: string[],
	trackedSeconds: number
): number {
	const starts = names.map((name) => countedFrom(ships, hackatimeUid, name));
	const counted = ships.filter((ship) => starts.some((start) => start < dayAfter(ship)));
	return newSecondsSince(
		trackedSeconds,
		counted.reduce((total, ship) => total + shipHours(ship), 0)
	);
}

// locked whatever account they were counted under, or relinking would free them
export function lockedNames(ships: ApprovedShip[]): string[] {
	const names = ships.flatMap((ship) => ship.hackatimeSourceProjects ?? []);
	return [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort();
}

// one read per start date; if any of them fails the whole read fails
export async function readShipTime(
	token: string,
	hackatimeUid: string,
	ships: ApprovedShip[],
	names: string[]
): Promise<HackatimeRead> {
	const byStart = new Map<string, string[]>();
	for (const name of names) {
		const start = countedFrom(ships, hackatimeUid, name);
		byStart.set(start, [...(byStart.get(start) ?? []), name]);
	}
	const reads = await Promise.all(
		[...byStart].map(([start, group]) => readTrackedTime(token, group, start))
	);
	const seconds = new Map<string, number>();
	const missing: string[] = [];
	const archived: string[] = [];
	for (const read of reads) {
		if (read.kind !== 'ok') return read;
		for (const [name, value] of read.seconds) seconds.set(name, value);
		missing.push(...read.missing);
		archived.push(...read.archived);
	}
	return { kind: 'ok', seconds, missing, archived };
}
