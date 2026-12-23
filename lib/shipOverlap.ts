import { shipHours } from '@/lib/reship';
import { isAwaitingReview } from '@/lib/submission-status';

export type CountedShip = {
	id: string;
	createdAt: Date;
	status: string;
	creditsAwarded: number | null;
	reshipBaselineHours: number | null;
	countedShipIds: string[];
	hackatimeHours: number | null;
	ariApprovedHours: number | null;
};

const tolerance = 0.02;

type ShipState = Pick<CountedShip, 'status' | 'creditsAwarded'>;

function isPaid(ship: ShipState): boolean {
	return ship.status === 'ACCEPTED' || ship.creditsAwarded !== null;
}

export function stillCounts(ship: ShipState): boolean {
	return isPaid(ship) || isAwaitingReview(ship.status);
}

// the earlier ships whose hours this one left out; null when an old row can't tell
export function shipsLeftOut(ship: CountedShip, ships: CountedShip[]): string[] | null {
	if (ship.reshipBaselineHours === null) return [];
	if (ship.countedShipIds?.length > 0) return ship.countedShipIds;
	const earlier = ships.filter((other) => other.createdAt < ship.createdAt);
	const paid = earlier.filter(isPaid);
	const total = paid.reduce((sum, other) => sum + shipHours(other), 0);
	return Math.abs(ship.reshipBaselineHours - total) <= tolerance
		? paid.map((other) => other.id)
		: null;
}

function leavesOut(newer: CountedShip, older: CountedShip, ships: CountedShip[]): boolean {
	const asIfPaid = ships.map((ship) => (ship === older ? { ...ship, status: 'ACCEPTED' } : ship));
	// with no hours on the older ship an old total matches whether or not it was in there
	if (!(newer.countedShipIds?.length > 0) && shipHours(older) <= 0) return false;
	return shipsLeftOut(newer, asIfPaid)?.includes(older.id) ?? false;
}

// others are the same maker's ships of the same project
export function shipsSharingHours<Ship extends CountedShip>(ship: Ship, others: Ship[]): Ship[] {
	const ships = [ship, ...others];
	return others.filter((other) =>
		other.createdAt < ship.createdAt
			? isPaid(other) && !leavesOut(ship, other, ships)
			: stillCounts(other) && !leavesOut(other, ship, ships)
	);
}
