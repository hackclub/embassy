import { describe, expect, test } from 'bun:test';
import { entriesOfShip } from './journalWindow';
import type { CountedShip } from './shipOverlap';

const day = (date: string) => new Date(`2026-${date}T12:00:00Z`);

function shipped(id: string, date: string, more: Partial<CountedShip> = {}): CountedShip {
	return {
		id,
		createdAt: day(date),
		status: 'ACCEPTED',
		creditsAwarded: 1,
		reshipBaselineHours: null,
		countedShipIds: [],
		hackatimeHours: null,
		ariApprovedHours: null,
		...more
	};
}
const takenBack = { status: 'REJECTED', creditsAwarded: null };
const early = { id: 'early', createdAt: day('08-10'), unrecordedSeconds: 6 * 3600 };
const middle = { id: 'middle', createdAt: day('09-10'), unrecordedSeconds: 9000 };
const late = { id: 'late', createdAt: day('10-10'), unrecordedSeconds: 7200 };
const entries = [early, middle, late];

function ids(ships: CountedShip[], shipId: string | null) {
	const { counted, unclear } = entriesOfShip(entries, ships, shipId);
	return [counted.map((entry) => entry.id), unclear.map((entry) => entry.id)];
}

describe('which journal entries a ship counts', () => {
	const first = shipped('first', '09-01');
	const second = shipped('second', '09-20', { reshipBaselineHours: 6, countedShipIds: ['first'] });

	test('each entry belongs to one ship in the normal case', () => {
		const ships = [first, second];
		expect(ids(ships, 'first')).toEqual([['early'], []]);
		expect(ids(ships, 'second')).toEqual([['middle'], []]);
		expect(ids(ships, null)).toEqual([['late'], []]);
	});

	test('a taken-back ship frees its entries for the next ship once', () => {
		const back = { ...first, ...takenBack };
		expect(ids([back, second], null)).toEqual([['early', 'late'], []]);
		const third = shipped('third', '10-20', {
			reshipBaselineHours: 2.5,
			countedShipIds: ['second']
		});
		expect(ids([back, second, third], 'third')).toEqual([['early', 'late'], []]);
		expect(ids([back, second, third], 'second')).toEqual([['middle'], []]);
		expect(ids([back, second, third], null)).toEqual([[], []]);
	});

	test('a later ship that took over the hours keeps them', () => {
		const sentBack = { ...first, ...takenBack };
		const redone = shipped('redone', '09-20');
		expect(ids([sentBack, redone], null)).toEqual([['late'], []]);
	});

	test('an old ship without ids is unclear only when its total does not fit', () => {
		const back = { ...first, ...takenBack };
		const old = shipped('old', '09-20', { reshipBaselineHours: 6 });
		expect(ids([back, old], null)).toEqual([['late'], ['early']]);
		expect(ids([{ ...first, ariApprovedHours: 6 }, old], null)).toEqual([['late'], []]);
	});
});
