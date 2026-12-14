import { maxCostCents, normalStampRateCents, parseCostDollars } from './shop-cost';

export const maxNoteLength = 500;
export const minReasonLength = 3;
export const maxReasonLength = 200;

type Parsed<Value> = { ok: true; value: Value } | { ok: false; error: string };

export function parseShippedInput(input: {
	actualCostDollars: string;
	note: string;
}): Parsed<{ actualCostCents: number; note: string | null }> {
	const cost = parseCostDollars(input.actualCostDollars);
	if (cost === null) return { ok: false, error: 'Enter what shipping this order actually cost.' };
	if (cost === 'invalid') {
		return {
			ok: false,
			error: `Enter the actual cost as dollars between $0 and $${maxCostCents / 100}, like 4.50.`
		};
	}
	const note = input.note.trim();
	if (note.length > maxNoteLength) {
		return { ok: false, error: `Note is too long (${maxNoteLength} characters max).` };
	}
	return { ok: true, value: { actualCostCents: cost, note: note === '' ? null : note } };
}

export function grantCapCents(creditsSpent: number): number {
	return creditsSpent * normalStampRateCents;
}

// a grant may cover what the item really costs when it can't be bought for the maker
export function grantLimitCents(
	creditsSpent: number,
	unitCostCents: number | null,
	quantity: number
): number {
	return Math.max(grantCapCents(creditsSpent) * 3, (unitCostCents ?? 0) * Math.max(1, quantity));
}

export function minCreditsForGrant(grantCents: number): number {
	return Math.ceil(grantCents / normalStampRateCents);
}

export function defaultGrantCents(
	unitCostCents: number | null,
	quantity: number,
	creditsSpent: number
): number {
	const cap = grantCapCents(creditsSpent);
	return unitCostCents === null ? cap : Math.min(unitCostCents * Math.max(1, quantity), cap);
}

export function parseGrantInput(input: {
	grantDollars: string;
	reason: string;
	maxGrantCents: number;
}): Parsed<{ grantCents: number; reason: string }> {
	const amount = parseCostDollars(input.grantDollars);
	if (amount === null || amount === 'invalid' || amount <= 0) {
		return { ok: false, error: 'Enter a grant amount above $0, like 12.50.' };
	}
	if (amount > input.maxGrantCents) {
		return {
			ok: false,
			error: `A grant can't be more than $${(input.maxGrantCents / 100).toFixed(2)} for this order.`
		};
	}
	const reason = input.reason.trim();
	if (reason.length < minReasonLength) {
		return { ok: false, error: 'Add a short reason for sending a grant instead.' };
	}
	if (reason.length > maxReasonLength) {
		return { ok: false, error: `Reason is too long (${maxReasonLength} characters max).` };
	}
	return { ok: true, value: { grantCents: amount, reason } };
}

export function overInternalCost(
	actualCostCents: number,
	internalCostCents: number | null,
	quantity: number
): boolean {
	return internalCostCents !== null && actualCostCents > internalCostCents * Math.max(1, quantity);
}
