import { describe, expect, test } from 'bun:test';
import {
	defaultGrantCents,
	grantCapCents,
	grantLimitCents,
	minCreditsForGrant,
	overInternalCost,
	parseGrantInput,
	parseShippedInput
} from './shop-fulfillment-input';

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
		expect(parseGrantInput({ grantDollars: '0', reason: 'out of stock', maxGrantCents: 5000 }).ok).toBe(false);
		expect(parseGrantInput({ grantDollars: '', reason: 'out of stock', maxGrantCents: 5000 }).ok).toBe(false);
		expect(parseGrantInput({ grantDollars: '10', reason: ' ', maxGrantCents: 5000 }).ok).toBe(false);
	});

	test('returns cents and a trimmed reason', () => {
		expect(parseGrantInput({ grantDollars: '12.50', reason: ' out of stock ', maxGrantCents: 5000 })).toEqual({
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

describe('grant cap', () => {
	test('caps a grant at 45 cents per stamp spent', () => {
		expect(grantCapCents(100)).toBe(4500);
		expect(minCreditsForGrant(4500)).toBe(100);
		expect(minCreditsForGrant(4501)).toBe(101);
	});

	test('refuses a grant above the cap', () => {
		const parsed = parseGrantInput({ grantDollars: '45.01', reason: 'none left', maxGrantCents: 4500 });
		expect(parsed.ok).toBe(false);
		expect(parseGrantInput({ grantDollars: '45', reason: 'none left', maxGrantCents: 4500 }).ok).toBe(
			true
		);
	});

	test('defaults to the regional cost but never above the cap', () => {
		expect(defaultGrantCents(1900, 2, 100)).toBe(3800);
		expect(defaultGrantCents(3000, 2, 100)).toBe(4500);
		expect(defaultGrantCents(null, 1, 10)).toBe(450);
	});
});

describe('grantLimitCents', () => {
	test('allows up to three times what the stamps cover', () => {
		expect(grantLimitCents(9, null, 1)).toBe(grantCapCents(9) * 3);
		expect(parseGrantInput({ grantDollars: '10', reason: 'cant find', maxGrantCents: grantLimitCents(14, null, 1) }).ok).toBe(true);
	});

	test('allows the real item cost when it is higher', () => {
		expect(grantLimitCents(9, 2500, 2)).toBe(5000);
	});
});
