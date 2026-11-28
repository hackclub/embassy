import { describe, expect, test } from 'bun:test';
import { overInternalCost, parseGrantInput, parseShippedInput } from './shop-fulfillment-input';

describe('parseShippedInput', () => {
	test('requires an actual cost', () => {
		expect(parseShippedInput({ actualCostDollars: '', note: '' }).ok).toBe(false);
		expect(parseShippedInput({ actualCostDollars: '-2', note: '' }).ok).toBe(false);
	});

	test('accepts a cost with an optional note', () => {
		expect(parseShippedInput({ actualCostDollars: '7.25', note: ' track 123 ' })).toEqual({
			ok: true,
			value: { actualCostCents: 725, note: 'track 123' }
		});
		expect(parseShippedInput({ actualCostDollars: '0', note: '' })).toEqual({
			ok: true,
			value: { actualCostCents: 0, note: null }
		});
	});

	test('rejects an overlong note', () => {
		expect(parseShippedInput({ actualCostDollars: '1', note: 'x'.repeat(501) }).ok).toBe(false);
	});
});

describe('parseGrantInput', () => {
	test('needs a positive amount and a reason', () => {
		expect(parseGrantInput({ grantDollars: '0', reason: 'out of stock' }).ok).toBe(false);
		expect(parseGrantInput({ grantDollars: '', reason: 'out of stock' }).ok).toBe(false);
		expect(parseGrantInput({ grantDollars: '10', reason: ' ' }).ok).toBe(false);
	});

	test('returns cents and a trimmed reason', () => {
		expect(parseGrantInput({ grantDollars: '12.50', reason: ' out of stock ' })).toEqual({
			ok: true,
			value: { grantCents: 1250, reason: 'out of stock' }
		});
	});
});

describe('overInternalCost', () => {
	test('compares against the cost for the whole quantity', () => {
		expect(overInternalCost(900, 400, 2)).toBe(true);
		expect(overInternalCost(800, 400, 2)).toBe(false);
		expect(overInternalCost(900, null, 1)).toBe(false);
	});
});
