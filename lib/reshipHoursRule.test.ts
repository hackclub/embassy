import { describe, expect, mock, test } from 'bun:test';
import type { ApprovedShip } from '@/lib/reshipWindow';

mock.module('@/lib/hackatime', () => ({
	getLinkedAccount: async () => null,
	readTrackedTime: null
}));
const { countedFrom, lockedNames, newShipSeconds, startDatesJson } =
	await import('@/lib/reshipWindow');

function ship(day: string, names: string[], uid = 'ht-maker', hours = 5): ApprovedShip {
	return {
		id: 'ship',
		projectId: 'p1',
		createdAt: new Date(`${day}T15:00:00Z`),
		hackatimeSourceUid: uid,
		hackatimeSourceProjects: names,
		hackatimeHours: hours,
		ariApprovedHours: null
	};
}

const ships = [ship('2026-08-01', ['game']), ship('2026-09-01', ['game', 'server'])];

describe('which day a Hackatime name counts from', () => {
	test('the program start for a name on the first approved ship', () => {
		expect(countedFrom(ships, 'ht-maker', 'game')).toBe('2026-07-10');
	});
	test('the day after the ship before the one that first counted it', () => {
		expect(countedFrom(ships, 'ht-maker', 'server')).toBe('2026-08-02');
	});
	test('the day after the last approved ship for a new name', () => {
		expect(countedFrom(ships, 'ht-maker', 'site')).toBe('2026-09-02');
	});
	test('a name differing only in case is a new name', () => {
		expect(countedFrom(ships, 'ht-maker', 'Game')).toBe('2026-09-02');
	});
	test('a name counted under another Hackatime account is new', () => {
		expect(countedFrom(ships, 'ht-other', 'game')).toBe('2026-09-02');
	});
	test('the program start when nothing is approved yet', () => {
		expect(countedFrom([], 'ht-maker', 'game')).toBe('2026-07-10');
	});
	test('names are locked whatever account they were counted under', () => {
		const mixed = [...ships, ship('2026-10-01', ['elsewhere'], 'ht-other')];
		expect(lockedNames(mixed)).toEqual(['elsewhere', 'game', 'server']);
	});
});

describe('which approved ships are subtracted', () => {
	const hours = (count: number) => count * 3600;

	test('all of them while a name from the first ship is counted', () => {
		expect(newShipSeconds(ships, 'ht-maker', ['game', 'site'], hours(13))).toBe(hours(3));
	});
	test('a ship before every name starts is left out', () => {
		expect(newShipSeconds(ships, 'ht-maker', ['server'], hours(8))).toBe(hours(3));
		expect(newShipSeconds(ships, 'ht-other', ['game'], hours(6))).toBe(hours(6));
	});
	test('the first ship on a new account is subtracted from the one after', () => {
		const relinked = [...ships, ship('2026-10-01', ['game'], 'ht-other', 6)];
		expect(newShipSeconds(relinked, 'ht-other', ['game'], hours(9))).toBe(hours(3));
	});
});

describe('start dates for the reviewer', () => {
	const name = (index: number) => `"🚀"${'a'.repeat(114)}${index}`;

	test('leaves out projects that count from the program start', () => {
		expect(startDatesJson([{ name: 'game', from: '2026-07-10' }])).toBeNull();
		expect(startDatesJson([{ name: 'site', from: '2026-09-02' }])).toBe(
			'[{"name":"site","from":"2026-09-02"}]'
		);
	});
	test('drops whole entries, oldest first, to stay under 2000 characters', () => {
		const dates = Array.from({ length: 20 }, (_, index) => ({
			name: name(index),
			from: `2026-09-${10 + index}`
		}));
		const ten = startDatesJson(dates.slice(0, 10))!;
		expect(ten.length).toBeLessThanOrEqual(2000);
		expect(JSON.parse(ten)).toHaveLength(10);
		const text = startDatesJson(dates)!;
		expect(text.length).toBeLessThanOrEqual(2000);
		const kept = JSON.parse(text) as { from: string }[];
		expect(kept[0]!.from).toBe('2026-09-29');
		expect(kept.length).toBeLessThan(20);
	});
});
