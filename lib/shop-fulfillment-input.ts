import { maxCostCents, parseCostDollars } from './shop-cost';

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

export function parseGrantInput(input: {
	grantDollars: string;
	reason: string;
}): Parsed<{ grantCents: number; reason: string }> {
	const amount = parseCostDollars(input.grantDollars);
	if (amount === null || amount === 'invalid' || amount <= 0) {
		return { ok: false, error: 'Enter a grant amount above $0, like 12.50.' };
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
