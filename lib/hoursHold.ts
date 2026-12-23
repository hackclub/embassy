export type HoldShip = { id: string; title: string; shippedAt: string; hours: number };

// stored on the held submission, for admins only
export type HoursHold = {
	kind: 'sharedHours' | 'typedHours' | 'otherSource' | 'unclearJournal';
	reason: string;
	ships: HoldShip[];
	paidHours: number | null;
	typedHours: number | null;
	suggestedHours: number | null;
	// what the review approved on the held ship; older holds don't have it
	approvedHours?: number;
	// otherSource only: the hours of the held ship itself
	ownHours?: number;
};

export type StoredHoursHold = HoursHold & {
	source: 'platform' | 'journalReview';
	validZine: boolean;
};

export const hoursCheckForMaker = "We're checking the hours on this ship.";

// the most an admin can confirm; null when the hold is not a question about hours
export function mostPayableHours(hold: HoursHold): number | null {
	if (hold.kind === 'typedHours') return hold.typedHours;
	if (hold.kind === 'otherSource') return hold.ownHours ?? null;
	return null;
}

export function roundHours(hours: number): number {
	return Math.round(hours * 100) / 100;
}

export function readHoursHold(value: unknown): StoredHoursHold | null {
	if (!value || typeof value !== 'object' || !('kind' in value)) return null;
	return value as StoredHoursHold;
}
